# 进度：battle-master-maneuvers

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把战斗大师 16 条卓越战技整理为统一资源、统一状态语义、按触发时机分通道的复杂技能体系样板；先修正规则偏差，再逐步接入全部战技。

## 阶段状态
- [x] P0 规则正确性：豁免属性、推撞 15 尺、骰面成长、提示、探针
- [x] P1 状态与物品：来源感知、缴械落地、起身 UI
- [x] P2 简单主动通道：精准攻击、重整旗鼓、格挡（40 项探针全绿，已合并推送）
- [x] P3 反应与盟友链：反击、指挥官奇袭、灵动攻击、扰乱打击（代码完成 + tsc/build 通过；探针待有 Playwright 环境时补跑）
- [x] P4 攻击形态与移动：诡诈、突刺、横扫、灵巧步法（DM 端代码完成 + tsc/build 通过；玩家端灵巧/横扫为半自动限制，探针待补跑）
- [x] P5 玩家端攻击形态接线（A 段完成 + tsc/build 通过；探针 14/14）
- [x] P6 玩家端反应链：广播 pendingReactions + 只读提示 + 请求 DM（DM 端结算；探针并入 14/14）

当前：P0-P6 全部完成并合并推送，main `9caf5cb`；tsc + qbuild 通过；领域探针 `probe-battle-master-forms` 14/14 + p61/p62/active-skills 全绿。

