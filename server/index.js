// AI项目管家后端：Node.js + Express + SQLite（node:sqlite，零外部数据库依赖）
// 统计一律由服务端 SQL 计算，前端只做展示；大模型问答见 server/llm-tools.js。
'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'app.db');
const ROOT = path.join(__dirname, '..');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

// ---------- 演示数据（库为空时播种，与 index.html 的 SAMPLE_PROJECTS 一致） ----------
function seedIfEmpty() {
  const n = db.prepare('SELECT COUNT(*) AS c FROM projects').get().c;
  if (n > 0) return;
  const insP = db.prepare('INSERT INTO projects (id, name, summary, stage, owner, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  const insD = db.prepare('INSERT INTO difficulties (id, project_id, title, resolved, is_new, solution, days, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const insI = db.prepare('INSERT INTO inspections (id, project_id, date, status, comment) VALUES (?, ?, ?, ?, ?)');
  const projects = [
    ['p1', '智慧园区二期交付', '完成园区 12 栋楼宇物联网网关接入与能耗大屏联调，当前进入压力测试与验收准备阶段。', '联调测试', '林致远', '2026-12-10 09:00:00'],
    ['p2', '蛋白质动力学预测平台', '构建膜蛋白变构效应与多构象预测流水线，打通前端分子可视化与后端 GPU 调度集群。', '核心算法迭代', '王坚', '2026-12-10 09:00:00'],
    ['p3', '企业知识库检索引擎', '基于本地优先架构实现工程图纸与标书的语义检索，支持私有化部署与权限隔离。', '灰度上线', '陈思源', '2026-12-10 09:00:00'],
    ['p4', '跨端协同桌面工作台', '整合本地 CLI 智能体与多窗口工作流，提供统一的会话管理与文件上下文挂载能力。', '需求冻结', '周明轩', '2026-12-10 09:00:00']
  ];
  const difficulties = [
    ['d1', 'p1', '边缘网关断网重连延迟偏高', 0, 1, '正在切换为本地 SQLite 异步队列', 2, '2026-12-15 09:00:00', null],
    ['d2', 'p1', '能耗历史数据迁移存在时区偏移', 0, 0, '统一清洗为 UTC+8 时间戳', 6, '2026-12-10 09:00:00', null],
    ['d3', 'p1', '门禁硬件厂商 SDK 内存泄漏', 1, 0, '已升级至 v2.4.1 补丁版本', 0, '2026-12-08 09:00:00', '2026-12-13 09:00:00'],
    ['d4', 'p2', '大体系跨膜蛋白显存峰值溢出', 0, 1, '引入分块注意力与混合精度推理', 1, '2026-12-16 09:00:00', null],
    ['d5', 'p2', '多卡并行调度偶发死锁', 1, 0, '已修复 NCCL 超时参数配置', 0, '2026-12-09 09:00:00', '2026-12-11 09:00:00'],
    ['d6', 'p3', '扫描版 PDF 复杂表格解析错位', 0, 0, '接入版面分析模型重新切片', 9, '2026-12-07 09:00:00', null],
    ['d7', 'p3', '百万级向量索引冷启动偏慢', 0, 0, '启用 HNSW 内存映射预热', 4, '2026-12-12 09:00:00', null],
    ['d8', 'p3', '增量更新触发全量重建问题', 0, 1, '排查文档哈希比对逻辑', 1, '2026-12-16 09:00:00', null],
    ['d9', 'p4', 'macOS 沙盒权限下终端环境变量丢失', 1, 0, '改为登录 Shell 方式拉起子进程', 0, '2026-12-06 09:00:00', '2026-12-10 09:00:00']
  ];
  const inspections = [
    ['i1', 'p1', '2026-12-14', '待整改', '边缘网关断网重连耗时超过 15 秒，需优化缓存策略。'],
    ['i2', 'p2', '2026-12-15', '通过', '基准测试集精度达标，推理耗时较上月降低 32%。'],
    ['i3', 'p3', '2026-12-12', '通过', '召回率与权限校验均符合验收标准。'],
    ['i4', 'p4', '2026-12-10', '通过', '核心交互原型评审通过，进入开发排期。']
  ];
  // 注意：node:sqlite 的 DatabaseSync 没有 better-sqlite3 式的 db.transaction()，
  // 这里用显式 BEGIN/COMMIT 做同一件事。
  db.exec('BEGIN');
  try {
    projects.forEach((r) => insP.run(...r));
    difficulties.forEach((r) => insD.run(...r));
    inspections.forEach((r) => insI.run(...r));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
seedIfEmpty();

// ---------- 查询辅助 ----------
function bool(v) { return v ? 1 : 0; }
function rowToDifficulty(r) {
  return {
    id: r.id, project_id: r.project_id, title: r.title,
    resolved: r.resolved === 1, isNew: r.is_new === 1,
    solution: r.solution, days: r.days, created_at: r.created_at, resolved_at: r.resolved_at
  };
}
function latestInspection(projectId) {
  return db.prepare('SELECT * FROM inspections WHERE project_id = ? ORDER BY date DESC, created_at DESC LIMIT 1').get(projectId);
}
function projectDetail(id) {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  if (!p) return null;
  const difficulties = db.prepare('SELECT * FROM difficulties WHERE project_id = ? ORDER BY resolved ASC, created_at DESC').all(id).map(rowToDifficulty);
  const inspections = db.prepare('SELECT * FROM inspections WHERE project_id = ? ORDER BY date DESC').all(id);
  return { ...p, difficulties, inspection: inspections[0] || null, inspections };
}

function globalStats() {
  const r = db.prepare(
    `SELECT
       (SELECT COUNT(*) FROM projects) AS total_projects,
       (SELECT COUNT(*) FROM difficulties WHERE resolved = 0) AS unresolved,
       (SELECT COUNT(*) FROM difficulties WHERE resolved = 1) AS resolved,
       (SELECT COUNT(*) FROM difficulties WHERE resolved = 0 AND is_new = 1) AS new_count`
  ).get();
  // 最近一次检查结论为"通过"的项目数：按项目取最新一条检查记录再计数
  const latest = db.prepare(
    `SELECT project_id, status FROM inspections
     WHERE (project_id, date) IN (SELECT project_id, MAX(date) FROM inspections GROUP BY project_id)`
  ).all();
  const passed = latest.filter((x) => x.status === '通过').length;
  const passRate = r.total_projects ? Math.round((passed / r.total_projects) * 100) : 0;
  return { totalProjects: r.total_projects, unresolved: r.unresolved, resolved: r.resolved, newCount: r.new_count, passed, passRate };
}

function trend(days, endDate) {
  const end = endDate || new Date().toISOString().slice(0, 10);
  const rows = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(end + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - i);
    const day = d.toISOString().slice(0, 10);
    const added = db.prepare("SELECT COUNT(*) AS c FROM difficulties WHERE date(created_at) = ?").get(day).c;
    const resolved = db.prepare("SELECT COUNT(*) AS c FROM difficulties WHERE resolved = 1 AND date(resolved_at) = ?").get(day).c;
    rows.push({ day: day.slice(5).replace('-', '/'), date: day, added, resolved });
  }
  return rows;
}

// ---------- HTTP ----------
const app = express();
app.use(express.json());
app.use(express.static(ROOT)); // 直接提供 index.html

app.get('/api/stats', (req, res) => res.json(globalStats()));

app.get('/api/trend', (req, res) => {
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 30);
  res.json(trend(days, req.query.end));
});

app.get('/api/projects', (req, res) => {
  const q = (req.query.q || '').trim();
  const list = db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all();
  const out = list
    .map((p) => projectDetail(p.id))
    .filter((p) => !q || p.name.includes(q) || p.difficulties.some((d) => d.title.includes(q)));
  res.json(out);
});

app.post('/api/projects', (req, res) => {
  const { name, summary, stage, owner } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'name 必填' });
  const id = 'p' + Date.now();
  db.prepare('INSERT INTO projects (id, name, summary, stage, owner) VALUES (?, ?, ?, ?, ?)')
    .run(id, String(name).trim(), summary || '', stage || '立项启动', owner || '未指派');
  db.prepare('INSERT INTO inspections (id, project_id, date, status, comment) VALUES (?, ?, date(\'now\', \'+8 hours\'), \'通过\', \'暂无检查记录\')')
    .run('i' + Date.now(), id);
  res.status(201).json(projectDetail(id));
});

