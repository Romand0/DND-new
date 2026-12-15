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
- 布局与逐条投递复用已抽出的通用选择器 `RecipientPicker` / `CharacterRecipientPicker`。

旅行遭遇与休整期活动因此是 `StoryScene` 的**类型变体**，不是新顶层实体。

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
  C2 --> N["通知中心 pushNotifications"]
  C1 --> L["Ledger sourceKind 复用"]
  C2 --> L
  L --> T["Timeline 回顾 StoryReviewPanel"]
```

职责边界：

- **剧情层负责「计划与叙事」**：场景类型、地点、在场角色、讲述片段、计划目标、计划活动、计划奖励、DM 私记。
- **圆桌层负责「执行与交互」**：把计划目标或活动投送成检定 / 任务消息，收集玩家答复与完成回执。
- **账本层负责「结果与对账」**：把答复、完成、奖励沉成账本条目，供回顾与导出。

这条边界与现有 `StoryScene.plannedObjectives`（计划）和圆桌 `task`（执行）的既有分工一致，本功能沿用而不另起炉灶。

## Components and Interfaces

### 1. 类型扩展（`src/types/story.ts`）

新增可选字段，缺省保持旧行为，符合「Requirement 1 / 12」：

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
  costDays: number;
  checkKind?: string;
  dc?: number;
  rewardNote?: string;
  /** 投送到圆桌后回填的任务消息 id，用于把回执对回计划活动 */
  taskMessageId?: string;
}

export interface StoryDowntimeInfo {
  days?: number;
  activities?: StoryDowntimeActivity[];
}

export interface StoryScene {
  // ...现有字段
  sceneType?: StorySceneType;      // 缺省 standard
  travelInfo?: StoryTravelInfo;
  downtimeInfo?: StoryDowntimeInfo;
  /** 旅行/休整投向账本时的类别锚点；不新增顶层实体 */
  ledgerKindHint?: 'rest' | 'downtime';
}
```

`sceneType` 缺省 `standard`，加载端 `normalizeArc` 不需要强制迁移，读取处用 `scene.sceneType ?? 'standard'`。`StoryScene` 追加字段不破坏旧数据（Requirement 12）。

### 2. 场景编辑器扩展（`src/components/story/SceneEditor.tsx`）

`SceneEditor` 现有 props `{ arc, scene, characters, onChange }` 保持不变，新增内部区块：

- 顶部新增「场景类型」分段选择，写回 `sceneType`。
- `sceneType === 'travel'` 时渲染「旅行」区块：起点、终点、天数、步速（写 `travelInfo`）。
- `sceneType === 'downtime'` 时渲染「休整」区块：休整天数、活动列表（增删改），每条活动含承担角色多选、天数、检定类型、DC、奖励备注（写 `downtimeInfo.activities`）。
- 承担角色多选复用 `CharacterRecipientPicker`（`src/components/roundtable/CharacterRecipientPicker.tsx`），保证与圆桌一致的多选交互。

`onChange(patch)` 的调用契约不变，仍只回传 `Partial<StoryScene>`，由 `StoryBoard.patchScene` 统一走 `updateScene`。

### 3. 投送桥（`src/lib/storyDispatch.ts`，新增）

把计划转成圆桌消息，并回填 `taskMessageId`。这是本设计唯一的「新逻辑模块」，其余均为复用。

```ts
export interface DispatchDowntimeResult {
  dispatched: { characterId: string; messageId: string }[];
  failed: { characterId: string; error: string }[];
}

/** 把一条计划活动按其承担角色逐个投送为目标委托任务；返回成功/失败明细 */
export async function dispatchDowntimeActivity(
  campaignScene: StoryScene,
  activity: StoryDowntimeActivity,
  opts: { note?: string },
): Promise<DispatchDowntimeResult>;
```

内部直接调用既有 `api.assignObjectiveTask({ characterId, title, detail, reward, dueNote })`（`src/lib/api.ts`），在 `task` payload 上追加可选 `taskCategory: 'downtime'`。投送成功后由调用方把 `taskMessageId` 回填到 `downtimeInfo.activities`，再 `storyStore.saveArc`。

