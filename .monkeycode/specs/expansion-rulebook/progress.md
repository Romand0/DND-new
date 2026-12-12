# 进度：expansion-rulebook（拓展规则书接入 + 机制覆盖默认）

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
让出版物「拓展」类可接入并按团组规则书集筛选，同时验证拓展书的机制规则能否覆盖 5e 默认处理。
首个试点：塔莎的万事坩埚 · 法师剑咏「剑歌」（AC 加智力调整值，至少 +1）。

## 分层结论（本次调查）
- L1 可见性（数据）：rulebooks 只喂 `filterByCampaignScope`，加书 = 目录条目 + 条目 source 对齐。
- L2 内容（选项/法术/装备）：装备/法术/怪物走 store 分片；子职走 options.json（非 subclasses.ts，后者仅旧卡别名映射）。塔莎子职/法术/魔法物品种子尚未抽取。
- L3 被动规则表（passiveRules.ts）：UNARMORED_AC_RULES / AFFINITY_RULES / SPEED_MOD_RULES / DARKVISION / 先攻优劣势 / 被动检定——覆盖默认公式加一行即可，但全局、按特性名命中。
- L4 主动/检定注册表：featureCapabilities REGISTRY / advantageRules 探测器 / checkModifierRules / reactionDefinitions / statusLibrary。
- L5 装配与呈现：无「可选特性替换」「随书启停规则变体」层——塔莎可选职业特性（替换自然探索者/宿敌）当前无数据模型，需新层。

## 阶段状态
- [x] P1 登记塔莎为 expansion + 进入拓展分区
- [x] P2 剑歌 AC 覆盖接入 status 引擎（acFromAbility/acMin + featureAcBonus 纯函数）
- [x] P3 数据级探针 `probe-expansion-override.cjs`（13/13）
- [ ] P4 塔莎内容切片（魔法物品 / 法术 / 子职）抽取入种子，跑通图鉴按书显隐
- [ ] P5「可选职业特性替换」数据模型（OptionTrait/Feature 增 optional/replaces）+ 装配逻辑

当前：P1-P3 已合并待推送；P4/P5 待后续会话。

## 已决策
- 书选择只控显隐、不控引擎（现状）：属实，rulebooks 无引擎消费点。模块规则是否生效看「角色卡是否带该特性/是否注册」。
- 剑歌 AC 走 status 通道而非 UNARMORED_AC_RULES：剑歌是有时限/条件的激活增益，非永久无甲公式；status 的 ac_modifier 才是正确覆盖点（灵巧步法先例）。
- 拓展只登记塔莎一本：先单本试点，XGE 等待接。

## 下一步
1. P4：为塔莎魔法物品写抽取（源 `data/DND5e_chm/塔莎的万事坩埚/魔法物品/魔法物品详述/*.html`，GBK，按稀有度分文件、`|` 分隔名/英文名），产出 `public/seed/塔莎的万事坩埚/装备/<分类>.json` 并外科式更新 `索引.json`（count/shards/sources/version）。
2. 塔莎法术走 `build-spell-seed` 流程；子职作为 options.json 条目（source=塔莎）接入。
3. 若验替换语义：`OptionTrait`/`Feature` 增 `optional`/`replaces`，装配端按替换隐藏被替换特性。

