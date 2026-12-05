# 战斗面板主动技能卡片 UI 设计

Feature Name: combat-skill-card-ui
Updated: 2026-12-05

## Description

将 `CombatantInfoPanel`「操作」页的主动技能单行按钮升级为可展开卡片。折叠态保留高密度信息，点击卡片就地展开完整描述、资源池明细与规格，展开态内提供「使用」按钮复用既有 `onFeatureClick` 结算链路。

核心约束：纯展示层与交互层改造；不改变资源扣减、通道路由、动作经济与记录落账语义；DM 端、玩家端、`Battleground` 双击面板共用同一实现。

## 架构

```mermaid
graph TD
    A["CombatantInfoPanel actions tab"] --> B["CombatantSkillCard (presentational)"]
    A --> C["poolView (combatStore.getFeaturePoolView)"]
    A --> D["onFeatureClick (host callback)"]
    B -->|toggle| A
    B -->|use| D
    D --> E["CombatSession.handleFeatureUse"]
    E --> F["featureCapabilities channel runner"]
    A --> G["recordId / sealed / actionsLocked / combatant status"]
    G --> B
```

数据流保持单向：

1. `CombatantInfoPanel` 计算每个技能的展示数据（激活规格、池量、容器形态、禁用原因）。
2. `CombatantSkillCard` 只负责渲染与回调上报，不读取 store、不调用 API。
3. 展开/收起状态由 `CombatantInfoPanel` 持有；使用动作仍由宿主 `onFeatureClick` 处理。

## Components and Interfaces

### 新增组件 `CombatantSkillCard`

文件：`src/components/combat/CombatantSkillCard.tsx`

职责：渲染单张技能卡；受控组件，展开态与数据全部由 props 传入。

```ts
interface CombatantSkillCardProps {
  feature: Feature;
  /** 激活规格标签：动作 / 附赠动作 / 反应 / 自由 */
  activationLabel: string | null;
  /** 能力路由器展示说明（手动/通道提示） */
  capabilityHint?: string;
  /** 容器特性的已选形态标签 */
  containerFormLabel?: string;
  /** 容器特性未预选形态时的提示 */
  containerUnchosenHint?: string;
  /** 资源池；null = 池量不可得（玩家投影/无战斗记录） */
  pool: {
    available: number;
    max: number;
    cost: number;
    restKind?: 'short' | 'long';
  } | null;
  /** 是否存在池语义（用于区分「无需池」与「池量未同步」） */
  hasPoolSemantics: boolean;
  expanded: boolean;
  /** 非空 = 「使用」按钮禁用并展示该原因 */
  disabledReason: string | null;
  onToggle: () => void;
  onUse: () => void;
}
```

展示分区：

| 区域 | 折叠态 | 展开态 |
|------|--------|--------|
| 头部 | 名称 + 规格徽标 + 池量摘要 + 展开指示 | 同左 |
| 描述 | 不显示 | 完整 `feature.description`（`whitespace-pre-wrap`），空则「暂无描述」 |
| 规格行 | 仅徽标 | 规格 + 单次消耗 + 恢复周期 |
| 资源池 | 池量摘要（`x/y`） | 进度条 + `x/y` + 消耗 `-cost` + 短休/长休 |
| 容器形态 | 已选形态标签 | 已选形态标签；未预选显示提示 |
| 操作 | 无 | 唯一「使用」按钮（禁用时显示原因） |

### 状态归属 `CombatantInfoPanel`

新增受控状态：

```ts
const [expandedSkillId, setExpandedSkillId] = useState<string | null>(null);
```

- 同一时刻最多一个值非 null（手风琴）。
- 切换逻辑：点击同一张卡 → 置 null；点击另一张卡 → 覆盖为新 id。
- 技能卡以 `feature.id ?? feature.name` 作为稳定 key；缺 id 时用名称兜底（与 `activeFeatures` 数据源一致）。
- 面板关闭或切换参战者时无需额外清理：`CombatantInfoPanel` 随宿主弹窗卸载重建。

