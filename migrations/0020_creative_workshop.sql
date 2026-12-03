-- 团组内创意工坊：提交/审核/发布快照、技能模板库、流程团组归属
-- 装备与法术仍落原生表，发布行通过 data.workshop 附加工坊元数据。

CREATE TABLE IF NOT EXISTS workshop_submissions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  seed_id TEXT,
  status TEXT NOT NULL,
  title TEXT NOT NULL,
  payload TEXT NOT NULL,
  flow_payload TEXT,
  author_id TEXT NOT NULL,
  reviewer_id TEXT,
  review_note TEXT,
  revision_no INTEGER NOT NULL DEFAULT 1,
  revision_of TEXT,
  submitted_at INTEGER,
  reviewed_at INTEGER,
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workshop_submissions_campaign
  ON workshop_submissions(campaign_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workshop_submissions_target
  ON workshop_submissions(campaign_id, kind, target_id, revision_no DESC);

CREATE TABLE IF NOT EXISTS workshop_abilities (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workshop_abilities_campaign
  ON workshop_abilities(campaign_id, updated_at DESC);

-- NULL = 既有全局流程；工坊发布的流程写入创建团组
ALTER TABLE flows ADD COLUMN campaign_id TEXT;

CREATE INDEX IF NOT EXISTS idx_flows_campaign
  ON flows(campaign_id, updated_at DESC);