app.get('/api/projects/:id', (req, res) => {
  const p = projectDetail(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  res.json(p);
});

app.patch('/api/projects/:id', (req, res) => {
  const { name, summary, stage, owner } = req.body || {};
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  db.prepare('UPDATE projects SET name = ?, summary = ?, stage = ?, owner = ? WHERE id = ?')
    .run(name ?? p.name, summary ?? p.summary, stage ?? p.stage, owner ?? p.owner, req.params.id);
  res.json(projectDetail(req.params.id));
});

app.delete('/api/projects/:id', (req, res) => {
  const info = db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: '项目不存在' });
  res.json({ ok: true });
});

app.post('/api/projects/:id/difficulties', (req, res) => {
  const { title, solution } = req.body || {};
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  if (!title || !String(title).trim()) return res.status(400).json({ error: 'title 必填' });
  const id = 'd' + Date.now();
  db.prepare('INSERT INTO difficulties (id, project_id, title, resolved, is_new, solution, days) VALUES (?, ?, ?, 0, 1, ?, 0)')
    .run(id, req.params.id, String(title).trim(), solution || '待制定对策');
  res.status(201).json(rowToDifficulty(db.prepare('SELECT * FROM difficulties WHERE id = ?').get(id)));
});

app.patch('/api/difficulties/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM difficulties WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: '难点不存在' });
  const { resolved, solution, title } = req.body || {};
  const nextResolved = resolved === undefined ? d.resolved : bool(resolved);
  const resolvedAt = nextResolved === 1
    ? (d.resolved_at || new Date().toISOString().slice(0, 19).replace('T', ' '))
    : null;
  db.prepare('UPDATE difficulties SET resolved = ?, resolved_at = ?, solution = ?, title = ? WHERE id = ?')
    .run(nextResolved, resolvedAt, solution ?? d.solution, title ?? d.title, req.params.id);
  res.json(rowToDifficulty(db.prepare('SELECT * FROM difficulties WHERE id = ?').get(req.params.id)));
});

