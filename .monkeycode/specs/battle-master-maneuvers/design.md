# 战斗大师卓越战技自动化设计

Feature Name: battle-master-maneuvers
Updated: 2026-12-03

## 1. Description

把战斗大师 16 条卓越战技整理为分层技能体系：统一的卓越骰与 DC 派生、按触发时机路由的通道注册、来源感知的状态语义、可落地的缴械与起身交互。P0 先修正三条规则偏差并为后续阶段建立单一事实源；P1 以后按「简单通道 → 反应链 → 攻击形态」逐步接入。

## 2. Architecture

```mermaid
graph TD
  A["角色卡 features"] --> B["featureCapabilities 注册表"]
  B --> C["battleMaster 共享规则模块"]
  B --> D["attack_rider 命中后"]
  B --> E["attack_roll 攻击掷骰"]
  B --> F["checkModifier 检定加值"]
  B --> G["heal 临时生命"]
  B --> H["reaction 反应"]
  B --> I["resource_conv 动作转换"]
  B --> J["manual 兜底"]
  D --> K["CombatDamageModal"]
  E --> L["CombatAttackModal"]
  F --> M["PendingCheckModifier"]
  G --> N["combatStore.addTempHp"]
  H --> O["reactionRules / ReactionPromptModal"]
  H --> P["DamageAbsorbModal"]
  I --> Q["resourceConvEngine"]
  K --> R["CombatRecord / statusManager / battlegroundStore"]
  L --> R
  O --> R
  P --> R
  Q --> R
```

## 3. 当前实现与目标差异

| 维度 | 当前 | 目标 |
|------|------|------|
| 注册数量 | 5 条 attack_rider | 16 条按通道注册，未实现项显式 manual |
| 骰面 | 硬编码 1d8 | 由角色等级派生 d8/d10/d12 |
| 豁免属性 | 摔绊/缴械为敏捷 | 摔绊/缴械/推撞为力量 |
| 推撞距离 | 10 尺 | 15 尺 |
| 提示 | 静态 +1d8 | 按角色骰面动态生成 |
| 恐惧/挑衅 | 无差别自身攻击劣势 | 来源感知 + 5 尺条件 |
| 缴械 | 仅标记状态 | 卸下手持武器 + 地面物品 token |
| 起身 | 引擎有、UI 无 | 战斗页/沙盘提供入口 |

## 4. 数据模型

### 4.1 共享规则模块

新增 `src/data/battleMaster.ts`，集中卓越骰、DC 与战技元数据，避免 16 条注册各自复制：

```ts
export type SuperiorityDieSides = 8 | 10 | 12;

export function superiorityDieSides(character: Pick<Character, 'experience'>): SuperiorityDieSides;
export function superiorityDie(character: Pick<Character, 'experience'>): {
  sides: SuperiorityDieSides;
  dice: string;   // '1d8' | '1d10' | '1d12'
  label: string;  // 'd8' | 'd10' | 'd12'
};
export function battleMasterDc(attacker: Character): number;

export interface ManeuverRule {
  saveAbility?: AbilityKey;
  failStatus?: 'prone' | 'frightened' | 'goaded' | 'disarmed';
  pushFeet?: number;
}

export const MANEUVER_RULES: Record<string, ManeuverRule>;
```

`featureCapabilities.ts` 的 5 条 `attack_rider` 从 `MANEUVER_RULES` 读取豁免属性、失败状态与推撞距离；伤害改用 `superiorityDie` 派生。

### 4.2 attack_rider 类型调整

为支持「纯位移」战技（推撞），把失败字段改为可选：

```ts
save?: {
  ability: AbilityKey;
  dc: (attacker: Character) => number;
  failStatus?: 'stunned' | 'prone' | 'frightened' | 'goaded' | 'disarmed';
  durationRounds?: number;
  todo?: string;
};
```

`hint` 支持函数形态，按攻击者动态展示骰面：

```ts
hint: string | ((attacker: Character) => string);
```

