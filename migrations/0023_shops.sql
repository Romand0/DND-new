-- 圆桌物资投送·商店：DM 用「装备库子集 + 定价」组成商店投放全桌，玩家自助购买。
-- items 存 JSON ShopItem[]（含冻结的 equipmentSnapshot 与 DM 定价），售价以 price 为结算权威。
CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  items TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shops_campaign_status
  ON shops(campaign_id, status, updated_at);