旅行检定投送复用既有 `api.sendCheckRequest`，无需新端点，仅由 UI 在旅行场景上下文里调用。

### 4. 圆桌接线（`src/pages/RoundTable.tsx`、`src/components/roundtable/*`）

- 旅行场景进行中时，「任务」分页的检定投送沿用现有表单；「战斗」分页沿用 `BattlePushPanel` 把旅行战斗推给全团（Requirement 4）。
- 休整场景进行中时，DM 在「任务」分页用 `CharacterRecipientPicker` 多选承担角色，投送目标委托（Requirement 7）。批量逐条调用与现有 `EquipmentDeliverPicker` 的批量投送模式一致。
- 不新增圆桌分页；复用现有 `task / battle / equipment / treasure / shop` 五页。

### 5. 时间与恢复（`src/data/restService.ts`、`src/components/story/StoryNowBar.tsx`）

- 休整开始：`advanceGameMinutes(days * 24 * 60)` 推进游戏时钟。
- 资源恢复：`performRest('long', ...)` 复用既有长休结算；休养类活动按 `costDays` 折算。
- 在 `StoryNowBar` 现有「短休/长休」按钮旁新增「推进 N 天」入口，仅在当前场景为休整时显示（Requirement 8）。逻辑仍走 `restService`，不另写恢复算法。

### 6. 通知（`functions/api/notifications/_writer.ts` 扩展事件类型）

在 `NOTIFICATION_EVENT_TYPES` 增加两个类型，其余复用写端：

- `downtime_assigned`：休整活动派发给玩家时通知承担者。
- `downtime_completed`：活动完成回执时通知 DM（用 `expandDmRecipients` 展开）。

通知仍走 `pushNotifications(env, drafts)`，幂等键 `sourceType:sourceId:eventType`，自我抑制与偏好过滤原样生效（Requirement 9）。

### 7. 账本与回顾

- 休整结果写账本：在 `LEDGER_SOURCE_KINDS`（`functions/api/story/_shared.ts`）追加 `'downtime'`，并通过既有链接写入端点落 `sourceKind='downtime'` 的条目。
- `StoryReviewPanel` 的类别筛选来源于 `SOURCE_KIND_LABEL`（`src/lib/storyReview.ts`），补充 `downtime` 标签即可出现在筛选与导出（Requirement 11）。

## Data Models

### StoryScene（扩展后）

| 字段 | 类型 | 说明 |
|------|------|------|
| `sceneType?` | `'standard' \| 'travel' \| 'encounter' \| 'downtime'` | 场景分类，缺省 standard |
| `travelInfo?` | `StoryTravelInfo` | 旅行起点/终点/天数/步速 |
| `downtimeInfo?` | `StoryDowntimeInfo` | 休整天数 + 计划活动列表 |
| `combatRecordId?` | `string` | 既有字段，旅行战斗遭遇引用 |

### StoryDowntimeActivity

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | `string` | 活动 id |
| `label` | `string` | 活动名（制作/训练/研究…） |
| `assigneeCharacterIds` | `string[]` | 承担角色 |
| `costDays` | `number` | 占用休整天数 |
| `checkKind?` | `string` | 可选检定类型 |
| `dc?` | `number` | 可选 DC |
| `rewardNote?` | `string` | 奖励备注 |
| `taskMessageId?` | `string` | 投送后回填的 `task` 消息 id |

### task payload 扩展（向后兼容）

`ObjectiveTaskPayload` 追加可选 `taskCategory?: 'objective' | 'downtime' | 'travel'`。缺省视作 `objective`（Requirement 12）。后端 `task-assign` 仅透传，不需强制校验新字段。

### 账本类别扩展

`LEDGER_SOURCE_KINDS` 追加 `'downtime'`，沿用 `story_ledger_links` / `story_ledger`（迁移 `0017_story_ledger_handouts.sql` 已建表），不新增表。