`attackRiders.ts` 增加 `resolveAttackRiderHint(spec, char)`，DM 端构建、玩家端投影、`handleFeatureUse` 提示共用。

### 4.3 状态来源元数据

战技附加状态时写入：

```ts
metadata: {
  sourceId: attacker.id;
  sourceName: attacker.name;
}
```

`statusRuntime.getConditionSourceId` 已能读取 `metadata.sourceId`。P1 在优劣势检测中按状态类型过滤：

- 恐惧：仅当 `ctx.target.id === sourceId` 时保留攻击劣势。
- 挑衅：仅当 `ctx.target.id !== sourceId` 且 `sourceId` 与目标切比雪夫距离 ≤ 1 时保留攻击劣势；来源缺失时退化为手动把握。

### 4.4 缴械落地

复用沙盘地面物品模型：

```ts
interface ItemToken {
  id: string;
  col: number;
  row: number;
  name: string;
  equipmentData: Record<string, unknown>;
  droppedBy?: string;
}
```

P1 流程：

1. 从 `combatant.heldLeft/heldRight` 选择一个非空武器槽。
2. 从战斗背包读取装备快照，清空该手持槽（`setCombatantHandSlot`）。
3. 在目标格或最近可用格 `placeItemToken`，`equipmentData` 保留 `childId` 供拾取回流。
4. 不修改角色卡 `readiedLeft/Right` 与源背包数量；战斗结算后由 DM 决定物品归属。

## 5. 战技路由表

| 战技 | 时机 | 通道/阶段 | 失败/效果 | 自动化级别 |
|------|------|----------|-----------|-----------|
| 摔绊攻击 | 命中后 | attack_rider / P0 | 力量豁免失败倒地 | 半自动 |
| 恐吓攻击 | 命中后 | attack_rider / P0+P1 | 感知豁免失败恐惧（来源感知） | 半自动 |
| 挑衅攻击 | 命中后 | attack_rider / P0+P1 | 感知豁免失败挑衅（来源+5尺） | 半自动 |
| 推撞攻击 | 命中后 | attack_rider / P0 | 力量豁免失败推离 15 尺 | 半自动 |
| 缴械攻击 | 命中后 | attack_rider / P0+P1 | 力量豁免失败卸下武器并落地 | 半自动 |
| 扰乱打击 | 命中后 | attack_rider + pending / P3 | 下次非自身对目标攻击优势 | 半自动 |
| 横扫攻击 | 命中后 | attack_rider + 副目标 / P4 | 副目标受卓越骰同类型伤害 | 半自动 |
| 精准攻击 | 攻击掷骰 | attack_roll / P2 | 攻击检定 + 卓越骰 | 半自动 |
| 诡诈攻击 | 附赠动作 | advantage + rider / P4 | 对指定目标下次攻击优势，命中加骰 | 半自动 |
| 突刺攻击 | 攻击掷骰 | attack_roll / P4 | 本次触及 +5 尺，命中加骰 | 半自动 |
| 灵巧步法 | 移动 | 状态/手动 / P4 | 移动期间 AC + 卓越骰 | 手动或半自动 |
| 格挡 | 受击反应 | reaction damage_taken / P2 | 减伤 卓越骰 + 敏捷调整值 | 半自动 |
| 反击 | 未命中反应 | reaction / P3 | 反应近战攻击，命中加骰 | 半自动 |
| 指挥官奇袭 | 攻击动作 | reaction 授予 / P3 | 盟友反应武器攻击，命中加骰 | 半自动 |
| 灵动攻击 | 命中后 | reaction 授予 / P3 | 盟友反应移动半速，免借机 | 半自动 |
| 重整旗鼓 | 附赠动作 | heal temp / P2 | 盟友获得 卓越骰 + 魅调 临时生命 | 半自动 |

## 6. 通道接入设计

### 6.1 P0 规则正确性

