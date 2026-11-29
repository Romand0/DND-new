-- 角色成长任务：有效等级提升时逐级生成，玩家只填写结构化选择，DM 审核后白名单落卡。
-- 唯一键含路径版本：同一目标等级的数据修订会生成新任务，历史任务保留。

CREATE TABLE IF NOT EXISTS growth_tasks (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  assigned_user_id TEXT,
  scene_id TEXT,
  from_level INTEGER NOT NULL,
  target_level INTEGER NOT NULL,
  status TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  path_version TEXT NOT NULL,
  path_snapshot TEXT NOT NULL,
  items TEXT NOT NULL,
  choices TEXT NOT NULL,
  base_updated_at INTEGER NOT NULL,
  submitted_at INTEGER,
  reviewer_id TEXT,
  reviewed_at INTEGER,
  review_note TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (campaign_id, character_id, target_level, path_version)
);

CREATE INDEX IF NOT EXISTS idx_growth_tasks_campaign_status
  ON growth_tasks (campaign_id, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_growth_tasks_character
  ON growth_tasks (character_id, target_level);
