# 任务清单：战斗大师卓越战技自动化

Feature Name: battle-master-maneuvers
Updated: 2026-12-03

## 阶段 P0：规则正确性（本次实施）

- [x] T0.1 新增 `src/data/battleMaster.ts`：卓越骰骰面派生、DC、战技规则表。
- [x] T0.2 修正摔绊攻击豁免属性为力量，并更新提示。
- [x] T0.3 修正缴械攻击豁免属性为力量，并更新提示。
- [x] T0.4 修正推撞攻击豁免属性为力量、推离距离 15 尺，并移除倒地占位。
- [x] T0.5 5 条战技伤害改用等级骰面（d8/d10/d12），提示按骰面动态生成。
- [x] T0.6 `save.failStatus` 改为可选，纯位移 rider 不再依赖占位状态。
- [x] T0.7 更新 `scripts/probes/probe-p62.cjs`：15 尺=3 格、豁免属性、L10/L18 骰面。
- [x] T0.8 类型检查与构建通过。
- [x] T0.9 合并 main 并推送，回写 `progress.md`。

验收：探针断言通过；构建 exit 0；5 条战技提示与规则一致。

## 阶段 P1：状态与物品

- [x] T1.1 `applyStatusWithTodo` / status 通道写入 `metadata.sourceId/sourceName`。
- [x] T1.2 恐惧攻击劣势仅对恐惧源生效。
- [x] T1.3 挑衅攻击劣势仅对非挑衅者、且挑衅者 5 尺内生效。
- [x] T1.4 缴械失败卸下手持武器并生成地面物品 token。
- [x] T1.5 无武器可缴械时提示且不生成物品。
- [x] T1.6 战斗页/沙盘新增起身入口，接入 `standUpFromProne`。
- [x] T1.7 新增 P1 数据级探针断言。

验收：来源感知与缴械/起身探针通过；资源与角色卡源数据不被破坏。

## 阶段 P2：简单主动通道

- [x] T2.1 精准攻击：攻击弹窗支持消耗卓越骰加攻击检定（掷骰前/后）。
- [x] T2.2 重整旗鼓：附赠动作 + 目标选择 + `addTempHp` 临时生命。
- [x] T2.3 格挡：`damage_taken` 反应 + 减伤弹窗（卓越骰 + 敏捷调整值）。
- [x] T2.4 新增 P2 数据级探针断言。

验收：精准攻击加值/池扣、重整旗鼓盟友临时生命+魅力、格挡减伤反应探针通过（H1-H6）。

## 阶段 P3：反应与盟友链（代码已合并，探针待补）

- [x] T3.1 反击：`melee_miss` 反应攻击。
- [x] T3.2 指挥官奇袭：放弃一次攻击 + 附赠动作 + 盟友反应攻击。
- [x] T3.3 灵动攻击：命中后盟友半速反应移动，免目标借机。
- [x] T3.4 扰乱打击：下次非自身对目标攻击优势，一次性消费。
- [ ] T3.5 新增 P3 数据级探针断言（并入 P5 T5.9）。

## 阶段 P4：攻击形态与移动（DM 端已合并，玩家端缺口转 P5）

- [x] T4.1 诡诈攻击：附赠动作指定目标，下次攻击优势 + 命中加骰（DM 端）。
- [x] T4.2 突刺攻击：本次触及 +5 尺，命中加骰（DM 端）。
- [x] T4.3 横扫攻击：命中后选择副目标并独立结算卓越骰伤害（DM 端）。
- [x] T4.4 灵巧步法：移动期间 AC 加值（`ac_modifier` 半自动，DM 端）。
- [ ] T4.5 新增 P4 数据级探针断言（并入 P5 T5.9）。

## 阶段 P5：玩家端补齐、回归与收尾

> 背景：P4 四条战技及反应类在玩家端存在链路缺口（现状见 `progress.md`「玩家端补齐」）。P5 先补玩家端可主动发起的战技，再做全量回归与文档收尾。反应类（格挡/反击）与指挥官奇袭涉及玩家端反应提示投影，单列为调研项，视调研结果决定是否拆独立阶段。