### 数据派生（父组件内完成）

对每个 `activeFeatures` 条目派生：

```ts
const capability = resolveFeatureCapability(f.name);
const poolKey = resolvePoolKey(f);
const poolEntry = poolKey && poolView ? poolView.find(p => p.featureKey === poolKey) : undefined;
const cost = Math.max(1, Math.floor(f.cost ?? 1));

const activationLabel =
  f.activation === 'bonus' ? '附赠动作'
  : f.activation === 'reaction' ? '反应'
  : f.activation === 'action' ? '动作'
  : f.activation === 'free' ? '自由'
  : null;

const restKind =
  f.poolFormula?.restKind ??
  (poolKey ? findPoolOwner(character, poolKey)?.poolFormula?.restKind : undefined);

const pool = poolEntry
  ? { available: poolEntry.available, max: poolEntry.max, cost, restKind }
  : null;

const hasPoolSemantics = !!poolKey;
const exhausted = poolEntry != null && poolEntry.available < cost;
```

禁用原因优先级（与现状保持一致）：

```ts
const disabledReason =
  sealed && !playerMode ? '战斗记录已封存'
  : actionsLocked ? '动作经济已锁定'
  : combatant.isDead ? '已死亡'
  : combatant.isUnconscious ? '已昏迷'
  : combatant.isIncapacitated ? '已失能'
  : exhausted ? '资源不足'
  : null;
```

> 现状判断为 `actionsLocked || (sealed && !playerMode) || 死亡/昏迷/失能 || exhausted`。本设计把同一组条件收敛为单一 `disabledReason` 字符串，供卡片展示，判定结果与现状等价。

## 交互规格

### 折叠态

- 整卡为 `<button type="button">`，`aria-expanded={expanded}`，`aria-controls="skill-body-<key>"`。
- 布局：`grid grid-cols-2 gap-1.5`；展开时卡片 `col-span-2`（参照攻击卡片选中态 `CombatantInfoPanel.tsx#L742`）。
- 头部左侧名称 `truncate`；右侧依次为容器形态标签、池量摘要、规格徽标、`ChevronDown/ChevronUp`。
- 池量摘要仅在 `pool != null` 时显示 `available/max`；`hasPoolSemantics && pool == null` 时显示「池量未同步」小字。

### 展开态

- 采用嵌套结构，避免按钮内嵌按钮：外层卡片容器为 `<div>`，头部触发区为 `<button>`，主体与「使用」按钮为兄弟节点。
- 描述：`text-xs whitespace-pre-wrap leading-relaxed`，完整展示；空描述显示「暂无描述」。
- 规格行使用小徽标：
  - 动作：`bg-primary/10 text-primary`
  - 附赠动作：`bg-violet-500/15 text-violet-500`
  - 反应：`bg-sky-500/15 text-sky-500`
  - 自由：`bg-gray-500/15 text-gray-500`
- 资源池：进度条宽度 `available / max`；不足时使用 `text-danger`；附 `-{cost}` 与「短休恢复/长休恢复」文案。
- 「使用」按钮独立于头部触发区，`onClick` 内调用 `event.stopPropagation()` 后执行 `onUse()`；不自动收起卡片。
- 展开不消耗动作、不扣池、不写记录、不关闭面板。

### 禁用态

- 卡片头部仍可点击展开，保证可查看详情。
- 「使用」按钮 `disabled={!!disabledReason}`，按钮下方以 `text-[10px]` 展示 `disabledReason`。
- 资源不足时同时让池量摘要变红，与禁用原因一致。

## Data Models

无新增持久化字段。复用：

- `Feature`：`name`、`description`、`activation`、`resource`、`poolFormula`、`pool`、`cost`、`chosenForm`。
- `combatStore.getFeaturePoolView(recordId, combatantId)` 返回的 `featureKey/available/max/usedCard/usedCombat`。
- `FeatureCapability`：`hint`、`container.forms`、`container.unchosenHint`。

