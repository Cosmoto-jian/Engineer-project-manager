-- AI项目管家：3 张核心表
-- projects（项目主表）/ difficulties（难点明细表）/ inspections（检查记录表）
-- SQLite 方言；数据库文件默认 ./data/app.db（见 server/index.js），不入库。

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,              -- 项目 ID，如 p1 / p<时间戳>
  name        TEXT NOT NULL,                 -- 项目名称
  summary     TEXT NOT NULL DEFAULT '',      -- 项目概括
  stage       TEXT NOT NULL DEFAULT '立项启动', -- 当前阶段
  owner       TEXT NOT NULL DEFAULT '未指派',   -- 负责人
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+8 hours'))
);

CREATE TABLE IF NOT EXISTS difficulties (
  id          TEXT PRIMARY KEY,              -- 难点 ID，如 d1 / d<时间戳>
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,                 -- 难点描述
  resolved    INTEGER NOT NULL DEFAULT 0,    -- 是否已解决：0 未解决 / 1 已解决
  is_new      INTEGER NOT NULL DEFAULT 1,    -- 是否本期新增：0 否 / 1 是
  solution    TEXT NOT NULL DEFAULT '待制定对策', -- 解决对策
  days        INTEGER NOT NULL DEFAULT 0,    -- 滞留天数（未解决时累计）
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+8 hours')),
  resolved_at TEXT                            -- 解决时间（用于 7 日趋势统计）
);

CREATE TABLE IF NOT EXISTS inspections (
  id          TEXT PRIMARY KEY,              -- 检查 ID，如 i<时间戳>
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,                 -- 检查日期 YYYY-MM-DD
  status      TEXT NOT NULL DEFAULT '待整改', -- 检查结论：通过 / 待整改 / 高风险
  comment     TEXT NOT NULL DEFAULT '',      -- 检查评语
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+8 hours'))
);

CREATE INDEX IF NOT EXISTS idx_difficulties_project ON difficulties(project_id);
CREATE INDEX IF NOT EXISTS idx_difficulties_created ON difficulties(created_at);
CREATE INDEX IF NOT EXISTS idx_difficulties_resolved ON difficulties(resolved_at);
CREATE INDEX IF NOT EXISTS idx_inspections_project ON inspections(project_id);
