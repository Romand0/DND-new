# 进度：manual-record-upgrade（战斗手动记录优化）

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把手动记录从「引擎旁路」收敛为「引擎降级模式」：伤害类型/抗性、动作经济、结构化日志与自动攻击链共用同一套规则，避免免疫/抗性/再生被手动补录绕过。

## 阶段状态
- [x] P0-1 伤害类型贯通：来源（武器/法术/其他效果）+ 13 类伤害选择，抗性/易伤/免疫实时预览，再生否定条件可用（已合 main 3a2f3a5）
- [x] P0-1b 材质判定显式化：魔法/镀银/精金收进折叠「高级选项」，三态（自动/是/否）覆盖文本推断（本分支）
- [x] P0-2 命中判定接引擎：d20+加值、优劣势两颗骰、自然 1/20、重击标记（已合 main dd5c7cc）
- [x] P0-3 动作经济细化：动作/附赠/反应/自由四类消耗 + 多重攻击次数归一（本分支）；弹药/装填消耗暂缓（见决策）
- [x] P0-4 历史格写回定位 + 单条记录撤销（本分支）：手动记录按 DM 点选的历史格写回，撤销仅回退该条记录文本/日志
- [x] P1-1 直接伤害/效果伤害：新增「伤害模板」，无攻击检定（环境/陷阱/持续伤害/已命中法术/反伤），任意目标，复用抗性引擎（本分支）
- [x] P1-2a 豁免模板：单目标掷豁免 vs DC，失败全额/成功减半或免伤（与 aoe_save 同语义，纯函数 `data/manualSave.resolveManualSave`）（已合 main 0d746d2）
- [x] P1-2b 范围施法：多选目标逐目标豁免 vs DC（火球式），失败全额/成功减半，逐目标独立落账并扣 1 动作
- [x] P1-2c 区域施法：几何拾取（形状+尺寸+朝向）复用 `computeAoeCells` 推格子集，落地持久 `BattlegroundZone`，由 `zoneRules` 在进入/回合结束触发（已合 main）
- [x] P2-0 未接入引擎技能自动跳转手动记录：manual 通道 / `engineAvailable=false` 不再只弹 alert，改为打开手动记录并携带 `ManualFeatureContext`（名称/描述/hint）在弹窗顶部展示；技能入口已扣动作/池，手动记录强制「不消耗动作」（已合 main）
- [x] P1-3a 状态/条件模板：附加/解除状态实例，走 `statusManager` 生命周期（放映按回合过期、模拟永续待手动解除），复用条件闭包与力竭等级累积；数据层 `data/manualStatus.applyManualStatus/removeManualStatus`（已合 main）
- [x] P2-1 声明会话（多步骤）：同一技能可连续叠加多个模板步骤，每步立即生效并保持弹窗；资源在首步按所选消耗扣一次、后续步骤强制不消耗；首步后隐藏「取消」，只能「结束声明」收尾（本分支）
- [x] P1-3a-2 内联豁免门：伤害/状态模板可选择「先进行豁免」，同一模板内完成 d20 vs DC 与后果（伤害成功减半或免伤、状态成功不附加），不单独成步（本分支）
- [ ] P1-3b 移动/推撞模板、物品/地形模板

当前：P1-2 手动记录（豁免/范围/区域）、P2-0 技能手动兜底跳转、P1-3a 状态/条件模板、P2-1 声明会话、P1-3a-2 内联豁免门均已完成并合 main。

