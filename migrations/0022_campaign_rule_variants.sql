-- 团组层拓展规则选集：仅存「可挂载」规则 id 子集（campaign.ruleVariants）。
-- 内嵌且不可关闭的规则不依赖此列；此列决定可切换规则（如火焰区域照明房规）是否生效。
-- 默认开启火焰区域照明，保证既有团组升级后行为不变；未配置/空数组时按默认集兜底。
ALTER TABLE campaigns ADD COLUMN rule_variants TEXT NOT NULL DEFAULT '["homebrew-fire-lighting"]';