## 已决策
- 单一事实源：骰面/DC/豁免属性集中到 `src/data/battleMaster.ts`，注册表只声明通道与文案。
- 骰面按角色等级派生：L10 d10、L18 d12，其余 d8；不新增卡面字段。
- 纯位移 rider 不挂占位状态：`save.failStatus` 改为可选，推撞只走 `push`。
- 提示文案动态化：`hint` 支持函数形态，按攻击者展示当前骰面与正确豁免属性。
- 缴械不修改角色卡源数据：只清战斗层手持 + 生成地面物品 token。
- 状态来源写入 `metadata.sourceId/sourceName`，恐惧/挑衅按来源过滤。
- 未实现战技继续保持 manual 兜底，不因规划而改变现有语义。
- P2 精准攻击注册为 `attack_rider + attackRollBonus`（不进伤害 rider 列表，在攻击弹窗内在确认时扣池、骰值并入攻击总值，支持掷骰前后开启）。
- P2 重整旗鼓走 `heal` 通道：`superiorityDice + abilityMod:charisma + target:ally`，DM/玩家端骰值弹窗（HealRollModal）扩展盟友目标选择与卓越骰面派生。
- P2 格挡走新 `parry` 通道：reactionRules 按通道补齐 `damage_taken` 减伤机会（不依赖卡面 reaction 声明），DamageAbsorbModal 支持 `die` 形态（骰值 + 敏捷调整值，clamp≤伤害）。
- 玩家端精准攻击池扣随 `feature-use` op 提交；turnCommitApply 对 `attack_rider + attackRollBonus` 例外放行扣池。
- P3 反击：`reactionOnly + reactionTrigger=melee_miss`，`reactionRules` 加 `melee_miss` 事件与检测器（受击本人反应）；命中后伤害弹窗按来源注入「反击」rider（消耗 1 骰加伤害）。
- P3 指挥官奇袭：攻击动作内入口（`handleFeatureUse` 特判 `feature.name==='指挥官奇袭'`），确认时扣 1 卓越骰 + 附赠动作，`addReactionPrompts(ally, 'feature:指挥官奇袭')` 生成盟友反应攻击；骰主是战斗大师，经 `ReactionPrompt.riderOwnerId` 透传到伤害弹窗 `buildReactionRiderOption`。
- P3 灵动攻击：`attack_rider + moveGrant + requiresAllyTarget`；命中后 `setMoveGrant(ally, {exemptFromId:target})`，DM 拖拽完成半速反应移动，移动时对原目标跳过借机，移动后/回合推进清授权。
- P3 扰乱打击：`attack_rider + pendingIncoming`；命中后给除施加者/目标外存活者 `addPendingAdvantage`（targetId=目标，expireOnCombatantId=施加者），他人攻击该目标时 `detectPending` 命中。
- P4 灵巧步法：新增 `EffectType='ac_modifier'` + 状态 `evasive_footwork`（`effects[].config.amount` 回退到实例 `metadata.acBonus`）；`combatStore.getStatusAcBonus` 汇总进 `computeCombatantAc`（PC/NPC 均加）；通道复用 `status` 并加 `status.acFromDie/untilNextTurn`，`executeFeatureChannel` 把本次卓越骰骰值写入 `instanceEffects` 的 `ac_modifier` 与 `metadata.acBonus`。DM 端 `handleFeatureUse` 对 `acFromDie` 弹 `DiceInputModal` 线下掷骰；播放模式锚定至下一回合开始，模拟模式保持手动解除。玩家端缺 `rolledDice` 时 `turnCommitApply` 拒绝提交避免空耗（由 DM 结算）。
- P4 诡诈攻击：`attack_rider + selfAdvantageOnUse{scene:'attack',rangeFeet:5}`；DM 端入口弹目标选择 → `executeFeatureChannel` 给自身写针对该目标的 `addPendingAdvantage`（expireOnCombatantId=自身），附赠动作在确认时扣；命中时卓越骰 rider 照常结算。
- P4 突刺攻击：`attack_rider + reachBonus:5`；`CombatAttackModal` 加 `reachBonus` prop + 触及开关（仅近战武器显示），`getRangeTier` 近战判定 +5 尺；命中卓越骰 rider 照常。
- P4 横扫攻击：`attack_rider + sweep{rangeFeet:5}`（不并入主目标伤害）；`getAttackRiders` 输出 `sweep.dice/damageType`；`CombatDamageModal` 加副目标选择（由 `CombatSession` 按沙盘 1 格内计算 `sweepCandidates`）+ 命中勾选 + 卓越骰骰值输入；`applyAttackRiders` 记行，`CombatSession.applyDamageNow` 用 `handleApplyDamage` 独立结算副目标 HP（DM 端）。
- P5 玩家端 A 段：`types/realtime` 的 `attack.riders` 增 `secondaryTargetId/secondaryDamage/secondaryDamageType`；`MyTurnPanel` 派生 `reachBonus`（传 `CombatAttackModal`）与 `sweepCandidates`（传 `CombatDamageModal`），`recordAttackOp` 序列化补齐 choice/secondary 字段；`turnCommitApply` attack 分支对副目标 rider 逐条 `applyDamage`（独立于主目标）；`PlayerSpectate` 对 `selfAdvantageOnUse` 弹新建 `FeatureEnemyTargetModal`（诡诈）、对 `status.acFromDie` 弹 `DiceInputModal`（灵巧，op 带 `rolledDice`）。
- P5 反应类调研结论：`buildCombatDelta` 不广播 `reactionPrompts`，玩家端无反应数据源/提交入口；故反应类（格挡/反击）与指挥官奇袭玩家端入口拆为 P6，见 tasklist。
- P6 玩家端反应链（只读口径）：`CombatRosterEntry` 增 `pendingReactions`（仅未消费），`buildCombatDelta` 按参战者投影；`PlayerSpectate` 汇总绑定角色的未决机会常驻横幅 + 「请求 DM 处理」本地提示；不新增 reaction op，结算继续由 DM 端反应队列驱动。

