# 旅行遭遇与休整期活动 — Technical Design

Feature Name: travel-and-downtime
Updated: 2026-12-15

## Description

在现有「剧情笔记」与「圆桌」两套基础设施之上，新增两个叙事场景：旅行遭遇与休整期活动。设计原则是**最大化复用、最小化新增实体**：

- 场景容器复用 `StoryArc > StoryChapter > StoryScene` 树，持久化仍走 `campaign_artifacts(kind='story')`。
- 玩家交互复用圆桌 `table_messages`（`check_request`/`check_result`、`task`/`task_result`）与玩家圆桌任务流。
- 结果记录复用剧情账本 `Ledger`、道具 `Handout`、时间线 `Timeline`、回顾导出 `StoryReviewPanel`。
- 时间与恢复复用 `restService`（`performRest`、`advanceGameMinutes`）与游戏时钟。
- 通知复用通知中心 `pushNotifications` 与偏好过滤。
- 布局与逐条投递复用通用选择器 `RecipientPicker` / `CharacterRecipientPicker`。

旅行遭遇与休整期活动因此是 `StoryScene` 的**类型变体**，不是新顶层实体。

休整期按标准规则建模：以「日」为单位，一日 24 小时内累计做足 8 小时即计 1 个**工日**；期间可穿插其它行为，但明确的非休整活动占用时间合计不得超过 16 小时。队伍中仅部分角色休整时，这些角色进入**角色级隔离态**，各有独立计时器。

## Architecture

```mermaid
graph TD
  A["DM 剧情工作台 StoryBoard"] --> B["StoryNowBar 当前帷幕"]
  A --> C["SceneEditor 场景编辑器"]
  A --> D["LedgerPanel 账本"]
  A --> E["HandoutPanel 道具"]
  C --> C1["sceneType = travel"]
  C --> C2["sceneType = downtime"]
  B --> R["restService 短休/长休 + 游戏时钟"]
  C1 --> RT["圆桌 RoundTable 任务分页"]
  C2 --> RT
  RT --> M["table_messages 检定/任务"]
  M --> P["PlayerRoundTable 玩家任务流"]
  C2 --> ISO["隔离态 + 独立计时器 ISOLATION"]
  ISO --> DB["日预算引擎 DOWNTIME_BUDGET"]
  C2 --> N["通知中心 pushNotifications"]
  C1 --> L["Ledger sourceKind 复用"]
  C2 --> L
  L --> T["Timeline 回顾 StoryReviewPanel"]
```

职责边界：

- **剧情层负责「计划与叙事」**：场景类型、地点、在场角色、讲述片段、计划目标、计划活动、计划奖励、DM 私记。
- **圆桌层负责「执行与交互」**：把计划目标或活动投送成检定 / 任务消息，收集玩家答复与完成回执。
- **账本层负责「结果与对账」**：把答复、完成、奖励沉成账本条目，供回顾与导出。
- **休整层负责「日预算与隔离计时」**：按日累计非休整耗时判定工日，隔离角色用独立计时器推进。

## Components and Interfaces

### 1. 类型扩展（`src/types/story.ts`）

新增可选字段，缺省保持旧行为（Requirement 1 / 15）：

```ts
export type StorySceneType = 'standard' | 'travel' | 'encounter' | 'downtime';
export type TravelPace = 'fast' | 'normal' | 'slow';

export interface StoryTravelInfo {
  fromLocation?: string;
  toLocation?: string;
  days?: number;
  pace?: TravelPace;
}

export interface StoryDowntimeActivity {
  id: string;
  label: string;
  assigneeCharacterIds: string[];
  /** 工日成本：1 工日 = 1 日 24h 内累计 8h 休整工时 */
  costDays: number;
  checkKind?: string;
  dc?: number;
  rewardNote?: string;
  /** 已投送生成的 task 消息 id 列表；非空视为已派发（幂等判据） */
  taskMessageIds?: string[];
}

/** 非休整耗时条目：角色某休整日用于明确非休整活动的时间 */
export type DowntimeTimeSource = 'rest_short' | 'rest_long' | 'spell_hourly' | 'dm_manual';

export interface DowntimeTimeEntry {
  id: string;
  /** 该角色独立计时器上的第几天（1-based） */
  downtimeDay: number;
  minutes: number;
  source: DowntimeTimeSource;
  note?: string;
}

/** 角色级隔离态：独立计时器 + 该角色的日预算条目 */
export interface CharacterDowntimeState {
  characterId: string;
  isolated: boolean;
  /** 独立计时器：已推进的休整日数 */
  timerDays: number;
  entries: DowntimeTimeEntry[];
}

export interface StoryDowntimeInfo {
  days?: number;
  activities?: StoryDowntimeActivity[];
  /** 角色级隔离态；key = characterId */
  isolations?: Record<string, CharacterDowntimeState>;
}

export interface StoryScene {
  // ...现有字段
  sceneType?: StorySceneType;
  travelInfo?: StoryTravelInfo;
  downtimeInfo?: StoryDowntimeInfo;
}
```