- 新增 `src/data/battleMaster.ts`。
- 修正 `MANEUVER_RULES`：摔绊 STR、缴械 STR、推撞 STR 且 15 尺。
- 5 条 `attack_rider` 的 `damage` 改为 `superiorityDamage(attacker)`。
- 5 条 `hint` 改为函数，展示当前骰面与正确豁免属性。
- `save.failStatus` 可选，推撞不再挂倒地占位；`getAttackRiders` 的 `failLabel` 对纯位移显示「推离 15 尺」。
- 更新 `scripts/probes/probe-p62.cjs`：推撞 3 格；新增 L10/L18 骰面与豁免属性断言。

### 6.2 P1 状态与物品

- `attackRiders.applyStatusWithTodo` 写入 `metadata.sourceId/sourceName`。
- `featureChannelRunner` 的 status 通道同样支持来源元数据。
- `advantageRules` 增加战技状态检测器或扩展 `collectSideConditions`，按恐惧/挑衅语义过滤。
- 新增 `disarmTarget(record, attacker, target)` 执行缴械落地，由 `applyAttackRiders` 在 `failStatus === 'disarmed'` 时调用。
- 战斗页/沙盘新增起身按钮，调用 `combatStore.standUpFromProne`，并在资源模式下展示成本。

### 6.3 P2 简单主动通道

- 精准攻击：`CombatAttackModal` 增加「消耗卓越骰」按钮与骰值输入，攻击结果确认时扣池并把骰值加入攻击总值；需支持「掷骰后使用」。
- 重整旗鼓：新增 `heal` 目标选择（复用 checkModifier 的目标拾取器），`type: 'temp'`，`levelFactor` 不适用，改为 `dice + charisma mod` 的派生函数或新增 `abilityMod` 字段。
- 格挡：注册 `reaction` 的 `damage_taken` 检测器，使用 `DamageAbsorbModal` 输入卓越骰值，减伤 `卓越骰 + DEX`。

### 6.4 P3 反应与盟友链

- 反击：`reactionRules` 注册 `melee_miss` 检测器，命中后进入反应攻击弹窗。
- 指挥官奇袭：攻击动作内「放弃一次攻击」开关 + 附赠动作；被指定盟友进入反应武器攻击流程。
- 灵动攻击：命中后指定盟友，写入一次「半速移动」授权；移动时不触发被攻击目标借机。
- 扰乱打击：对目标写入 `PendingAdvantageSource`（`appliesTo` 由目标侧 incoming 或攻击者侧 targetId 表达），限定「除施加者外」与「下一次」。

### 6.5 P4 攻击形态与移动

- 诡诈攻击：附赠动作写入自身 pending 优势（`targetId` 限定），并在命中时提供卓越骰 rider。
- 突刺攻击：攻击弹窗允许本次触及 +5 尺，命中后提供卓越骰 rider。
- 横扫攻击：伤害弹窗命中后选择副目标，按原攻击总值判定，独立结算卓越骰伤害。
- 灵巧步法：移动开始时写入 AC 加值，移动结束时解除；当前状态效果无 AC 类型，优先评估新增 `ac_modifier` 效果或保持 manual。

### 6.6 P5 玩家端攻击形态接线

- 突刺：`MyTurnPanel` 按角色特性 + `resolveFeatureCapability.attackRider.reachBonus` 派生 `reachBonus`，与 DM 端 `buildReachBonus` 同口径传 `CombatAttackModal`。
- 横扫：`MyTurnPanel` 用 `board.tokens` 位置算主目标 1 格内存活者作 `sweepCandidates` 传 `CombatDamageModal`；`attack.riders` 在 `types/realtime` 增 `secondaryTargetId/secondaryDamage/secondaryDamageType`，`recordAttackOp` 序列化补齐；`turnCommitApply` attack 分支逐条 `applyDamage` 结算副目标（独立于主目标）。
- 诡诈：`PlayerSpectate` 对 `selfAdvantageOnUse` 弹通用 `FeatureEnemyTargetModal`（按 `rangeFeet` 过滤存活敌人），`feature-use` op 带 `targetId`，入账写自身 pending 优势。
- 灵巧：`PlayerSpectate` 对 `status.acFromDie` 弹 `DiceInputModal` 收线下卓越骰值，op 带 `rolledDice`；`turnCommitApply` 缺骰守卫保留为兜底。
- 反应类（格挡/反击/指挥官奇袭）：`buildCombatDelta` 不下发 `reactionPrompts`，玩家端无数据源/提交入口，拆 P6（见 tasklist）。

