-- workshop_events：创意工坊事件流（提交/审核/发布/归档），供 V9-4 通知系统消费
-- 通知是索引层，不复制条目内容；recipient_id 为空表示团组内 DM 广播
CREATE TABLE IF NOT EXISTS workshop_events (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  submission_id TEXT,
  target_id TEXT,
  kind TEXT,
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  recipient_id TEXT,
  summary TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workshop_events_inbox
  ON workshop_events(recipient_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_workshop_events_campaign
  ON workshop_events(campaign_id, created_at, id);