`LedgerSourceKind` 追加 `'downtime'`。

### 2. 日预算纯引擎（`src/data/downtimeBudget.ts`，新增）

无 IO，探针可直接 import。常量与函数：

```ts
export const MINUTES_PER_DAY = 1440;
export const DOWNTIME_WORK_MINUTES = 480;        // 8 小时
export const MAX_NON_DOWNTIME_MINUTES = 960;     // 16 小时

export interface DayBudget {
  day: number;
  nonDowntimeMinutes: number;
  /** 0 或 1：非休整耗时 ≤ 16h 记 1 工日，否则 0 */
  creditedWorkdays: number;
  overBudget: boolean;
}

export function evaluateDayBudget(entries: DowntimeTimeEntry[], day: number): DayBudget;
export function totalCreditedWorkdays(entries: DowntimeTimeEntry[], days: number): number;
export function recordTimeEntry(
  state: CharacterDowntimeState,
  source: DowntimeTimeSource,
  minutes: number,
  note?: string,
): CharacterDowntimeState;
```

规则：`creditedWorkdays = nonDowntimeMinutes <= MAX_NON_DOWNTIME_MINUTES ? 1 : 0`。工日总数由 `entries` 逐日派生，不单独存计数器。

### 3. 隔离态与独立计时器（在 `StoryDowntimeInfo.isolations`）

- 作用域：**角色**（Requirement 10.1）。
- `setIsolation(scene, characterId, isolated)`：加入/移除隔离。
- `advanceTimer(state, days)`：仅推进该角色 `timerDays`，**不**调用 `advanceGameMinutes`（团队游戏时钟不变，Requirement 10.5）。
- 团队侧排除（Requirement 11）：
  - `restService` 默认目标 `characterStore.getAllVisible()` 需过滤掉当前处于隔离态的角色（`getAllVisible` 的调用方 `resolveTargetIds` 扩展可见角色过滤，或传显式 `characterIds` 排除）。
  - 团队遭遇/战斗投送不自动为隔离角色记非休整条目。
  - 通知接收不受隔离影响（Requirement 11.4）。

### 4. 非休整耗时记录钩子

- `restService.performRest`：当目标角色在隔离态且休整日推进时，按 `REST_MINUTES`（短休 60 / 长休 480）向该角色 `entries` 追加 `rest_short`/`rest_long` 条目（Requirement 9.2）。
- 小时级施法：复用 `spell.castingTime` 解析（≥1 小时，如 `1 小时`），结算时向施法者追加 `spell_hourly` 条目（Requirement 9.3）。
- DM 手动：`dm_manual` 条目供 DM 补记（Requirement 9.4）。
- 战斗：不记条目（Requirement 9.5）；DM 可决定隔离角色是否参战（Requirement 11.3）。

### 5. 场景编辑器扩展（`src/components/story/SceneEditor.tsx`）

现有 props 保持不变，新增内部区块：

- 顶部「场景类型」分段选择（写 `sceneType`）。
- `sceneType === 'travel'`：旅行区块（起点/终点/天数/步速）。
- `sceneType === 'downtime'`：休整区块——休整天数 + 活动卡片列表（活动名 / 占用工日 / 可选检定 / 可选 DC / 奖励备注 / 承担角色 chips / 投送按钮），并显示每个角色区的隔离态与独立计时进度、日预算（非休整耗时 / 可记工日）。
- 投送回调 `onDispatchDowntime?: (activityId: string) => void`，API 由页面层负责（组件不直连 API）。

### 6. 投送桥（`src/lib/storyDispatch.ts`）

`dispatchDowntimeActivity(scene, activity)`：

- `taskMessageIds` 非空 → 整条跳过（幂等）。
- 逐承担角色调用 `assignObjectiveTask({ characterId, title, detail, reward, taskCategory: 'downtime' })`。
- 成功记 `{characterId, messageId}`，失败隔离到 `failed[]`，不阻塞其余角色。

### 7. 账本与回顾

- `LEDGER_SOURCE_KINDS`（`functions/api/story/_shared.ts`）追加 `'downtime'`；`SOURCE_KIND_LABEL` 与 `KIND_LABEL` 补标签。
- 活动完成结算写 `sourceKind='downtime'` 条目（Requirement 12），并记录角色在活动上的已结工日。

## Data Models