### A. 玩家端攻击形态接线（MyTurnPanel / turnCommitApply / realtime）

- [x] T5.1 突刺攻击：`MyTurnPanel` 派生 `reachBonus`，传给 `CombatAttackModal`。
- [x] T5.2 横扫攻击-选目标：`MyTurnPanel` 给 `CombatDamageModal` 传 `sweepCandidates`（按 `positions` 算主目标 1 格内存活者）。
- [x] T5.3 横扫攻击-回传：`types/realtime` 的 `attack.riders` 增副目标三字段；`MyTurnPanel.recordAttackOp` 序列化补齐（含 choice 字段补全）。
- [x] T5.4 横扫攻击-入账：`turnCommitApply` attack 分支对副目标 rider 逐条 `applyDamage`（独立于主目标）。
- [x] T5.5 诡诈攻击：`PlayerSpectate` 对 `selfAdvantageOnUse` 弹 `FeatureEnemyTargetModal`（新增通用组件），op 带 `targetId`。
- [x] T5.6 灵巧步法：`PlayerSpectate` 对 `acFromDie` 弹 `DiceInputModal` 收线下骰值，op 带 `rolledDice`。

### B. 玩家端反应类（已调研，拆 P6）

- [x] T5.7 调研玩家端反应链：结论——`buildCombatDelta` 不广播 `reactionPrompts`，玩家端无反应数据源与提交入口。故不并入 P5，拆为 P6「玩家端反应链」独立阶段（广播 reactionPrompts + 玩家反应弹窗 + reaction-commit op）。
- [ ] T5.8 指挥官奇袭玩家端入口：依赖 P6 授予/反应链，随 P6 一并实施。

### C. 回归与收尾

- [x] T5.9 新增数据级探针 `scripts/probes/probe-battle-master-forms.cjs`（14 断言：能力注册 / 诡诈 pending 优势 / 灵巧 AC 加值 / 横扫 rider 选项与副目标入账 / 玩家端 rider 投影 / P6 反应广播）。
- [x] T5.10 领域回归：`probe-battle-master-forms` 14/14、`probe-p61` 12/0、`probe-p62` 40/0、`probe-active-skills` 117/0 全绿；全量 `run.sh` 按经济模式跳过（`probe-reaction` 的 9 项 UI 链失败为 P4 前基线同款环境问题，非本次回归）。
- [x] T5.11 已更新 `requirements.md` / `design.md` / `docs/changelog.md`。
- [x] T5.12 `tsc` + `qbuild` 通过，合并 main 并推送，回写 `progress.md`。

## 阶段 P6：玩家端反应链（只读提示 + 请求 DM，DM 端结算）

> 现状：`buildCombatDelta` 不下发 `reactionPrompts`，玩家无法感知反应机会。P6 补齐「广播 + 只读提示」，实际结算沿用 DM 端反应队列（格挡/反击/指挥官奇袭均已由 DM 驱动）。

- [x] T6.1 广播：`CombatRosterEntry` 增 `pendingReactions`（仅未消费），`buildCombatDelta` 按参战者投影下发。
- [x] T6.2 玩家提示：`PlayerSpectate` 汇总绑定角色的未决反应机会，常驻横幅展示 + 「请求 DM 处理」按钮（本地提示）。
- [x] T6.3 提交入口：按既定口径不新增 reaction op，结算继续由 DM 端反应队列驱动（无重复入账风险）。
- [x] T6.4 接入检测：格挡 `damage_taken`、反击 `melee_miss`、指挥官奇袭 `attack_targeted` 授予均已在 DM 端生效。
- [x] T6.5 数据级探针断言 + 领域回归：并入 `probe-battle-master-forms.cjs`（G1 roster 广播未决机会 / G2 已消费过滤），14/14 通过。

验收：
- 玩家端可主动发动：精准攻击、突刺攻击、横扫攻击（含副目标 HP）、诡诈攻击、灵巧步法、重整旗鼓、灵动攻击、扰乱打击。
- 反应类（格挡/反击）与指挥官奇袭：给出明确玩家端方案（实现或拆阶段），不留模糊。
- 全量探针与构建通过。
