# 标准状态（Condition）模型分离设计

Feature Name: standard-condition-model
Updated: 2026-12-01

## 描述

把 5e 标准条件从通用状态库中分离为独立分类，并建立单一事实源的条件规则层。改造保持现有 `StatusInstance` 持久化格式、状态机、流程 DSL 与战斗结算接口兼容，通过新增 `kind` 字段、条件闭包与规则表逐步替换重复的 `effects` / `combatantPatch` 补丁。

目标结果：

- 状态库可以按“标准条件 / 通用状态”分组查询与展示。
- 标准条件的包含关系、动作门控、自动失败豁免、攻击修正、速度限制与免疫由统一规则驱动。
- 力竭作为 1 至 6 级标准条件独立建模。
- 现有自定义状态、历史持久化实例与流程法术继续工作。

## 架构

```mermaid
flowchart TD
  A["statusLibrary.register(def)"] --> B{"def.kind"}
  B -->|"condition"| C["conditionDefinitions"]
  B -->|"effect"| D["effectDefinitions"]
  C --> E["conditionRules: implies / flags / combat rules"]
  E --> F["expandConditionClosure(target)"]
  F --> G["statusRuntime / advantageRules / somaticCheck / combatAffinities"]
  D --> G
  G --> H["combat action gates / attack / HP / UI"]
  F --> I["statusManager.getEffects"]
  I --> H
```

分层职责：

- **类型层**：`StatusDefinition` 增加 `kind` 与可选 `condition` 规则描述；运行时实例格式不变。
- **注册层**：`statusLibrary` 保留统一注册与 `get(id)`，新增按 `kind` 过滤；内建标准条件通过 `defineCondition()` 构建。
- **规则层**：新增 `conditionRules.ts`，维护标准条件 ID、包含图、动作门控、自动失败豁免、攻击/速度/伤害规则与力竭等级。
- **读取层**：`statusManager`、`statusRuntime`、`advantageRules`、`somaticCheck`、`combatAffinities` 统一通过条件闭包读取，不直接依赖实例上的单一 `definitionId`。
- **展示层**：`StatusAttachPanel` 与 `CharacterDetail` 按 `kind` 分组；力竭提供等级控件。

## 组件与接口

### 1. 类型定义

`src/types/status.ts`：

```ts
export type StatusKind = 'condition' | 'effect';

export interface ConditionRuleSpec {
  implies?: string[];
  blocks?: {
    action?: boolean;
    bonusAction?: boolean;
    reaction?: boolean;
    speech?: boolean;
    concentration?: boolean;
    somatic?: boolean;
  };
  autoFailSaves?: AbilityKey[];
  attack?: {
    incomingAdvantage?: boolean;
    ownDisadvantage?: boolean;
    autoCritWithin5ft?: boolean;
  };
  speed?: 'zero' | 'half';
  damage?: {
    vulnerabilityAll?: boolean;
  };
  exhaustion?: {
    maxLevel: number;
    lethalAt: number;
  };
}

export interface StatusDefinition {
  id: string;
  kind: StatusKind;
  name: string;
  description: string;
  shortDescription?: string;
  condition?: ConditionRuleSpec;
  // 现有字段保持不变
}
```

兼容策略：`kind` 在类型上必填，读取旧自定义定义时由 `statusLibrary` 归一为 `effect`；`condition` 仅对标准条件存在，通用状态保持现有 `effects` 配置。

### 2. 条件规则模块

新增 `src/data/conditionRules.ts`：

```ts
export const STANDARD_CONDITION_IDS = [
  'blinded', 'charmed', 'deafened', 'frightened', 'grappled',
  'incapacitated', 'invisible', 'paralyzed', 'petrified', 'poisoned',
  'prone', 'restrained', 'stunned', 'unconscious', 'exhaustion',
] as const;

export const CONDITION_IMPLIES: Record<string, string[]> = {
  paralyzed: ['incapacitated'],
  petrified: ['incapacitated'],
  stunned: ['incapacitated'],
  unconscious: ['incapacitated', 'prone'],
};

export function expandConditionClosure(ids: Iterable<string>): Set<string>;
export function deriveConditionFlags(closure: Set<string>): CombatantStatusFlags;
export function getConditionRule(id: string): ConditionRuleSpec | undefined;
```

`expandConditionClosure()` 使用队列展开并检测环；环在注册期或探针启动时直接抛错。

### 3. 状态库分类

`src/data/statusLibrary.ts`：

```ts
interface StatusLibrary {
  register(definition: StatusDefinition): void;
  get(id: string): StatusDefinition | undefined;
  list(kind?: StatusKind): StatusDefinition[];
  listConditions(): StatusDefinition[];
  listEffects(): StatusDefinition[];
  findByEffect(effectType: EffectType): StatusDefinition[];
}
```

内建条件通过 `defineCondition()` 生成：规则表提供包含关系、门控、攻击与豁免语义，生成器补齐 `effects`、`combatantPatch` 与 UI 元数据。条件专属效果（如 `frightened` 对恐惧源劣势、`prone` 的起身成本）保留在条件定义中。