### StoryDowntimeActivity

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | `string` | 活动 id |
| `label` | `string` | 活动名（制作 / 工作 / 训练 / 休整 / 研究 / 抄录卷轴…） |
| `assigneeCharacterIds` | `string[]` | 承担角色 |
| `costDays` | `number` | 工日成本 |
| `checkKind?` | `string` | 可选检定类型 |
| `dc?` | `number` | 可选 DC |
| `rewardNote?` | `string` | 奖励备注 |
| `taskMessageIds?` | `string[]` | 投送后回填的 `task` 消息 id |

### CharacterDowntimeState（`isolations[characterId]`）

| 字段 | 类型 | 说明 |
|------|------|------|
| `characterId` | `string` | 角色 |
| `isolated` | `boolean` | 是否隔离 |
| `timerDays` | `number` | 独立计时器已推进日数 |
| `entries` | `DowntimeTimeEntry[]` | 该角色日预算条目 |

### DowntimeTimeEntry

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | `string` | 条目 id |
| `downtimeDay` | `number` | 该角色第几天（1-based） |
| `minutes` | `number` | 非休整耗时分钟 |
| `source` | `'rest_short'\|'rest_long'\|'spell_hourly'\|'dm_manual'` | 来源 |
| `note?` | `string` | 备注 |

### task payload 扩展（向后兼容）

`ObjectiveTaskPayload` 追加可选 `taskCategory?: 'objective' | 'downtime' | 'travel'`，缺省 `objective`。后端 `task-assign` 透传。

## Correctness Properties

1. **幂等**：`taskMessageIds` 非空的活动整条跳过投送。
2. **日预算派生**：工日数恒由 `entries` 计算，不存独立计数器，避免双源漂移。
3. **16h 门槛**：`nonDowntimeMinutes ≤ 960` 才记 1 工日；`> 960` 记 0。
4. **隔离作用域**：隔离只作用于角色；同账号其他角色不受影响。
5. **独立计时**：推进隔离计时器不改团队游戏时钟（`advanceGameMinutes` 不被调用）。
6. **旧数据安全**：缺失 `isolations` / `entries` / `sceneType` / `taskCategory` 时落缺省。
7. **边界透明**：`dmNotes` 永不出现在玩家视图。

## Error Handling

- 投送部分失败：`dispatchDowntimeActivity` 返回成功/失败明细；成功保留 `taskMessageIds`，失败可重试。
- 未保存场景派发：沿用账本同款「先保存场景」提示。
- 后端校验失败：沿用 `task-assign` / `check-request` 的 400/409 返回。
- 通知旁路失败不阻塞落库。

## Test Strategy

- **数据级探针** `scripts/probes/probe-travel-downtime.cjs`：
  - `evaluateDayBudget` 边界：`960 → 1 工日`、`961 → 0`。
  - `totalCreditedWorkdays` 多日累计。
  - `recordTimeEntry` 追加与 `advanceTimer` 不推进团队时钟。
  - 隔离角色默认不进入团队休息目标集。
  - `taskCategory` 缺省 `objective`；`ledger sourceKind='downtime'` 出现在时间线。
- **后端打包校验**：改动 `functions/**/*.ts` 后逐个 `esbuild --bundle --packages=external`。
- **构建门禁**：`sh scripts/qbuild.sh`。
- **人工 E2E（双浏览器）**：休整场景 → 隔离 1 角色 → 团队开战/长休（隔离角色不受影响）→ 隔离角色推进计时并记非休整耗时 → 日预算判定工日 → 活动完成落账。

## References

- `src/types/story.ts` — StoryScene / StoryArc / StoryNow / Ledger 类型。
- `src/components/story/SceneEditor.tsx` — 场景编辑器（扩展点）。
- `src/components/story/StoryNowBar.tsx` — 当前帷幕与短休/长休入口。
- `src/data/restService.ts` — `performRest` / `advanceGameMinutes`。
- `src/data/gameTimeStore.ts` / `src/data/calendarStore.ts` — 团队游戏时钟与日翻转。
- `src/pages/StoryBoard.tsx` — 剧情工作台（派发与隔离接线）。
- `src/lib/storyDispatch.ts` — 休整活动投送桥。
- `src/pages/RoundTable.tsx` / `src/pages/PlayerRoundTable.tsx` — 圆桌投送与玩家任务流。
- `src/components/roundtable/CharacterRecipientPicker.tsx` — 承担角色多选。
- `functions/api/story/_shared.ts` — `LEDGER_SOURCE_KINDS` / `normalizeScene`。
- `functions/api/table/task-assign.ts` / `task-complete.ts` — 任务投送与完成。
- `functions/api/notifications/_writer.ts` — `pushNotifications` / 事件类型。