## 已决策
- 复用 `data/damageRules` 的 `resolveDamage`：手动伤害与自动攻击同一结算入口，弹窗预览与确认落账共用 `data/manualDamage.resolveManualDamage`
- 未声明伤害类型保持旧行为（原样通过 + 日志提示），默认值仍为空，避免老习惯被迫选类型
- 免疫/0 伤害不触发击倒：勾选「致命」仅在最终伤害 > 0 时生效
- 来源判定：武器按攻击方式文本自动推断魔法/镀银/精金，DM 可在折叠「高级选项」用三态（自动/是/否）显式覆盖；法术视为魔法，其他效果无来源标签
- 命中判定抽 `data/manualAttack.resolveManualAttackRoll`：与 CombatAttackModal 同语义（优/劣势任一骰自然20直接命中，优先于自然1与取高低；自然1必失）
- 重击只做标记：伤害由 DM 输入最终值，不自动翻倍；自然20 自动重击且不可取消，手动重击可勾选/取消
- 放弃方案：在 hook 内联抗性计算 —— 无法探针测试，且与 CombatDamageModal 双实现易漂移
- 放弃方案：沿用「攻击检定总值」输入 —— 无法识别自然 1/20，改为 d20+加值
- 动作经济接 store 现有 API：动作/附赠/反应分别调用 `consumeCombatantAction/BonusAction/Reaction`，自由不消耗；确认前用 `canUseAction/BonusAction/Reaction` 拦截已用尽资源
- 多重攻击只扣一次资源：次数经 `normalizeManualAttackCount` 归一到 1~10，日志标注「×N（N 击合计）」
- 弹药/装填消耗暂缓：手动记录没有武器实例引用，强行加弹药选择器会引入半套装备状态；等 P1 引入武器选择后再统一，当前由 DM 在装备面板手动扣减
- 写回格优先级：DM 点选的历史格（round 有效）> 当前回合；round<0（模拟模式主体选择器）或越界回退当前回合，抽 `lib/combatWriteCell.resolveRecordWriteCell` 纯函数
- 撤销范围只含记录本身（播放格 rounds/roundsDm 或模拟 operationLog 一条），不回退 HP 与装备变更，避免误伤已结算伤害；切换战斗记录时清空撤销栈
- 方向修正（2026-11-27）：手动记录只补自动流程未覆盖的能力。放弃「武器选择 + 弹药/装填自动消耗」——与 CombatAttackModal 重复；转向新增记录类型
- P1-1 直接伤害：抽出 `applyManualDamageOutcome` 供攻击/直接伤害共用（抗性、致命击倒、HP/临时 HP 文案单实现）；伤害模板默认来源「其他效果」、默认消耗「不消耗」
- P1-2 豁免/范围/区域走「模板注册表」`components/combat/manualRecordTemplates.ts`（单一事实源）：新增模板只改「登记一条 + 表单区块 + 结算分支」，按钮行/标题/切模板重置/关闭清空自动驱动
- 范围施法判定：逐目标单 d20 + 自动豁免加值（可全局覆盖）vs DC，复用 `resolveManualSave`；每目标独立 `applyManualDamageOutcome`，一次 `recordOperation` 汇总；默认消耗动作
- 区域施法原点：取施法者沙盘棋子格（`findTokenPos`），锥/线/立方用朝向、球/柱忽略；落地走纯函数 `data/manualZone.buildManualZone`（供 hook 与探针共用，几何单一事实源仍是 `computeAoeCells`）
- 区域伤害结算不入手动通道：区域落库后由 `zoneRules`/`useZoneEffects` 在进入/回合结束统一触发，与 flow zone 同引擎；`createdRound` 放映取当前回合、模拟为 0，持续>0 时换算 `expireRound`
- 未接入引擎技能兜底：`handleFeatureUse` 的 manual 分支（`channel==='manual'` 或 `engineAvailable===false`）改为打开手动记录，写入 `ManualFeatureContext`（`types/combat`）在弹窗顶部展示技能描述+hint；因入口已扣动作/池，`setManualRecordType` 在 context 存在时强制 `actionCost='free'`，`confirm/cancel` 清空 context 避免污染后续普通手动记录
- 状态/条件模板：附加走 `statusManager.applyEffect`（力竭自动累积等级），解除按 definitionId 结束全部活跃实例；放映模式按回合过期、模拟模式永续；数据层抽 `data/manualStatus` 供 hook 与探针共用，DM 附加跳过免疫判定（手动裁定）
- 声明会话（P2-1）：同一技能多步骤语义。每步确认立即落账并重置表单（保留模板与来源技能上下文），弹窗保持；资源仅首步扣一次（后续 `manualActionCost` 强制 `free`，成本选择器在 `declarationSteps>0` 时禁用）；首步后隐藏「取消」，仅「结束声明」收尾（已落账效果不回滚，关闭即结束）
- 内联豁免门（P1-3a-2）：把「先豁免再决定后果」内联进伤害/状态模板（不单独成步）。门复用 `resolveManualSave`（与豁免模板同语义），加值/DC 复用豁免字段、骰值与优劣势用门自有的 `gateD20/gateD20Second/gateRollMode`；伤害门 `halfOnSave` 决定成功减半还是免伤，状态门成功即不附加。模板默认值经 `ManualRecordFormDefaults.gate*` 登记，切模板/关闭自动重置

