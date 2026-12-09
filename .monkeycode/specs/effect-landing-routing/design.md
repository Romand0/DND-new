# 设计：effect-landing-routing（效果落地路由）

> 把「效果落地」从写死在漏斗里，升级为按操作注册的声明式路由：`auto`（引擎结算）/`dm`（DM 结算）/`hybrid`（引擎草稿 + DM 确认）。UI 与普通操作无异，落地按正常时序进入同一条结算漏斗。

## 1. 目标与非目标

**目标**
- 玩家操作（施法/特性/主动动作）在 UI 上与普通操作无差别，仍是正常声明 + 正常时序。
- 部分操作的「效果落地」交给 DM：由 DM 在审核窗口内补全/裁定，结果写回该 op 的「结构化效果草稿」，再由同一漏斗 `applyTurnCommit` 落账。
- 注册做到「本地（代码/静态 JSON）+ 云端（绑定表/种子）」双源，编辑配置即可接入，无需为每个法术/特性写代码。

**非目标（本 spec v1 不做）**
- 不做回合内实时流式提交（`player.move` 逐步上报 / 反应打断联锁）。本 spec 的落地发生在**回合末审核窗口**内，天然满足「审核先于 `applyTurnCommit`」的时序。
- 不改变反应（reaction）通路：反应常是另一个 actor，仍走独立 DM 结算（见 `reaction-engine`），不硬塞进玩家单 actor 漏斗。
- 不追求把纯 manual 内容自动化；`dm` 路由只提供合规落地窗口与时序，不减少 DM 的规则工作量。

## 2. 现状与缺口

### 2.1 已有的注册表面（正是「本地/云端注册」）
- 特性：`resolveFeatureCapability` 三级解析 —— `REGISTRY`（代码）→ `SPEC_DB`（仓库静态 JSON）→ `manual` 兜底（`src/data/featureCapabilities.ts:735-752`）。
- 子形态：`container` 通道已支持同一特性下不同形态不同落地（`引导神力`/`暗影技艺` 混有 `heal`/`aoe_save`/`reaction`/`manual`，`src/data/featureCapabilities.ts:663-719`）。
- 法术：`spellFlowBindingResolver` 合并云端 `spell_flow_bindings` 与种子自绑定（云端优先、种子兜底）。

### 2.2 缺口
- `manual` 的落地是**异步提示**（`executeFeatureChannel` 对 manual 返回 `note:null`，只弹「请手动结算」），未进入回合时序。
- **施法 op 只「申报」不落效果**：`cast` op 仅带 `spellId/spellName/slotLevel/targetId/concentration`，漏斗只扣法术位/动作/专注、写事件（`src/lib/turnCommitApply.ts:261-286`），不结算伤害/治疗/状态；`CombatSession` 无「审批施法后重开法术弹窗结算」的路径。
- 对比：`attack` op 自带 `damage.amount/type` 并被漏斗直接 `applyDamage`（`src/lib/turnCommitApply.ts:102-114`）——攻击是「玩家出数字、DM 校对」的自结算模型，施法/特性没有对齐。

**结论**：本 spec 就是把「攻击 op 自结算」推广为「任意 op 可带结构化效果草稿 + 落地路由」，并让 `manual` 从异步提示升级为「审核窗口内按序落地」。

## 3. 分层架构

```
声明层（不变）
  玩家弹窗 CombatSpellModal / MyTurnPanel / 特性按钮
    └─ 产出 op（新增 effectDraft）
          │
          ▼
路由解析（新增）
  resolveFeatureCapability / spellFlowBindingResolver
    └─ 带出 effectLanding: 'auto' | 'dm' | 'hybrid'
          │
          ▼
审核层（扩展 PlayerActionReviewCard/Panel）
  auto    → 无需 DM 干预
  hybrid  → 展示引擎草稿，DM 可改
  dm      → 强制 DM 补全/裁定（复用 DM 端即时控件/带 recordId 的法术弹窗）
     └─ DM 确认写回 op.effectDraft（finalizedBy='dm'）
          │
          ▼
落地层（漏斗统一）
  applyTurnCommit
    ├─ attack（现状：op.damage 直接落）
    ├─ cast / feature-use（新增：op.effectDraft 落）
    └─ 写回合记录时附「落地来源」
```

## 4. 生成/解析规则

### 4.1 `effectLanding` 的默认推导（不破坏现有行为）
- 特性：`engineAvailable ? 'auto' : 'dm'`；`channel==='manual'` → `'dm'`；`container` 子形态各自推导。
- 法术：有可用 flow 绑定（云端或种子）→ `'auto'`；无 flow → `'dm'`；可在绑定/种子上显式覆盖为 `'hybrid'`（引擎跑大头、留白交 DM）。
- 显式注册优先于推导；解析优先级沿用现有：REGISTRY > SPEC_DB > 云端绑定 > 种子 > manual 兜底。

### 4.2 注册字段（schema 草案）
- `FeatureCapability` 增：`effectLanding?: 'auto' | 'dm' | 'hybrid'`。
- 法术绑定侧：在 `spell_flow_bindings` / 种子 flow 元数据增可选 `effectLanding`，经 `resolveSpellBindings/resolveFlowBindings` 带出。

## 5. 数据模型：结构化效果草稿

在 `src/types/realtime.ts` 的 `TurnCommitOp` 联合上，为 `cast` 与 `feature-use` 增加可选 `effectDraft`（`attack` 已有 `damage`，保持不动）：

