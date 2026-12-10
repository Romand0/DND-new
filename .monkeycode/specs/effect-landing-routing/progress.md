# 进度：effect-landing-routing

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把「效果落地」从写死在漏斗里，升级为按操作注册的声明式路由（`auto`/`dm`/`hybrid`）：UI 与普通操作无异，`dm` 路由的效果由 DM 在回合末审核窗口补全，再由同一漏斗 `applyTurnCommit` 按正常时序落账。复用现有特性三级解析与法术绑定解析，不建第二套记录系统。

## 阶段状态
- [x] P1 注册与路由：`effectLanding` 字段 + 默认推导 + 法术绑定带出（零行为变更）
- [x] P2 op 结构化效果草稿：`TurnCommitEffectDraft` + 玩家弹窗填充
- [x] P3 审核窗口落地编辑器：三态呈现 + dm 落地入口 + dm 二次结算弹窗（用完整法术结算）
- [x] P4 漏斗统一落账：`applyTurnCommit` 分支 + auto-accept 路由感知 + 试点注册
- [ ] P5（未来，另立 spec）：回合内实时 step / `player.move` 流式 / 反应打断联锁

当前：P1–P4 已完成并合并 main。`probe-effect-landing` 20/20。全量回归中含 16 条 active-skills、9 条 reaction 失败，经核对在 main 基线同样失败（与本功能无关，属存量）。

## 已决策
- **桌面落地在「回合末审核窗口」内，不做 v1 回合内流式**：审核先于 `applyTurnCommit`，天然满足正常时序；流式是更大协议改造，另立 spec（P5）。
- **复用攻击 op 自结算模型而非另造通道**：`attack` 已「玩家出数字、DM 校对」，把同一模型推广到 `cast`/`feature-use`（带 `effectDraft`）。
- **注册双源沿用现有优先级**：REGISTRY > SPEC_DB > 云端绑定 > 种子 > manual 兜底，禁止绕过统一解析器。法术侧另加本地覆盖表 `SPELL_LANDING_OVERRIDES`（v1 试点 `sacred-flame` → hybrid）。
- **反应仍走独立通路**：反应常为另一个 actor，塞不进玩家单 actor 漏斗，维持 `reaction-engine` 现状。
- **纯 manual 不追求自动化**：`dm` 路由只给合规落地窗口与时序，不减少 DM 规则工作量。
- **伤害草稿存抗性前意图值**：`cast` 的 `effectDraft.amount` 取 `onCastResolved.baseAmount`（抗性前），由漏斗 `resolveManualDamage` 按目标抗性结算一次，避免玩家弹窗已抗性 + 漏斗二次抗性的双算；治疗无抗性直接用终值。
- **P3 落地入口用数值编辑器（简化）**：`dm`/`hybrid` op 在审核卡内提供 效果类型/数值/伤害类型 三件套填写，DM 确认即 `finalizedBy='dm'`。
- **dm 二次结算弹窗复用 `CombatSpellModal`（`previewOnly` 模式）**：审核卡「用完整法术结算」按钮以 `initialSpellId` 预选、`previewOnly` 跳过法术位/材料/castLogs 与 HP 落账，只走检定→伤害→收尾，把结果回填 `effectDraft`（`finalizedBy='dm'`）；最终仍由「应用并广播」经 `applyTurnCommit` 落一次，避免双扣。弹窗内改换目标会覆盖草稿目标。
- 放弃方案：v1 直接上「回合内每步往返（player.move 流式）」—— 玩家回合碎裂、DM 成瓶颈，且协议改动过大，延后到 P5。

## 下一步
1. 扩展试点注册面：更多 `hybrid` 法术；`dm` 纯 manual 特性的状态/豁免结构化落地（当前状态落地仅支持 `statusIds`，编辑器未采集）。
2. 回 B5 尾 2 条（`alter-self`/`bestow-curse`）。

## 验证方式
- 本功能探针：`NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-effect-landing.cjs`（20/20）
- 人工复核：`manual-verify.md`（Track A 控制台三态断言 / Track B 双开 UI 审核卡）
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh /tmp/qbuild.log`
- 全量基线：`sh scripts/probes/run.sh`（存在存量失败项，见上）

## 分支与提交
- 分支：`feature/effect-landing-routing`（已合并 main 后删除）
- 关键提交：`cb3396d`(P1) · `c998434`(P2) · `aa5b2fc`(P3) · `c1b49c4`(P4)
