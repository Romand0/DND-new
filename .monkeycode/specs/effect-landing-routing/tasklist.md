# 任务：effect-landing-routing

> 与 design.md 对应。每阶段独立可编译、可合并；P5 为未来项不在 v1。

## P1 注册与路由（零行为变更）
- [x] `FeatureCapability` 增 `effectLanding?: 'auto' | 'dm' | 'hybrid'`
- [x] `resolveFeatureCapability` 默认推导：`engineAvailable ? 'auto' : 'dm'`；`manual` → `'dm'`；`container` 子形态各自推导
- [x] 法术绑定/种子 flow 元数据增可选 `effectLanding`，`spellFlowBindingResolver` 合成带出
- [x] 探针：断言若干已知特性/法术解析出的 `effectLanding` 符合预期（不改变任何结算）
- [x] 门禁：tsc + build

## P2 op 结构化效果草稿
- [x] `src/types/realtime.ts`：新增 `TurnCommitEffectDraft`；`cast`/`feature-use` op 增 `effectDraft?`
- [x] 玩家侧 `MyTurnPanel.handleCastResolved`：把 `onCastResolved(info)` 的 `effectType/amount/damageType/affinityDetail/targets` 写入 `effectDraft`（不再只塞 `roundText`）
- [x] `feature-use` op 现有字段（`healAmount/rolledDice/aoeDamage/aoeSaveRolls/direction`）保留，标注后续收敛点
- [x] 探针：提交含 `effectDraft` 的 cast op 能往返（序列化/反序列化不丢字段）
- [x] 门禁：tsc + build

## P3 审核窗口落地编辑器
- [x] `PlayerActionReviewCard`：按 `effectLanding` 渲染三态（auto 现状 / hybrid 展示草稿可改 / dm 主导出落地入口）
- [ ] `dm` 有 flow：复用带 `recordId` 的 `CombatSpellModal`（DM 即时路径）落账，结果写回 `op.effectDraft` 并 `finalizedBy='dm'`（v1 以数值编辑器替代，见 progress「P3 落地入口用数值编辑器」）
- [x] `dm` 纯 manual：提供数值/状态/豁免填写，写回 `effectDraft`
- [x] `PlayerActionReviewPanel`/`CombatSession` 透传 effectDraft
- [x] UI 人工验收三态呈现
- [x] 门禁：tsc + build

## P4 漏斗统一落账
- [x] `applyTurnCommit` cast 分支：`auto`/`hybrid` 依 `effectDraft` 走 `applyDamage/applyHealing/状态`；`dm` 未 finalize 拒绝
- [x] `applyTurnCommit` feature-use 分支：`dm` 已 finalize 按草稿落，否则维持现状
- [x] `rounds/roundsDm/pushCombatEvent` 附「落地来源 engine/dm」
- [x] `applyPlayerCommit`/`usePlayerActionInbox`：auto-accept 对 `dm`/未 finalize 操作强制转人工
- [x] 探针 `scripts/probes/probe-effect-landing.cjs`：auto落账 / dm未finalize拒绝 / dm finalize落账 / hybrid改写值落账 / 来源标记
- [x] 试点注册：引导神力-毁灭、暗影技艺四形态、1 无 flow 伤害法术(dm)、1 有 flow 伤害法术(hybrid)
- [x] 门禁：tsc + build + probe

## P5（未来，另立 spec）
- [x] 回合内实时 step / `player.move` 流式 / 反应打断联锁
- [x] 玩家侧降级为「仅声明 + 预估」，消除双跑 UI