## Correctness Properties

1. **幂等**：重复投送同一计划活动以 `taskMessageId` 判重，已存在 `taskMessageId` 的活动不再重复派发。
2. **回填一致**：`taskMessageId` 回填与 `storyStore.saveArc` 原子提交于同一次保存，失败则保留原草稿不置脏。
3. **旧数据安全**：缺失 `sceneType` / `travelInfo` / `downtimeInfo` / `taskCategory` 时读取路径全部落缺省值。
4. **边界透明**：DM 私记 `dmNotes` 永不出现在玩家视图（沿用 `projectArcsForViewer` 现有裁剪）。
5. **时间单调**：休整推进以 `advanceGameMinutes` 正增量推进，不产生时间回退。
6. **通知去重**：同一源事件同一接收者仅一条（`ON CONFLICT (event_key, recipient_id) DO NOTHING`）。

## Error Handling

- **投送部分失败**：`dispatchDowntimeActivity` 返回成功/失败明细；UI 逐角色提示失败原因，成功的角色保留 `taskMessageId`，失败的角色保持未派发，可重试。
- **场景未保存先投送**：与既有 `LedgerPanel` 一致，未保存场景禁止挂账/挂投送，提示「先保存场景」。
- **后端校验失败**：沿用 `task-assign` / `check-request` 的 `findBoundUserId` 冲突返回，不在前端吞错。
- **gitleaks/通知写失败**：通知为旁路，`pushNotifications` 失败不阻塞任务落库（与既有调用一致）。

## Test Strategy

- **数据级探针（首选）**：`scripts/probes/probe-travel-downtime.cjs`，直接 `evaluate` 调用纯函数：
  - `sceneType` 缺省归一化；`travelInfo`/`downtimeInfo` 读写往返不变。
  - `dispatchDowntimeActivity` 幂等（重复投送不新增）、部分失败隔离。
  - `taskCategory` 缺省 `objective`。
  - 账本 `downtime` 类别出现在时间线筛选数据集。
- **后端打包校验**：新增/改动 `functions/**/*.ts` 逐个 `esbuild --bundle --packages=external`，并 `npx tsc -p tsconfig.app.json --noEmit`。
- **构建门禁**：`sh scripts/qbuild.sh`。
- **人工 E2E（双浏览器）**：旅行场景 → 投送察觉/生存检定 → 玩家答复 → 触发战斗投送 → 结算奖励入账；休整场景 → 派发多条休整活动给多名角色 → 玩家完成 → 推进天数 → 长休恢复 → 账本与通知核对。

## References

- `src/types/story.ts` — StoryScene / StoryArc / StoryNow / Ledger 类型。
- `src/components/story/SceneEditor.tsx` — 场景编辑器（扩展点）。
- `src/components/story/StoryNowBar.tsx` — 当前帷幕与短休/长休入口（复用 restService）。
- `src/components/story/ShortRestDialog.tsx` — 短休结算弹窗（复用）。
- `src/data/restService.ts` — `performRest` / `advanceGameMinutes`。
- `src/components/story/StoryReviewPanel.tsx` — 回顾与导出（类别筛选）。
- `src/pages/RoundTable.tsx` — 圆桌投送分页（任务/战斗复用）。
- `src/pages/PlayerRoundTable.tsx` — 玩家任务流（复用）。
- `src/components/roundtable/CharacterRecipientPicker.tsx` — 多选承担角色（复用）。
- `functions/api/story/_shared.ts` — `LEDGER_SOURCE_KINDS` / `projectArcsForViewer`（扩展点）。
- `functions/api/story/index.ts` — 剧情线读写（`campaign_artifacts kind='story'`）。
- `functions/api/table/check-request.ts` — 检定投送（复用）。
- `functions/api/table/task-assign.ts` — 目标委托投送（复用，接收可选 taskCategory）。
- `functions/api/notifications/_writer.ts` — `pushNotifications` / 事件类型（扩展点）。