app.get('/api/projects/:id/inspections', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  res.json(db.prepare('SELECT * FROM inspections WHERE project_id = ? ORDER BY date DESC').all(req.params.id));
});

app.post('/api/projects/:id/inspections', (req, res) => {
  const { date, status, comment } = req.body || {};
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  if (!status) return res.status(400).json({ error: 'status 必填：通过 / 待整改 / 高风险' });
  const id = 'i' + Date.now();
  db.prepare('INSERT INTO inspections (id, project_id, date, status, comment) VALUES (?, ?, ?, ?, ?)')
    .run(id, req.params.id, date || new Date().toISOString().slice(0, 10), status, comment || '');
  res.status(201).json(db.prepare('SELECT * FROM inspections WHERE id = ?').get(id));
});

// 助手问答：有 LLM_API_KEY 时走大模型 Function Calling，否则用库内数据本地作答。
app.post('/api/chat', async (req, res) => {
  const { message, scope } = req.body || {};
  if (!message || !String(message).trim()) return res.status(400).json({ error: 'message 必填' });
  if (process.env.LLM_API_KEY) {
    try {
      const { runChat } = require('./llm-tools');
      const answer = await runChat(db, String(message), scope || null);
      return res.json(answer);
    } catch (err) {
      console.error('LLM 调用失败，回退本地作答：', err.message);
    }
  }
  const s = globalStats();
  const text = String(message);
  let reply;
  let sources = [];
  if (text.includes('最多')) {
    const top = db.prepare(
      `SELECT p.id, p.name, COUNT(*) AS c FROM projects p
       JOIN difficulties d ON d.project_id = p.id AND d.resolved = 0
       GROUP BY p.id ORDER BY c DESC LIMIT 1`).get();
    reply = top
      ? `当前待解决难点最多的是 ${top.name}（共 ${top.c} 项）。`
      : '当前没有待解决难点。';
    if (top) sources = [{ type: 'project', id: top.id, label: top.name }];
  } else if (text.includes('检查') || text.includes('未通过') || text.includes('待整改')) {
    const rows = db.prepare(
      `SELECT p.id, p.name, i.comment FROM projects p
       JOIN inspections i ON i.project_id = p.id
       WHERE i.date = (SELECT MAX(date) FROM inspections WHERE project_id = p.id)
       AND i.status != '通过'`).all();
    reply = rows.length
      ? '目前有 ' + rows.length + ' 个项目待整改：' + rows.map((r) => r.name + '：' + r.comment).join('；')
      : '当前所有纳管项目的最近一次检查均已通过。';
    sources = rows.map((r) => ({ type: 'project', id: r.id, label: r.name }));
  } else {
    reply = `当前共纳管 ${s.totalProjects} 个项目，待解决难点 ${s.unresolved} 项（其中本期新增 ${s.newCount} 项），检查通过率 ${s.passRate}%。`;
  }
  res.json({ reply, sources, stats: s, model: 'local-fallback' });
});

app.listen(PORT, () => {
  console.log(`AI项目管家后端已启动：http://localhost:${PORT}（DB: ${DB_PATH}）`);
  console.log('未设置 LLM_API_KEY 时，/api/chat 使用库内数据本地作答。');
});

module.exports = { app, db, globalStats, trend, projectDetail };
