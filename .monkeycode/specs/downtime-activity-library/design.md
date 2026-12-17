# Design — 休整活动库（downtime-activity-library）

Feature Name: downtime-activity-library
Updated: 2026-12-17

## Data Model

```mermaid
graph LR
    subgraph Local["前端本地优先存储"]
        AL["downtimeActivityStore (downtime-activity 列表)"]
        RT["downtimeRuntimeStore (downtime-state 单例)"]
        SY["artifactSync"]
    end
    subgraph Cloud["云端 campaign_artifacts"]
        A1["kind=downtime-activity"]
        A2["kind=downtime-state (singleton)"]
    end
    subgraph API["Functions"]
        P["GET story/downtime-portal"]
        D["POST story/downtime-plan"]
        R["POST story/downtime-recuperate"]
    end
    AL --> SY --> A1
    RT --> SY --> A2
    P --> A1
    P --> A2
    D --> A2
    R --> A2
```

### 类型（`src/types/story.ts`）

- `DowntimeActivity`：活动库条目。`id / label / kind / targetText? / targetItemId? / targetProficiencyName? / targetProficiencyKind? / dailyCostGp? / assigneeCharacterIds / costDays / checkKind? / dc? / rewardNote? / createdAt / updatedAt`。
- `DowntimeDispatchRecord`：`{ messageIds: string[]; dispatchedAt: number }`。
- `DowntimeRuntimeState`：`{ id:'singleton'; campaignId?; portalOpen: boolean; days: number; isolations: Record<string, CharacterDowntimeState>; dispatches: Record<string, DowntimeDispatchRecord>; updatedAt: number }`。
- 旧 `StoryDowntimeActivity` / `StoryDowntimeInfo` 保留用于旧数据迁移与后端兜底读取（不再新增写入）。

### 运行态迁移与兜底

- 前端 `downtimeRuntimeStore` 首次无本地运行态时，扫描 `storyNowStore` 当前场景（否则任一休整场景）的 `downtimeInfo`：`activities` 写入活动库（保留 id），`portalOpen / days / isolations` 写入运行态；置迁移标记 `dnd-downtime-migrated`。
- 后端 `downtime-portal.ts` 读不到 `downtime-state` 行时，回落旧逻辑（读 `story-now` 指向休整场景的 `downtimeInfo`），返回同构投影。

### 后端端点

| 端点 | 行为 |
|------|------|
| `story/downtime-portal.ts` | GET：读 `downtime-state` + `downtime-activity`，返回 `{ portalOpen, days, activities, plans, planHistory }`（activity 只投影公开字段） |
| `story/downtime-plan.ts` | POST：校验绑定角色 + 运行态 `portalOpen` + 活动库活动/承担名单；写运行态 `isolations[characterId]` 新计划 |
| `story/downtime-recuperate.ts` | POST：从运行态 `isolations` 找计划 → 校验 `recuperationPending` → patch 角色状态 + 回写运行态 plan |
| `artifacts/[kind]/index.ts` & `[artId].ts` | `ARTIFACT_KINDS` 增加 `downtime-activity`、`downtime-state`（写仍仅 DM） |
| `table/task-complete.ts` | downtime 任务无 sceneId 时仅写 `character_logs`，不写 `story_ledger_links` |

### 前端存储（`src/data/`）

- `downtimeActivityStore.ts`：列表型（scopedKey `dnd-downtime-activities`），`syncListDiff('downtime-activity')` + `pullArtifactsOnce` + `mergeByIdentity`；`getAll/get/create/update/delete/subscribe/importLegacy`。
- `downtimeRuntimeStore.ts`：单例型（scopedKey `dnd-downtime-state`），`queueSingletonPut('downtime-state')` + `pullArtifactsOnce`（按 updatedAt 取新）；`get / update / subscribe / setPortalOpen / setDays / setIsolation / patchIsolations / setDispatch / clearDispatch / ensureMigrated`。
- `downtimeIsolation.ts`：改读运行态 `isolations`（隔离角色集合 + 记录非休整耗时）。

### 共享编排（`src/lib/`）

- `storyDispatch.ts`：`dispatchDowntimeActivity(activity)` 按承担角色调用 `assignObjectiveTask`（`taskCategory:'downtime'`，无 sceneId，detail 由活动字段拼装），返回 `{ dispatched, failed }`；`recallDowntimeActivity(activityId, messageIds)` 逐个 `cancelTableTask` 并返回 `{ cancelled, failed }`。
- `downtimeSettlementApply.ts`：`applyDowntimeAdvance(days)` 以运行态为唯一来源；活动检定提示从活动库按 `activityId` 查找；完成后写回运行态。
- `downtimePortalApi.ts`：投影类型去掉 `scene`，新增 `days`。

### UI

- `DowntimePanel.tsx`（圆桌休整期 tab）：活动库 CRUD（kind 快捷添加 / 目标 / 每日支出 / 检定 DC / 承担角色 / 绑定条目），每条活动有投送/收回/删除；运行态区块（入口开关、休整天数、推进天结算、计划总览、关闭裁定弹窗）。不再依赖当前场景。
- `SceneEditor.tsx`：移除休整 section、`onDispatchDowntime` prop、相关 imports/handlers。
- `StoryProjector.tsx`：移除手边休整（投送/入口）区块与 props。
- `StoryBoard.tsx`：移除 `handleTogglePortal`、`handleDispatchDowntime` 与透传。
- `RoundTable.tsx`：`activateDowntimeCraft` 改校验运行态 `portalOpen` 并写 `downtimeRuntimeStore`。
- `StoryNowBar.tsx`：休整推进按钮常驻（不依赖场景类型），调用新 `applyDowntimeAdvance(days)`。
- `PlayerDowntime.tsx`：适配 `days` 与无场景标题投影。

### 探针

- `probe-travel-downtime.cjs`：隔离态采集段改走运行态 store；投送断言改为活动库投送/收回语义。
- `probe-downtime-portal.cjs`：保持引擎断言，补运行态/活动库归一化断言（后端 `_shared` 或 store 纯函数）。
- 新增 `probe-downtime-library.cjs`：活动库 CRUD、投送记录、收回清除、旧场景迁移。