```ts
export interface TurnCommitEffectDraft {
  effectType: 'damage' | 'heal' | 'status' | 'none';
  /** 目标（施法/AOE/治疗对象） */
  targets?: { id: string; name: string }[];
  /** 伤害/治疗量（玩家 dry-run 或 DM 填写） */
  amount?: number;
  damageType?: string;
  /** 逐目标豁免结果（DM 采集/AOE）；缺省按各引擎兜底 */
  saveResults?: Record<string, 'success' | 'fail'>;
  /** 要挂载的标准状态 definitionId */
  statusIds?: string[];
  /** 抗性/亲和明细文本（展示用） */
  affinityDetail?: string;
  /** 落地来源标记 */
  finalizedBy?: 'engine' | 'dm';
}
```
- `cast`/`feature-use` op 增 `effectDraft?: TurnCommitEffectDraft`。
- 玩家弹窗 `onCastResolved(info)` 已有 `effectType/amount/damageType/affinityDetail`，落进 `effectDraft`（当前被丢进 `roundText`）；`feature-use` 复用现有 `healAmount/rolledDice/aoeDamage/aoeSaveRolls/direction` 字段，逐步收敛进 `effectDraft`（v1 可先并存，不改旧字段语义）。

## 6. 落地漏斗改造

### 6.1 `applyTurnCommit`（`src/lib/turnCommitApply.ts`）
- `cast` 分支：解析路由。`auto`/`hybrid` → 依 `op.effectDraft` 走 `applyDamage/applyHealing/状态挂载`（复用现有 `resolveManualDamage`/`applyHealing`/`globalStatusManager`）；`dm` 且 `finalizedBy!=='dm'` → 拒绝并回执「该操作需 DM 结算误发」，正常路径下 DM 已在审核层补全，不会触发。
- `feature-use` 分支：`executeFeatureChannel` 已处理注册通道；对 `manual`（→`dm`）若 `op.effectDraft` 已 `finalizedBy='dm'` 则按其落账，否则维持现状（不结算）。
- 记录写入：`rounds`/`roundsDm`/`pushCombatEvent` 附「落地来源（engine/dm）」，供追溯与回溯（回放读记录不重算）。

### 6.2 审核层（`PlayerActionReviewCard.tsx`）
- 按 `op.effectLanding` 渲染：
  - `auto` / `attack`：现状（可改 `damage.amount`、注入 next-hit）。
  - `hybrid`：展示引擎草稿数值，DM 可直接采纳或改写。
  - `dm`：显示「待落地」编辑器——有 flow 的提供「在 DM 端结算」入口（复用带 `recordId` 的 `CombatSpellModal`，用 DM 即时路径落账并把结果写回 `effectDraft`）；纯 manual 提供数值/状态/豁免填写。
- 确认后 `effectDraft.finalizedBy='dm'`，随 `onApply(ops, injection)` 提交。

### 6.3 auto-accept 路由感知（`src/hooks/combat/usePlayerActionInbox.ts` + `CombatSession.applyPlayerCommit`）
- 「直接放行」对包含 `dm`/未 `finalizedBy` 的操作**不自动入账**，强制转人工审核；`auto`/`attack` 可继续自动放行。判定在 `applyPlayerCommit` 前置过滤，避免绕过 DM 落地。

## 7. 边界与约束

- **单 actor 漏斗**：本机制处理「发起者自己的 op + 其作用到别人」没问题；反应（另一个 actor 发起）仍走独立通路。
- **确定性与回溯**：`dm`/`hybrid` 最终数值必须写入记录并标记来源；回放读记录，不重跑流程。
- **过度实时化风险**：v1 不引入回合内流式；不在审核窗口里对纯自我 buff/被动做强制往返。是否升级为实时 step，另立 spec。
- **注册漂移**：本地 REGISTRY/SPEC_DB 与云端绑定必须经统一解析器合成，避免「两套事实」。
- **双跑 UI 风险**：玩家 dry-run 与 DM 落地可能对同一次施法各跑一遍弹窗；v1 允许（DM 端带 `recordId` 才是权威落账），后续可让玩家侧降级为「仅声明 + 预估」，减少重复操作。

## 8. 试点注册清单（v1 验证面）
- `引导神力-毁灭`、`暗影技艺`（黑暗术/黑暗视觉/行动无踪/沉默术）注册为 `dm`。
- 1~2 个无 flow 的伤害法术注册为 `dm`（验证故障兜底与手填落地）。
- 1 个有 flow 的伤害法术显式注册为 `hybrid`（验证「引擎草稿 + DM 确认」）。

## 9. 风险与缓解
| 风险 | 缓解 |
|------|------|
| auto-accept 绕过 DM 落地 | 路由感知前置过滤（6.3） |
| 回溯数字不一致 | 记录 finalized effect + 来源，回放读记录 |
| 注册双源漂移 | 统一解析器优先级，禁绕过 |
| 施法草稿信息不足 | 复用 `onCastResolved` 已有字段，缺失显式标注并按引擎兜底 |
| DM 成为瓶颈 | 仅 `dm`/`hybrid` 强制人工，`auto` 保持自动；按需注册 |

## 10. 验证方式
- 数据级探针（`scripts/probes/probe-effect-landing.cjs`）：
  - `auto` cast 带草稿 → `applyTurnCommit` 落 HP/状态/事件正确。
  - `dm` 未 finalize → 拒绝/不落；finalize 后 → 按草稿落账。
  - `hybrid` 草稿被 DM 改写 → 以改写值落账。
  - 回合记录含「落地来源」。
- 类型/构建门禁：`npx tsc -p tsconfig.app.json --noEmit` + `sh scripts/qbuild.sh /tmp/qbuild.log`。
- UI 人工验收：审核卡对 `auto`/`hybrid`/`dm` 三种 op 的呈现与落地入口。