## 操作记忆库（2026-12-12，多步声明版）
- 目标：一次「声明会话」为最小单位存档（可含多步），走同一技能时询问是否调用；应用后逐步复用同一手动弹窗预填，骰值/目标现场填；战斗列表上方「记住我的操作」入口管理。
- 数据：`data/manualMemoryStore.ts`（团组隔离 `scopedKey`；`ManualMemory{id,featureKey,label,steps[],useCount}`，`steps` 为 `{templateType,fields}[]`；`upsert/findByFeature/touch/rename/remove/clear`；兼容旧单步格式迁移；单调时间戳保证最近优先）。
- 记录时序：改为「结束声明」时整体落库——`confirmManualRecord` 每步把快照 push 到 `pendingStepsRef`，`finishManualDeclaration`（含 cancel-with-steps）统一 upsert；空声明不记。首步确定 `declarationLabelRef`（技能名→方式→状态名→'手动操作'）。
- 调用 UI：技能 manual 分支不再 `window.confirm`，改为打开默认表单并设 `memoryOffer`；弹窗顶部「检测到操作记忆《X》（N 步），是否调用？」横幅（应用记忆/忽略），应用后 `applyManualMemory` 载入步骤队列并在 `manualMemoryReplay` 横幅显示「第 i/n 步」，`confirm` 后自动预填下一步（逐步复用对应模板 UI），终步后回落默认值。
- 管理页：`src/pages/ManualMemoryList.tsx`（步骤级摘要/重命名/删除/清空），路由 `/combat/memory`；`CombatList` 顶部「记住我的操作」按钮。
- 探针：`scripts/probes/probe-manual-memory.cjs`（13 断言，多步写入/去重覆盖/大小写/增删改清）。UI 可见性：headless 校验 `/combat` 按钮与 `/combat/memory` 渲染无报错。

## 下一步
1. P1-3：状态/条件、移动/推撞、物品/地形模板
2. P2：结构化日志 payload、常用模板收藏

## 验证方式
- 本功能探针：`QUIET=1 node scripts/probes/probe-manual-damage.cjs`（31 断言）、`probe-manual-attack-roll.cjs`（19 断言）、`probe-manual-action-cost.cjs`（15 断言）、`probe-manual-write-cell.cjs`（13 断言）、`probe-manual-direct-damage.cjs`（10 断言）、`probe-manual-save.cjs`（9 断言）、`probe-manual-zone.cjs`（18 断言）、`probe-manual-status.cjs`（16 断言，状态附加/解除/回合过期/力竭累积）、`probe-feature-manual-fallback.cjs`（5 断言，技能手动兜底路由）、`probe-manual-save-gate.cjs`（20 断言，内联豁免门模板默认值与成败后果）
- 基线回归：regeneration / condition-immunity / breath-weapon / seed-query
- 构建：`npm run build`

## 分支与提交
- 分支：`feature/manual-record-save-template`（豁免，已合 main 0d746d2）、`feature/manual-record-range-zone`（范围/区域，已合 main）、`feature/manual-record-feature-fallback`（技能手动兜底跳转，已合 main）、`feature/manual-record-status-template`（状态/条件模板，已合 main）、`feature/manual-record-declaration-session`（声明会话）、`feature/manual-record-inline-save-gate`（内联豁免门）
- 关键提交：`feat(combat): 手动记录新增豁免模板`、`feat(combat): 手动记录新增范围施法与区域施法模板`、`feat(combat): 未接入引擎技能自动跳转手动记录并展示描述`、`feat(combat): 手动记录新增状态/条件模板`、`feat(combat): 手动记录支持同一技能多步声明会话`、`feat(combat): 伤害/状态模板内联前置豁免门`
