// AI项目管家 · 大模型 Function Calling 工具层
// 精确统计走工具查库（杜绝模型口算幻觉），定性分析走上下文注入。
// 模型接入：OpenAI 兼容接口，凭据只从环境变量读取，绝不硬编码。
//   LLM_API_KEY   必填（未设置时 index.js 不会调用本模块，走本地作答）
//   LLM_BASE_URL  默认 https://api.openai.com/v1
//   LLM_MODEL     默认 gpt-4o-mini
'use strict';

// ---------- 工具定义（OpenAI function calling schema） ----------
const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'get_global_stats',
      description: '查询全局统计：纳管项目总数、待解决/已解决/本期新增难点数、检查通过率。问"总共有几个待解决难点""新增难点分布"等数量问题时必须调用，不可口算。',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_difficulties',
      description: '按条件列出难点明细，可按项目、是否解决、是否本期新增筛选，返回难点 ID、描述、对策与滞留天数。',
      parameters: {
        type: 'object',
        properties: {
          project_id: { type: 'string', description: '项目 ID，不填表示全部项目' },
          resolved: { type: 'boolean', description: 'true 只要已解决，false 只要未解决，不填表示全部' },
          is_new: { type: 'boolean', description: 'true 只要本期新增' },
          limit: { type: 'integer', description: '返回条数上限，默认 20' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_project_detail',
      description: '查询单个项目的完整详情：概括、阶段、负责人、全部难点、最近一次检查与历史检查记录。',
      parameters: {
        type: 'object',
        properties: { project_id: { type: 'string', description: '项目 ID' } },
        required: ['project_id']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'summarize_inspections',
      description: '汇总检查记录：返回各项目最近一次检查的结论、日期与评语，用于"汇总未通过检查的项目""检查评语里反复提到什么问题"等问题。',
      parameters: {
        type: 'object',
        properties: { only_failed: { type: 'boolean', description: 'true 只要结论不是"通过"的项目' } },
        required: []
      }
    }
  }
];

// ---------- 工具实现（直接查 SQLite，返回结构化数据 + 可溯源 ID） ----------
function makeToolImpls(db) {
  return {
    get_global_stats() {
      const r = db.prepare(
        `SELECT
           (SELECT COUNT(*) FROM projects) AS total_projects,
           (SELECT COUNT(*) FROM difficulties WHERE resolved = 0) AS unresolved,
           (SELECT COUNT(*) FROM difficulties WHERE resolved = 1) AS resolved,
           (SELECT COUNT(*) FROM difficulties WHERE resolved = 0 AND is_new = 1) AS new_count`
      ).get();
      const latest = db.prepare(
        `SELECT project_id, status FROM inspections
         WHERE (project_id, date) IN (SELECT project_id, MAX(date) FROM inspections GROUP BY project_id)`
      ).all();
      const passed = latest.filter((x) => x.status === '通过').length;
      return {
        totalProjects: r.total_projects, unresolved: r.unresolved, resolved: r.resolved,
        newCount: r.new_count, passed,
        passRate: r.total_projects ? Math.round((passed / r.total_projects) * 100) : 0
      };
    },
    list_difficulties(args) {
      const where = [];
      const params = [];
      if (args.project_id) { where.push('project_id = ?'); params.push(args.project_id); }
      if (args.resolved !== undefined) { where.push('resolved = ?'); params.push(args.resolved ? 1 : 0); }
      if (args.is_new) { where.push('is_new = 1'); }
      const sql = 'SELECT id, project_id, title, resolved, is_new, solution, days, created_at FROM difficulties' +
        (where.length ? ' WHERE ' + where.join(' AND ') : '') +
        ' ORDER BY resolved ASC, created_at DESC LIMIT ?';
      params.push(Math.min(args.limit || 20, 100));
      return db.prepare(sql).all(...params).map((d) => ({
        id: d.id, projectId: d.project_id, title: d.title,
        resolved: d.resolved === 1, isNew: d.is_new === 1,
        solution: d.solution, days: d.days
      }));
    },
    get_project_detail(args) {
      const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(args.project_id);
      if (!p) return { error: '项目不存在：' + args.project_id };
      const difficulties = db.prepare('SELECT * FROM difficulties WHERE project_id = ? ORDER BY resolved ASC, created_at DESC').all(p.id);
      const inspections = db.prepare('SELECT * FROM inspections WHERE project_id = ? ORDER BY date DESC').all(p.id);
      return { ...p, difficulties, latestInspection: inspections[0] || null, inspections };
    },
    summarize_inspections(args) {
      const rows = db.prepare(
        `SELECT p.id AS project_id, p.name, i.date, i.status, i.comment
         FROM projects p JOIN inspections i ON i.project_id = p.id
         WHERE i.date = (SELECT MAX(date) FROM inspections WHERE project_id = p.id)
         ORDER BY p.name`
      ).all();
      return args.only_failed ? rows.filter((r) => r.status !== '通过') : rows;
    }
  };
}

// ---------- 调用大模型（OpenAI 兼容 /v1/chat/completions，支持多轮工具调用） ----------
async function runChat(db, message, scopeProjectId) {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error('未设置 LLM_API_KEY');
  const baseUrl = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = process.env.LLM_MODEL || 'gpt-4o-mini';
  const impls = makeToolImpls(db);
  const stats = impls.get_global_stats();
  const scopeText = scopeProjectId
    ? `当前范围：单个项目（ID ${scopeProjectId}），优先用 get_project_detail 回答，未指明项目时不要扯到其他项目。`
    : '当前范围：全部项目。';

  const messages = [
    {
      role: 'system',
      content: '你是 AI项目管家 的助手，回答工程项目风险问题。规则：' +
        '1）凡涉及数量（几个难点、通过率、哪个项目最多）必须先调用 get_global_stats / list_difficulties 等工具查库，照工具返回的数字回答，禁止估算；' +
        '2）提到具体项目或难点时，在句尾附带溯源标记，格式 [项目名 · 难点ID]；' +
        '3）只根据工具返回的记录作答，不知道就直说库里没有。' +
        scopeText + `库内当前全局统计（仅作上下文，回答数量仍以工具返回为准）：${JSON.stringify(stats)}。`
    },
    { role: 'user', content: message }
  ];

  const sources = [];
  for (let round = 0; round < 5; round++) {
    const res = await fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify({ model, messages, tools: TOOL_DEFINITIONS, tool_choice: 'auto' })
    });
    if (!res.ok) throw new Error('LLM 请求失败：HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
    const data = await res.json();
    const choice = data.choices && data.choices[0];
    const msg = choice && choice.message;
    if (!msg) throw new Error('LLM 返回为空');
    messages.push(msg);
    const calls = msg.tool_calls || [];
    if (!calls.length) {
      return { reply: msg.content || '', sources, stats, model };
    }
    for (const call of calls) {
      const fn = impls[call.function.name];
      let result;
      try {
        const args = JSON.parse(call.function.arguments || '{}');
        result = fn ? fn(args) : { error: '未知工具：' + call.function.name };
      } catch (err) {
        result = { error: '工具调用失败：' + err.message };
      }
      // 收集溯源：工具结果里出现的项目/难点 ID
      const text = JSON.stringify(result);
      const ids = text.match(/"(p\d+|d\d+)"/g) || [];
      ids.forEach((raw) => {
        const id = raw.replace(/"/g, '');
        if (!sources.some((s) => s.id === id)) {
          sources.push({ type: id.startsWith('p') ? 'project' : 'difficulty', id, label: id });
        }
      });
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }
  return { reply: '工具调用轮次已达上限，请换个更具体的问题再试。', sources, stats, model };
}

module.exports = { TOOL_DEFINITIONS, makeToolImpls, runChat };
