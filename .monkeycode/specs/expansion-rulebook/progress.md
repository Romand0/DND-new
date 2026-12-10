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