## 经验沉淀（2026-12-05）
- 探针环境可自助搭建：`npm install -g playwright` + `playwright install chromium`；缺系统库先 `apt-get update -y` 再 `playwright install-deps chromium`。probes 用 `NODE_PATH=$(npm root -g)` 解析全局包。
- 新增数据级探针 `probe-battle-master-forms.cjs`：沿用 p62 的 sandbox 播种 + `evaluate` 直调 store/引擎范式，覆盖四战技语义与 P6 广播，14/14 一次通过。
- 回归定性：`probe-reaction` 9 项 UI 链失败（7a/7b/8a/8d/8e/17h-k）在 P4 前基线 `cee9583` worktree 上复现同款，判定为环境/UI 链问题，与 P4-P6 无关；不做盲目修复。
- 经济模式：用户指示不做全量 `run.sh`，仅跑改动领域探针（forms/p61/p62/active-skills）。

## 下一步
1. 如后续需要全量基线：`BASE_URL=http://localhost:5174 sh scripts/probes/run.sh`（先冷重启 dev server；已知 probe-reaction 9 项 UI 链在无头环境失败）。
2. 玩家端反应若要升级为「玩家自助结算」，再评估新增 reaction op 与上下文同步（P6 当前为只读半自动口径）。

## P3 接班计划（2026-12-04 规划，已实现，保留作对照）
复用通用反应引擎 `detectReactions` → `ReactionPrompt` → `reactionQueue` → `resolution`。分类：
- 反击：owner=被攻击者，reaction resolution='attack'（复用现有反应攻击）。
- 指挥官奇袭：owner=盟友，战技在指挥官卡上，需「授予」而非自身来源。
- 灵动攻击：owner=盟友，命中后授予半速移动授权。
- 扰乱打击：attack_rider + 一次性 incoming 优势标记。

### T3.1 反击
- 新增事件 `{kind:'attack_miss', attackerId(落空者), targetId(防守者)}`：DM `onAttackMiss`、玩家 `turnCommitApply` `op.hit=false` 分支补发（当前仅在命中时 `detectReactions`，见 `CombatSession.tsx:2799` / `turnCommitApply.ts:137`）。
- `types/combat.ts:82` `ReactionTrigger` 加 `'melee_miss'`；`reactionRules.ts` 加检测器：落空为近战（`getMeleeReachCells` 非 null）且防守者有「反击」且 `canReact`，产出 `ownerId=防守者, attackerId=落空者`。
- 反应攻击目标解析 `opp.moverId ?? opp.attackerId` 已可用，链路零改动。
- 命中加骰：反应攻击 `DamageModal` 加反击 rider（消耗 1 卓越骰追加伤害）。

### T3.2 指挥官奇袭
- 战技在指挥官卡上、行使人（owner）是盟友，不能只靠 `getOwnerReactionSources(ally)`。
- 入口：攻击动作内「放弃本次攻击发动指挥官奇袭」开关 → 扣 `consumeCombatantBonusAction` + 1 卓越骰 → 选盟友。
- 用 `combatStore.addReactionPrompts(record.id, allyId, [match], round)` 投递，`trigger='commander_strike'`、`resolution='attack'`、`targetId=指挥官原攻击目标`。
- 反应攻击目标解析增加：`trigger==='commander_strike'` 取 `opp.targetId`；行权扣**盟友**反应，指挥官的骰/附赠在发令时扣。

### T3.3 灵动攻击
- 命中后消耗 1 骰 + 选盟友，授予「本反应内半速移动、对原攻击目标免借机」一次性授权。
- 现有 `resolution='movement'` 是强制瞬移（`useForcedMove`），此处要盟友自移动。建议新增 `moveGrant { fromId, exemptFromId, maxFeet }` 挂盟友 combatant，DM 拖拽盟友棋子完成，移动时对该 `exemptFromId` 跳过借机，用掉即清（半自动）。

### T3.4 扰乱打击
- 复用 `attack_rider`，优势作用于「他人对该目标的下一次攻击」。现有 `PendingAdvantageSource` 只从攻击者读（`advantageRules.ts:380`）。
- 扩展 `PendingAdvantageSource.appliesTo: 'self' | 'incoming'`：命中时把 incoming 源写在**目标**上，`fromId=指挥官`、`expireOnCombatantId=指挥官`。
- 攻击算优势时额外读 `ctx.target` 的 incoming 源，过滤 `fromId !== attackerId` 且未消费；攻击确认时标记 `consumed`。

