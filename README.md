# AI项目管家 — 工程项目风险监控管理与AI决策平台

Apple 浅色极简 Bento 风格的项目风险监控与对话式决策平台：
左侧 75% 为「总—分」双层联动的 Bento 看板，右侧 25% 为上下文感知的 AI 助手侧边栏。

- **总览页**：4 格 KPI、难点闭环分布环形图、项目卡点排行胶囊条形图、项目已解决难点排行、近 7 日难点走势折线图
- **项目子页**：项目概括、最近检查情况、本期新增难点高亮卡、难点全量清单（状态筛选）
- **助手侧边栏**：范围随总览 / 子页自动切换，快捷提问胶囊，回答带可点击溯源标记；输入 `/` 呼出斜杠命令直接改库
- **视觉**：`#F5F5F7` 画布、`#FFFFFF` 浮起卡片、`#FBFBFD` 右侧助手栏；语义色 `#0071E3` / `#FF3B30` / `#34C759` / `#FF9500`

## 架构：3 张表 + 混合查询

```
┌──────────────┐   ┌──────────────────┐   ┌──────────────────┐
│   index.html │   │  server/index.js │   │ server/llm-      │
│  浅色 Bento   │──▶│  Express + SQLite │──▶│ tools.js         │
│  看板 + 助手  │   │  REST API        │   │ Function Calling │
└──────────────┘   └──────────────────┘   └──────────────────┘
                              │
              ┌───────────────┼───────────────┐
              ▼               ▼               ▼
        projects        difficulties     inspections
        项目主表         难点明细表        检查记录表
```

| 数据表 | 核心字段 |
| --- | --- |
| `projects` | 项目 ID、名称、概括、阶段、负责人 |
| `difficulties` | 难点 ID、关联项目 ID、描述、是否已解决、是否本期新增、对策、创建时间、解决时间 |
| `inspections` | 检查 ID、关联项目 ID、检查日期、结论、评语 |

- **精确统计走 Function Calling**：问「总共有几个待解决难点」时，大模型调用 `get_global_stats` 等工具查库返回准确数字，杜绝口算幻觉。
- **定性分析走上下文注入**：问「检查评语里反复提到什么问题」时，把筛选后的项目文本与难点记录注入 Prompt，模型提炼洞察并附带原始记录 ID 实现前端溯源跳转。

## 本地运行

前端（零后端，直接预览）：

```bash
# 用浏览器直接打开 index.html 即可（演示数据内置，顶栏可一键清空 / 恢复演示数据）
open index.html
```

后端（Node.js ≥ 22.5，SQLite 为 Node 内置 `node:sqlite`，无需另装数据库）：

```bash
cd server
npm install
npm start
# 打开 http://localhost:3000（index.html 由后端静态托管）
# 数据库文件默认落到 server/data/app.db（已在 .gitignore 中忽略）
```

大模型接入（可选；不设则 `/api/chat` 用库内数据本地作答）：

```bash
export LLM_API_KEY="你的 key"        # 必填，不硬编码、不入库
export LLM_BASE_URL="https://api.openai.com/v1"   # OpenAI 兼容接口，可换成自有网关
export LLM_MODEL="gpt-4o-mini"
npm start   # 在 server/ 目录下执行
```

## REST API（`server/index.js`）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/stats` | 全局统计（服务端 SQL 计算） |
| GET | `/api/trend?days=7` | 近 N 日新增 / 解决趋势 |
| GET / POST | `/api/projects` | 项目列表（`?q=` 搜索）/ 新建项目 |
| GET / PATCH / DELETE | `/api/projects/:id` | 项目详情（含难点与检查历史）/ 修改 / 删除 |
| POST | `/api/projects/:id/difficulties` | 登记一条新增难点 |
| PATCH | `/api/difficulties/:id` | 更新难点（`resolved` 标记解决） |
| GET / POST | `/api/projects/:id/inspections` | 检查历史 / 新增一条检查记录 |
| POST | `/api/chat` | 助手问答 `{ message, scope }`，有 key 时走 Function Calling |

## Function Calling 工具（`server/llm-tools.js`）

| 工具 | 用途 |
| --- | --- |
| `get_global_stats` | 全局统计：项目总数、待解决 / 已解决 / 本期新增、检查通过率 |
| `list_difficulties` | 按项目 / 是否解决 / 是否本期新增列出难点明细 |
| `get_project_detail` | 单个项目完整详情（概括、阶段、负责人、难点、检查历史） |
| `summarize_inspections` | 各项目最近一次检查的结论、日期与评语，可只看未通过 |

## 斜杠命令（右侧助手输入框）

| 指令 | 说明 |
| --- | --- |
| `/new [项目名称]` | 新建并纳管一个项目 |
| `/del [项目名称]` | 删除指定项目（需二次确认） |
| `/add [项目名] [难点描述]` | 为指定项目登记一条新增难点 |
| `/done [难点关键词]` | 将匹配的难点标记为已解决 |
| `/check [项目名] [通过/待整改] [评语]` | 更新项目最新检查结论 |

## 键盘快捷键

| 按键 | 作用 |
| --- | --- |
| `/` | 在助手输入框呼出指令菜单 |
| `↑` / `↓` | 指令菜单内上下切换高亮 |
| `Tab` | 补全选中指令的参数模板，并选中首个占位参数（再按 `Tab` 跳到下一个） |
| `Esc` | 先关闭指令菜单；在项目子页再按一次返回总览 |
| `⌘K` / `Ctrl+K` | 聚焦全局搜索框 |
| `Enter` | 发送消息 / 执行指令 |

## 目录结构

```
.
├── index.html            # 前端单文件：浅色 Bento 看板 + 助手侧边栏 + 斜杠命令
├── README.md
├── .gitignore
└── server/
    ├── index.js          # Express 入口：REST API + 静态托管 + 演示数据播种
    ├── llm-tools.js      # Function Calling 工具定义与大模型调用
    ├── schema.sql        # projects / difficulties / inspections 三张表
    └── package.json      # 依赖：express（SQLite 为 Node 内置 node:sqlite）；npm 命令在 server/ 目录执行
```
