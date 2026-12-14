-- notifications 表：站内通知中心（V9-4 P1）
-- 通知是索引层：只存事件类型、源引用、摘要与跳转路径，消息体保留在各源表。
-- 幂等：(event_key, recipient_id) 唯一约束 + 写入端 ON CONFLICT DO NOTHING，源模块可安全重试。
-- 读状态在行上：read_at 单列支持单条已读与全部已读；增量拉取游标用 (created_at, id) 复合序（与 table_messages 一致）。
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_key TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  actor_id TEXT,
  summary TEXT,
  link TEXT,
  read_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (event_key, recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_notifications_inbox
  ON notifications(recipient_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON notifications(recipient_id, read_at);
CREATE INDEX IF NOT EXISTS idx_notifications_campaign
  ON notifications(campaign_id, created_at, id);

-- 通知偏好：每账号一行，总开关 + 静音事件类型（JSON 数组）；写入端过滤，已落库通知不追溯
CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  muted_types TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);