### 共用改动
- `types/combat.ts`：`ReactionTrigger` + melee_miss/commander_strike；`PendingAdvantageSource` + appliesTo。
- `reactionRules.ts`：miss 检测器、指挥官授予、目标侧 incoming 读取。
- `featureCapabilities.ts` / `featureSpecs.ts` / `battleMaster.ts`：四战技注册（反击 reaction/melee_miss；指挥官 reaction 授予；灵动 reaction 移动授权；扰乱 attack_rider+pending）。
- `CombatSession.tsx`：miss 发事件、指挥官开关+盟友选择、反应攻击目标解析、反击伤害 rider、灵动移动授权。
- `turnCommitApply.ts`：玩家端 miss 事件、incoming 优势消费、指挥官/灵动 op。
- `PlayerSpectate.tsx` / `MyTurnPanel.tsx`：玩家端对齐。
- `probe-p62.cjs` 加 I1-I4 数据级断言。

### 待用户确认（新会话先问）
- 指挥官奇袭入口：攻击动作内开关（推荐）vs 独立动作按钮。
- 灵动攻击：DM 拖拽半自动（推荐）vs 弹窗自动位移。
- 反击命中加骰：伤害弹窗 rider（推荐）vs 反应确认时询问。

## 验证方式
- 构建：`sh scripts/qbuild.sh`（低 token，完整日志落 `/tmp/qbuild.log`），期望 `BUILD OK`。
- 战技探针：`scripts/probes/probe-p62.cjs`（需要本地 dev server，`BASE_URL` 默认 5174）。
- P0 断言：摔绊/缴械力量豁免；推撞失败移动 3 格；L5/L10/L18 骰面 `1d8/1d10/1d12`；提示含当前骰面。
- 探针静默：`QUIET=1 node scripts/probes/probe-p62.cjs` 只输出 FAIL 与汇总。
- 全量基线：`sh scripts/probes/run.sh` 末行 `ALL PROBES OK`（P5 执行）。
- 2026-12-03/04 实测：P0 26 pass；P1 34 pass；P2 40 pass / 0 fail（H1-H6 精准/重整/格挡）；全程 `npm run build` / `qbuild` exit 0。

## 分支与提交
- 当前分支：`feature/battle-master-p4-forms`（基于 main `a377c4a`）
- 已合并：P0 `acdc0c8`；P1 merge `9570a3f`；P2 merge `7ebc59a`；低 token 工作流 merge `7776d18`；P3 merge `a377c4a`。
- P4 关键改动：types/status（EffectType + ac_modifier）、statusLibrary（evasive_footwork）、combatStore（getStatusAcBonus + computeCombatantAc 汇总）、featureCapabilities（status.acFromDie/untilNextTurn + attackRider.reachBonus/selfAdvantageOnUse/sweep + 四战技注册）、featureChannelRunner（status acFromDie/untilNextTurn + attack_rider selfAdvantageOnUse）、attackRiders（sweep 选项/选择/记行）、CombatAttackModal（reachBonus 触及开关）、CombatDamageModal（sweep 副目标/命中/骰值）、CombatSession（灵巧骰值弹窗 + 诡诈目标弹窗 + 突刺 reach prop + 横扫副目标 HP + buildReachBonus）、types/realtime 与 turnCommitApply（op.rolledDice + 灵巧缺骰拒绝）。

## 踩坑记录
- Vite dev server 长时间运行后 HMR 会给模块 URL 加 `?t=`，探针里的动态 `import('/src/...')` 与源码里的 `@/...` 可能拿到两个模块实例（store 内存缓存不共享）。表现为落地写入成功但探针读不到状态/待办/池扣。跑探针前重启 dev server（`--force`）即可消除。