### 4. 闭包读取

`src/data/statusManager.ts` 新增：

```ts
getActiveConditionClosure(targetId: string, scope?: StatusScope, ctx?: StatusRoundCtx): Set<string>;
```

`getEffects()` 改为：

1. 读取目标活跃实例。
2. 对每个实例的 `definitionId` 展开闭包。
3. 将闭包内每个条件定义的 `effects` 与实例级 `metadata.effects` 合并。
4. 按 `effect.id` 去重，避免隐含条件与显式条件重复叠加。

`advantageRules.collectSideConditions()` 与 `combatAffinities` 使用同一闭包读取，保证 `paralyzed` 隐含的 `incapacitated` 效果也参与攻击与伤害修正。

### 5. 规则读取

`src/data/statusRuntime.ts`：

- `deriveCombatantStatusFlags()` 从条件闭包调用 `deriveConditionFlags()`，不再依赖 `INCAPACITATING_DEFINITION_IDS` 与实例 `combatantPatch` 回读。
- 返回字段保持 `isIncapacitated / canSpeak / canGesticulate / concentrationBroken` 不变，调用方零改动。
- `somaticCheck` 的阻断集合由 `condition.blocks.somatic` 与现有通用状态兼容生成。

`src/data/conditionImmunity.ts`：

- `conditionNameOf(statusId)` 仅对 `kind === 'condition'` 返回名称。
- `isImmuneToStatus()` 对通用状态直接返回 false。
- 别名表补充条件变体，如“受擒/擒抱”“恐慌/惊恐/恐惧”“麻痹/瘫痪”。

### 6. 力竭

力竭使用 `scope: 'global'` 的状态实例，`metadata.level` 保存 1 至 6 级：

- 首次施加强制创建 `exhaustion` 实例并写入 `level: 1`。
- 再次施加时提升 1 级，达到 6 级触发死亡标记。
- 长休入口（`CharacterDetail` 长休按钮）调用 `decreaseExhaustion(targetId)` 降低 1 级，降至 0 时结束实例。
- 力竭等级影响由 `conditionRules` 暴露给豁免、攻击与属性检定读取；首期至少完成等级累积、长休降低与 6 级死亡。

建议新增 `src/data/exhaustionRules.ts`，提供纯函数：

```ts
export function getExhaustionLevel(targetId: string): number;
export function increaseExhaustion(targetId: string, scope: StatusScope, combatId?: string): { level: number; lethal: boolean };
export function decreaseExhaustion(targetId: string, scope: StatusScope): number;
```

### 7. 展示层

`src/components/combat/StatusAttachPanel.tsx`：

- “状态库”拆为“标准条件”和“通用状态”两组。
- 条件组按规则顺序展示，力竭显示 `- / 等级 / +`。
- 附加按钮沿用现有免疫拦截入口。

`src/pages/CharacterDetail.tsx`：

- 状态标签按 `kind` 分组，条件使用独立样式。
- 力竭等级可读，长休按钮联动降低等级。

## 数据模型

状态实例格式保持：

```ts
interface StatusInstance {
  instanceId: string;
  definitionId: string;
  targetId: string;
  scope: 'global' | 'combat';
  isActive: boolean;
  metadata?: {
    level?: number;          // 仅 exhaustion
    effects?: Effect[];      // 通用状态实例级效果
    flowStatus?: StatusFlowSpec;
    combatantPatch?: Record<string, any>; // 兼容旧实例
  };
}
```

兼容规则：

- 历史实例只引用 `definitionId`，新增 `kind` 不影响反序列化。
- 旧自定义定义无 `kind` 时按 `effect` 归一。
- 旧实例 `metadata.combatantPatch` 保留读取，条件闭包优先；冲突时以闭包推导值为准。

## 正确性属性

- 每个内建标准条件必须满足 `kind === 'condition'`，每个通用状态必须满足 `kind === 'effect'`。
- `expandConditionClosure()` 对任意输入返回有限集合，包含图无环。
- `paralyzed`、`petrified`、`stunned`、`unconscious` 的闭包必须包含 `incapacitated`，且 `unconscious` 的闭包包含 `prone`。
- 活跃条件集合变化后，下一次读取的动作门控、优势与免疫结果必须反映最新闭包。
- 条件免疫只拦截 `kind === 'condition'` 的定义。
- 力竭等级在 1 至 6 之间单调变化，6 级触发死亡，0 级结束实例。
- 现有 `StatusInstance` 持久化数据在升级后可继续加载与投影。

## 错误处理

- 非法 `kind`：注册时抛出带状态 ID 的错误，开发/构建期直接失败。
- 包含图成环：`conditionRules` 初始化时检测并抛错，探针启动即失败。
- 未知条件 ID：`getConditionRule()` 返回 `undefined`，调用方记录一次可定位警告并跳过规则读取。
- 旧自定义定义缺 `kind`：归一为 `effect`，不写回本地存储。
- 免疫名称无法归一：按未免疫处理，并保留现有别名扩展入口。