## 7. 持久化与放映

- 资源：继续走 `combatStore.consumeFeatureUse` / `featureUses`，结算并入与休息重置沿用现有漏斗。
- 状态：`statusManager` 战斗域实例写入 `CombatRecord.statusInstances`，放映快照负责回溯。
- 物品：`battlegroundStore.itemTokens` 属于沙盘数据，随战斗记录保存。
- 回合记录：所有战技发动写入 `recordOperation` 与 `pushCombatEvent`，放映可读。
- 角色卡源数据：不得因战技消耗、缴械、临时生命而改写；结算时统一并入。

## 8. 错误处理

| 场景 | 处理 |
|------|------|
| 卓越骰不足 | 选项禁用或提示「资源不足」，不扣动作 |
| 目标免疫状态 | 不挂状态、不建待办，资源照常扣 |
| 无武器可缴械 | 提示「无武器可缴械」，不生成地面物品 |
| 推撞无沙盘棋子 | 记录「请手动处理位置」，不报错 |
| 起身移动力不足 | 拒绝并提示所需/剩余移动力 |
| 精准攻击重复使用 | 同一次攻击检定只允许一次 |
| 反应已消耗 | 反应入口禁用，提示本回合已用反应 |
| 盟友不可见/不可听 | 目标选择器过滤或提示不合法 |

## 9. 测试策略

- 构建门禁：`npx tsc -p tsconfig.app.json --noEmit && npm run build`。
- 数据级探针：扩展 `scripts/probes/probe-p62.cjs`：
  - 5 条 rider 选项、DC、失败状态、池扣。
  - 摔绊/缴械 `abilityLabel === '力量'`。
  - 推撞失败目标移动 3 格（15 尺）。
  - L5/L10/L18 下摔绊伤害分别为 `1d8/1d10/1d12`。
  - 提示文案包含当前骰面。
- P1 新增探针：恐惧仅对来源劣势、挑衅对非来源且 5 尺内劣势、缴械生成 itemToken、起身扣半速。
- P2-P4 每条通道新增数据级断言；UI 链（弹窗形态、按钮位置、动画）保留人工验收。
- 全量回归：`sh scripts/probes/run.sh` 末行 `ALL PROBES OK`（需要本地 dev server）。

## 10. 关键决策

1. 单一事实源：骰面/DC/豁免属性集中在 `battleMaster.ts`，注册表只声明通道与文案。
2. 显式 manual：未实现战技继续扣池并提示，不因规划而改变现有兜底语义。
3. 状态来源优先：恐惧/挑衅的机械效果由来源元数据驱动，避免无差别劣势。
4. 缴械不碰角色卡：战斗层手持 + 地面 token，符合变更漏斗原则。
5. 骰值手填：保持桌面工具定位，引擎不暗骰。

## 11. References

- `src/data/featureCapabilities.ts`
- `src/data/attackRiders.ts`
- `src/data/featurePool.ts`
- `src/data/statusLibrary.ts`
- `src/data/statusRuntime.ts`
- `src/data/advantageRules.ts`
- `src/data/reactionRules.ts`
- `src/data/featureChannelRunner.ts`
- `src/data/engines/healEngine.ts`
- `src/data/engines/resourceConvEngine.ts`
- `src/data/combatStore.ts`
- `src/data/battlegroundStore.ts`
- `src/components/CombatDamageModal.tsx`
- `src/components/CombatAttackModal.tsx`
- `src/pages/CombatSession.tsx`
- `scripts/probes/probe-p62.cjs`
- `src/data/options.json`