## 验证方式
- 本功能探针：`QUIET=1 node scripts/probes/probe-expansion-override.cjs`（期望 OK 13 pass）
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`（期望 BUILD OK）

## 分支与提交
- 分支：`feature/expansion-rulebook-override`
- 关键提交：见 git log（登记塔莎 + 剑歌 AC 覆盖 + 探针）

## 拓展规则统一层（rule-variant-catalog，pushed 8ab78057）
可选机制与嫁接机制统一为「拓展规则」，可标源、可按团组只挂载子集、可覆盖 5e 默认。
- 数据模型：`types/ruleVariant.ts`（`RuleVariant`：id/name/source/category/domain/summary/overrides/implemented/defaultEnabled；分类 `grafted|optional|variant|subsystem`）。
- 目录：`data/ruleVariants.ts`（provenance 单一事实源；剑歌标源塔莎 implemented=true；夹击/重伤/血与伤/法术点/工具熟练/同时效应标源 DMG/XGE implemented=false；`listRuleVariantsBySource` 按书分组）。
- 团组层选集：`data/ruleVariantScope.ts`（`setRuleVariantScope`/`getRuleVariantScope`/`isRuleVariantEnabled`/`getEnabledRuleVariants`/`subscribeRuleVariantScope`）。默认空集 = 全部按 5e 默认，行为零改动。
- 注入：`Campaign` 增可选 `ruleVariants?: string[]`；`CampaignContext` 切换团组时 `setRuleVariantScope(cur?.ruleVariants ?? [])`。
- 探针：`scripts/probes/probe-rule-variants.cjs` 16/16（provenance 完整/默认空集/子集挂载+脏 id 过滤/按书分组）。

### 阶段状态
- [x] R1 目录 + 分类 + provenance + 团组选集钩子 + CampaignContext 注入
- [x] R2 后端持久化：迁移 `0022_campaign_rule_variants.sql` 新增 `campaigns.rule_variants`（默认 `["homebrew-fire-lighting"]`）；`campaigns/index.ts` 与 `[id].ts` 读写透传；`updateCampaign` patch 增 `ruleVariants`
- [x] R3「设置→特殊规则」UI：按来源书分区、分类/接入徽记、来源覆盖说明、codeRef；`mountable` 规则（火焰照明）可挂载，其余显示内嵌/待接入
- [x] R3b 引擎门控：`visionRules.getLightTierAt` 按 `isRuleVariantEnabled('homebrew-fire-lighting')` 决定火焰照明；未配置回落默认集，显式空集关闭
- [x] R3c 独立「特殊规则」管理页：`/settings/rules`（`pages/SpecialRules.tsx`，Settings 导航 + App 路由）；分区「5E 基础 / 三宝书内置补丁 / 拓展规则书 / 其他出版物」，按书分组，支持**整本接入/移除**与按条挂载；团组设置原内嵌面板改为跳转入口
- [ ] R4 首例接入引擎：夹击（需先给 `Combatant` 增 `side`/阵营，因 `advantageRules` 现无阵营字段）
- [ ] R5 可选特性替换：`OptionTrait`/`Feature` 增 `optional`/`replaces` + 装配端按替换隐藏
### 关键缺口
- 夹击等团队规则需 `Combatant.side`（现无 side/team/faction，仅 isPc 可推断，不足以判定「敌对」）。
- 规则引擎须统一走 `isRuleVariantEnabled(id)` 分流，未接入条目仅展示不改行为。

## 特殊规则独立管理页（R3c，pushed a1f9a307）
把「特殊规则」从团组设置内嵌面板独立成 `/settings/rules`，集中管理已接入/可挂载/待接入规则。
- 页面：`src/pages/SpecialRules.tsx`（团组 DM 可改，成员只读；乐观更新 + `updateCampaign` + `refresh` 回落）。
- 数据：`src/data/baseRules.ts`（`BASE_RULES`：动作经济/优势/AC/豁免/死亡豁免/力竭/休息/专注/光照/掩护/条件/先攻，常开展示）；`src/data/ruleVariantSections.ts`（`classifyRuleSource`/`ruleMountStatus`/`mountableIdsOf`/`buildRuleSections`，纯函数）。
- 分区：`core`（三宝书补丁，来源含「城主指南/玩家手册/怪物图鉴」）→ `expansion`（拓展书，来源取自 `listPublicationsByCategory().expansion` + XGE）→ `other`（剑湾/自创等）。
- 整本接入：按来源分组的 `mountableIds` 批量增删 `campaign.ruleVariants`；空的可挂载组显示「整本常开/暂无可挂载规则」。
- 路由/导航：`App.tsx` 嵌套 `<Route path="rules">`；`Settings.tsx` NAV_ITEMS 增「特殊规则」。
- 探针：`scripts/probes/probe-rule-sections.cjs` 19/19（基础清单/分区归类/状态判定/整本 id）；R1 探针仍 30/30；tsc 0；qbuild BUILD OK。

## 嫁接规则 provenance 清单（已核对代码）
用户确认的「已内嵌于基础规则」与勘查发现的嫁接规则，登记在 `data/ruleVariants.ts`（category=grafted/variant，implemented=true，带 codeRef）：
- **火焰区域照明**（自创·社区经验，房规）：`src/data/visionRules.ts:132`，着火区以火把口径 明亮20尺/微光40尺（4/8 格切比雪夫）。原文注释明确「非 5e 标准」。
- **法术卷轴价格**（城主指南 2024 / 5R）：`src/data/spellScrolls.ts:22`，`SCROLL_PRICE_BY_LEVEL`。用户确认采用 2024 DMG（5R）卷轴价目；部分团组规则按 5R 取值。
- **哈普托斯历节日**（剑湾冒险者指南/SCAG）：`src/data/calendarData.ts:21`，12 月×30 天 + 月末节日 + 闰年盾会日。
- **剑歌 AC 加值**（塔莎）：`src/data/featureCapabilities.ts:571`。
- **效应范围转格子**（DMG 2014 + XGtE，勘查新增）：`src/data/aoeShapes.ts:3`，模板法（DMG/XGtE 几何覆盖）与标记物法（XGtE 离散格）二选一，XGtE 明言不混用。

已核对为 **5e 基础规则（非嫁接）**：死亡豁免、力竭、休息、恐惧等状态、施法材料评估、黑暗视觉/被动检定派生——均为 PHB 基线，无需标拓展来源。

### 部署注意（R2）
- `0022_campaign_rule_variants.sql` 需**先手动 apply**再部署含 `SELECT ... rule_variants` 的 Functions，否则团组列表/详情会 500（列不存在）。
- 默认子集 `["homebrew-fire-lighting"]`；刻意配置为 `[]` 时火焰照明关闭（区别于「未配置」回落默认）。