## Correctness Properties

1. 展开与收起不产生任何副作用（无 `onFeatureClick` 调用、无 store 写入）。
2. 「使用」按钮的回调参数与现状完全一致：`onFeatureClick(feature, { poolKey, available, max, cost })`。
3. `disabledReason` 为 null 当且仅当现状条件下按钮可点击。
4. 任意时刻 `expandedSkillId` 指向至多一个存在的技能。
5. 池量不可得与池量为 0 在 UI 上可区分。
6. 同一份组件在 DM 端、玩家端、`Battleground` 面板渲染结果一致，差异仅来自 props。

## Error Handling

| 场景 | 处理 |
|------|------|
| `description` 缺失 | 显示「暂无描述」 |
| `poolEntry` 缺失（玩家投影/无 recordId） | 显示「池量未同步」，不禁用使用按钮以外的展示 |
| 容器特性未预选形态 | 展开态显示预选提示；点击使用仍由 `handleFeatureUse` 现有拦截兜底 |
| `feature.id` 缺失 | 使用 `feature.name` 作为 key |
| 无 `onFeatureClick` | 保持现状：`alert('「名称」暂未接入自动化流程，请按特性描述手动处理')` |

## Test Strategy

按仓库探针分层约定（AGENTS.md §8.2）：本需求以 UI 形态为主，数据级断言优先，交互链以人工验收为主。

1. 类型检查：`npx tsc -p tsconfig.app.json --noEmit`
2. 构建门禁：`sh scripts/qbuild.sh`
3. 手工验收：
   - DM 端 `CombatSession` 侧栏：折叠/展开/切换卡片、「使用」触发既有弹窗。
   - `Battleground` 双击棋子：同上。
   - 玩家端投影：池量显示「池量未同步」，卡片可展开。
   - 封存/锁定/死亡/资源不足：使用按钮禁用且展示原因。
4. 可选探针断言（数据级，不覆盖动画与窗口时序）：
   - 存在 `[data-skill-card]` 且数量等于 `activeFeatures.length`。
   - 点击后 `[data-skill-expanded="true"]` 唯一。
   - 展开前后 `featureUses` 无变化、记录行数无变化。
5. 回归：确认 `probe-active-skills` 既有断言不受影响（不新增 UI 强断言）。

## 实施步骤

1. 新建 `src/components/combat/CombatantSkillCard.tsx`，仅接收 props。
2. 在 `CombatantInfoPanel.tsx` 增加 `expandedSkillId` 状态与派生数据。
3. 替换 `CombatantInfoPanel.tsx` 的主动技能按钮网格为卡片列表（保持 `onFeatureClick` 调用不变）。
4. 补充数据锚点与 `aria-*`。
5. 跑类型检查与构建，做双端手工验收。

## 涉及文件

- 新增：`src/components/combat/CombatantSkillCard.tsx`
- 修改：`src/components/CombatantInfoPanel.tsx`
  - `activeFeatures` 派生区 `#L107-L111`
  - `poolView` 派生区 `#L117-L121`
  - 「操作」页主动技能区 `#L1531-L1600`
- 参考：`src/data/featureRole.ts`、`src/data/featurePool.ts`、`src/data/featureCapabilities.ts`、`src/data/combatStore.ts#L1489`

## References

[^1]: `src/components/CombatantInfoPanel.tsx#L1531` - 当前主动技能按钮实现
[^2]: `src/components/CombatantInfoPanel.tsx#L732` - 可展开攻击卡片参照
[^3]: `src/data/combatStore.ts#L1489` - 特性资源池视图
[^4]: `.monkeycode/specs/skill-fullcycle-engine/ui-design.md` - 特殊资源双线索模型与 UI 契约
[^5]: `.monkeycode/specs/active-skills-engine/progress.md` - 主动技能引擎既有决策
