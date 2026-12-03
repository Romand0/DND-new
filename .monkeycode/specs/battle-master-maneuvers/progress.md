# 进度：battle-master-maneuvers

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把战斗大师 16 条卓越战技整理为统一资源、统一状态语义、按触发时机分通道的复杂技能体系样板；先修正规则偏差，再逐步接入全部战技。

## 阶段状态
- [x] P0 规则正确性：豁免属性、推撞 15 尺、骰面成长、提示、探针
- [x] P1 状态与物品：来源感知、缴械落地、起身 UI
- [x] P2 简单主动通道：精准攻击、重整旗鼓、格挡（40 项探针全绿，待合并）
- [ ] P3 反应与盟友链：反击、指挥官奇袭、灵动攻击、扰乱打击
- [ ] P4 攻击形态与移动：诡诈、突刺、横扫、灵巧步法
- [ ] P5 全量回归与文档收尾

当前：P0/P1 已合并推送（main `ca26668`）；P2 已实现并通过 40 项探针（H1-H6 新增），待提交合并。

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

## 下一步
1. 提交 P2 改动 → rebase origin/main → `--no-ff` 合 main → main 门禁复验 → push → 删分支 `feature/battle-master-p2-active`。
2. 进入 P3：反击、指挥官奇袭、灵动攻击、扰乱打击。

## 验证方式
- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`，期望 exit 0。
- 战技探针：`scripts/probes/probe-p62.cjs`（需要本地 dev server，`BASE_URL` 默认 5174）。
- P0 断言：摔绊/缴械力量豁免；推撞失败移动 3 格；L5/L10/L18 骰面 `1d8/1d10/1d12`；提示含当前骰面。
- 全量基线：`sh scripts/probes/run.sh` 末行 `ALL PROBES OK`（P5 执行）。
- 2026-12-03 实测：P0 26 pass / 0 fail；P1 34 pass / 0 fail（含 E 来源感知、F 缴械、G 起身）；P2 40 pass / 0 fail（新增 H1-H6 精准/重整/格挡）；`npx tsc -p tsconfig.app.json --noEmit && npm run build` exit 0。

## 分支与提交
- 当前分支：`feature/battle-master-p2-active`（基于 main `ca26668`）
- 已合并：P0 `acdc0c8`；P1 merge `9570a3f`（main `ca26668` 后的 workshop/rest 提交已同步）。
- P2 关键改动：featureSpecs/healEngine（HealSpec 扩展 + resolveHealDice）、battleMaster（parryAbilityBonus/precisionAttackBonus）、featureCapabilities（parry 通道 + 三战技注册 + attackRollBonus）、featureChannelRunner/turnCommitApply（healTargetId/abilityMod）、CombatAttackModal（精准攻击控件）、DamageAbsorbModal（die 形态）、CombatSession（格挡 die + 重整旗鼓盟友）、PlayerSpectate/MyTurnPanel（玩家端接线）、reactionRules（parry 来源）、probe-p62（H1-H6）。

## 踩坑记录
- Vite dev server 长时间运行后 HMR 会给模块 URL 加 `?t=`，探针里的动态 `import('/src/...')` 与源码里的 `@/...` 可能拿到两个模块实例（store 内存缓存不共享）。表现为落地写入成功但探针读不到状态/待办/池扣。跑探针前重启 dev server（`--force`）即可消除。