## 迁移与分批实施

### P1 分类与兼容

- `types/status.ts` 增加 `kind` 与 `ConditionRuleSpec`。
- `statusLibrary` 注册校验、`list(kind?)`、`listConditions/listEffects`。
- 内建定义补齐 `kind`；旧自定义定义默认 `effect`。
- 新增 `conditionRules.ts` 骨架与标准条件 ID 清单。
- 验证：`probe-flow-seed` 与 `probe-status-persistence` 保持通过。

### P2 条件闭包与门控

- 实现 `expandConditionClosure()` 与 `getActiveConditionClosure()`。
- `statusManager.getEffects`、`statusRuntime`、`somaticCheck` 接入闭包。
- 移除条件定义中重复的 `incapacitated` 效果复制，保留条件专属效果。
- 验证：新增闭包与动作门控数据级断言。

### P3 战斗规则补全

- 自动失败力量/敏捷豁免。
- 受击优势、5 尺内致命一击候选、石化易伤。
- 擒抱/束缚速度归零、倒地移动与起身成本、恐惧源引用。
- `advantageRules` 与 `combatAffinities` 接入闭包。
- 验证：攻击/豁免/速度数据级探针。

### P4 力竭与免疫

- 新增 `exhaustionRules.ts` 与全局实例等级模型。
- 长休按钮接入等级降低，6 级触发死亡。
- `conditionImmunity` 只匹配标准条件，补充别名。
- 验证：力竭 1 至 6 级、长休降低、免疫隔离。

### P5 展示与文档

- `StatusAttachPanel` 分组与力竭控件。
- `CharacterDetail` 条件标签分组。
- 更新 `.monkeycode/specs/standard-condition-model/progress.md` 与相关 docs。
- 验证：探针全绿、`npm run build` 通过。

## 测试策略

新增 `scripts/probes/probe-condition-model.cjs`，使用 Playwright `page.evaluate` 直调数据模块，避免 UI 链脆弱断言：

- 分类：`listConditions()` 数量为 15，标准 ID 齐全；`listEffects()` 不包含条件 ID。
- 闭包：`paralyzed` 闭包含 `incapacitated`，`unconscious` 闭包含 `incapacitated` 与 `prone`；无环。
- 门控：施加 `paralyzed` 后 `deriveCombatantStatusFlags()` 返回 `isIncapacitated=true`，动作拒绝原因非空。
- 豁免：`paralyzed/petrified/stunned/unconscious` 的力量与敏捷豁免自动失败标记可读。
- 攻击：受击优势与 5 尺内致命一击候选配置可读；`petrified` 全伤害易伤可读。
- 速度：`grappled/restrained` 速度归零，`prone` 移动成本可读。
- 力竭：连续施加 6 次等级从 1 到 6，第 6 级 `lethal=true`；长休降低 1 级。
- 免疫：免疫“擒抱”拦截 `grappled`；免疫“伤害修饰”不拦截 `damage_affinity`。
- 兼容：旧自定义定义无 `kind` 时按 `effect` 注册并列出。

回归探针：

- `probe-condition-immunity.cjs`
- `probe-status-persistence.cjs`
- `probe-status-projection.cjs`
- `probe-flow-seed.cjs`
- `probe-out-of-combat-cast.cjs`

## 风险与决策

- **风险：条件闭包导致效果重复**。对策：按 `effect.id` 去重，迁移期保留旧 `effects` 并逐条删除重复项。
- **风险：旧实例 `combatantPatch` 与新推导冲突**。对策：闭包优先，旧字段只作为兼容兜底。
- **决策：实例不物化隐含条件**。`paralyzed` 只保留一条实例，`incapacitated` 通过闭包派生，避免持续时间与展示重复。
- **决策：力竭使用全局作用域**。力竭跨战斗与长休存在，不能只挂在 combat 实例。
- **决策：`get(id)` 保持全量**。现有调用方无需区分分类；新分类通过 `list(kind)` 与规则读取逐步接入。

## 参考

- `src/types/status.ts:98`：`StatusDefinition` 当前字段。
- `src/data/statusLibrary.ts:38`：内建状态注册入口。
- `src/data/statusLibrary.ts:175`：`unconscious` 定义。
- `src/data/statusLibrary.ts:265`：`paralyzed` 定义。
- `src/data/statusLibrary.ts:788`：`no_heal` 定义。
- `src/data/statusRuntime.ts:11`：失能状态集合推导。
- `src/data/statusManager.ts:243`：`getEffects()` 当前实现。
- `src/data/statusManager.ts:299`：`applyEffect()` 写入 `combatantPatch`。
- `src/data/advantageRules.ts:252`：`collectSideConditions()` 状态读取。
- `src/data/conditionImmunity.ts:24`：条件名归一与免疫判定。
- `src/data/somaticCheck.ts:5`：手势阻断集合。
- `src/components/combat/StatusAttachPanel.tsx:667`：状态库全量列表。
- `src/pages/CharacterDetail.tsx:2904`：状态标签读取。
