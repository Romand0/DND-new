# downtime-desk 技术设计

Feature Name: downtime-desk
Updated: 2026-12-18

## Description

把休整期运行态从「全局 portalOpen + 全局 days + DM 手动推进」改为：
1. **按角色邀请**：DM 判定后向单个角色投送/收回「休整期入口」，入口即玩家桌面（PlayerDesk）上的可见主题。
2. **玩家流程式声明**：桌面入口进入后，「新的活动」走分步向导（活动→角色→耗时支出→提交），「以前的活动」可继续历史进度；声明当天即第 1 天。
3. **桌面实时剩余时间**：`min(距当日 24 时分钟数, 960 − 当日已记非休整分钟)`，格式「X 时 X 分」，随时钟/条目实时刷新。
4. **午夜自动结算**：`advanceGameMinutes` 每跨过 0 点一次，全体隔离角色逐日结算一天，结果逐人逐日推送到通知中心；收回入口 = 提前结算当日 + 撤回计划 + 释放隔离。

沿用：活动库制品（`downtime-activity`）、结算纯引擎（`settlePlanDay`/`settlePlanDays`/16h 预算）、隔离态采集（restService/SpellDeclarationCard）、休养效果弹窗。

## Architecture

```mermaid
graph TD
    A["DM: advanceGameMinutes / 收回入口"] --> B["settlementService"]
    B --> C["settlePlanDay 纯引擎逐日结算"]
    C --> D["downtimeRuntimeStore 写运行态"]
    B --> E["POST /api/story/downtime-notice"]
    E --> F["pushNotificationsQuietly → 通知中心"]
    G["玩家桌面 PlayerDesk"] --> H["GET /api/story/downtime-portal 投影含 my 段"]
    H --> I["本地实时计算剩余时间 X 时 X 分"]
    G --> J["进入 PlayerDowntime → DowntimeDeclareFlow 分步向导"]
    J --> K["POST /api/story/downtime-plan 校验邀请"]
```

## Components and Interfaces

### 数据模型（src/types/story.ts）
- 新增 `DowntimeInvitation { characterId: string; dispatchedAt: number }`。
- `DowntimeRuntimeState`：`portalOpen`/`days` 移除，新增 `invitations: Record<characterId, DowntimeInvitation>`；`isolations`/`dispatches` 保留。
- `DowntimePlan` 增加可选 `initialProgress` 不落库——声明端点接受 `continueProgress`（延续历史 plan 的 progressWorkdays）。

### 运行态（src/data/downtimeRuntimeStore.ts）
- normalize 兼容旧数据：`portalOpen===true` 时为每个 `isolated` 角色生成一条邀请（旧 days 丢弃）。
- API：`setInvitation(characterId, invitation | null)`；移除 `setPortalOpen`/`setDays`。
- 条目日记账修正：`downtimeBudget.recordTimeEntry` 的 day 由 `timerDays` 改为 `timerDays + 1`（ongoing 日）。

### 结算编排（src/lib/downtimeSettlementApply.ts 重写）
- `settleGameDays(crossings: number): Promise<SettleNotice[]>`：对每个隔离角色，`settlePlanDays(entries, timerDays+1, crossings, plan, gp)` 得逐日结果 → 扣费、完成产出落账、休养触发、planHistory → `timerDays += crossings` → 逐人逐日产出通知草稿（含 credited/reason/completed 文案）。
- `settleCharacterEarly(characterId): Promise<SettleNotice[]>`（DM 收回）：对 ongoing 日（timerDays+1）调 `settlePlanDay`（≥16h 预算 + 欠费判定是否计入进度）→ 计划置 revoked（未完成时）、隔离态删除、邀请删除 → 通知 `downtime_recalled`。
- 旧 `applyDowntimeAdvance` 删除（手动推进按钮随之移除）。

### 午夜触发（src/data/restService.ts advanceGameMinutes）
- 推进前先算 `dayDelta = floor((beforeTotal + minutes) / 1440)`（minutes>0）；推进 stores 后 `dayDelta > 0` 时调用 `settleGameDays(dayDelta)`。
- 时钟回拨（负 minutes）与 `gameTimeStore.set` 直设不触发结算（回拨不回滚，见 requirements R4.4）。

### 通知（新增事件类型）
- `downtime_settled`（休整日结算）、`downtime_recalled`（休整入口收回）；`downtime_assigned`（休整活动指派）已有，用于入口投送。
- 改动面：`functions/api/notifications/_writer.ts` 事件表、`src/types/notification.ts` union + labels（不入 HOTSPOT/TASK 名单）。

### 后端端点
- 新增 `functions/api/story/downtime-notice.ts`（POST，DM JWT）：`{ notices: [{ characterId, eventType, summary, link? }] }` → 经 `user_characters` 解析绑定账号 → `pushNotificationsQuietly`。与 task-assign 的绑定查询同源。
- `downtime-portal.ts` GET 投影扩展：`my: [{ characterId, characterName, invitation, isolation: { timerDays, entries, plan, planHistory }, remainingToday }]`；`portalOpen` 改为「我的邀请是否存在」；`days` 移除。`remainingToday` 仅供兜底，前端以本地时钟实时计算。
- `downtime-plan.ts`：校验改为「该角色存在邀请」（403 无邀请）；接受 `continueProgress`（续历史进度，上限 workdayCost）；声明时重建隔离态（timerDays=0）。
- `_downtime.ts` 旧数据兜底：无 `downtime-state` 行时把旧场景 `portalOpen` 映射为隔离角色的邀请。

### DM 端 UI（src/components/downtime/DowntimePanel.tsx 重写运行态区块）
- 移除：入口开关、休整天数、推进 N 天按钮、DowntimeCloseDialog。
- 新增：按角色邀请列表（characterStore 全量角色 × 运行态）——每行显示计划进度/隔离天数 + 「投送入口」/「收回入口」按钮；投送写 `setInvitation` + POST notice；收回走 `settleCharacterEarly`。
- 移除 `advanceGameMinutes` import。

### 玩家端 UI
- `src/lib/playerDeskModel.ts`：topics 增加休整入口主题（有邀请即显示）。
- `src/components/roundtable/PlayerDesk.tsx`：新增「休整期入口」section：每个受邀角色显示名字 + 今日剩余可用时间（X 时 X 分，本地实时）+ 前往链接；数据由 PlayerRoundTable 轮询 `fetchDowntimePortal`（30s）+ 订阅本地时钟。
- `src/pages/PlayerDowntime.tsx`：门禁改 `myInvitations`；分区「新的活动」/「以前的活动」；头部显示剩余时间。
- 新组件 `src/components/downtime/DowntimeDeclareFlow.tsx`：分步向导（1 活动确认 → 2 承担角色 → 3 耗时与支出确认 → 4 提交；crafting 提示需 DM 审批）；支持从历史计划续进度。替换 `DeclareDialog`（删除）。
- `PlanCard`/`RecuperateEffectDialog`/`DowntimeCloseDialog`（后者随 DM 面板删除）。

## Data Models

```ts
// runtime state（云端制品 downtime-state，本地 localStorage 镜像）
interface DowntimeRuntimeState {
  id: 'singleton';
  campaignId?: string;
  invitations: Record<string, DowntimeInvitation>;
  isolations: Record<string, CharacterDowntimeState>;
  dispatches: Record<string, DowntimeDispatchRecord>; // 活动任务投送记录（沿用）
  updatedAt: number;
}
```

日编号语义：`timerDays` = 已结算天数；ongoing 日 = `timerDays + 1`；声明当天即第 1 天（首次午夜结算 day 1）。

## Correctness Properties

1. 隔离角色每天至多被结算一次：`timerDays` 单调递增且每跨午夜 +1（回拨不减）。
2. 当日计入进度的唯一判定：非休整 ≤960 分钟且 gp 覆盖当日支出（settlePlanDay 返回 credited/reason）。
3. 收回入口后：该角色隔离态、邀请、进行中计划全部清空；planHistory 保留 revoked 记录。
4. 玩家仅在受邀期间可见入口；无邀请时 PlayerDowntime 显示等待文案。
5. 通知写入失败不影响结算落账（pushNotificationsQuietly 吞错）。

## Error Handling

- 通知端点失败：结算结果仍落运行态；DM 端 toast 提示「消息投递失败」。
- 声明时无邀请（后端 403）：向导提示「请先让 DM 投送休整期入口」。
- 续进度超 workdayCost：钳制到上限。

## Test Strategy

- 引擎/数据探针（QUIET=1）：
  - 新增 `probe-downtime-desk.cjs`：午夜逐日结算（进度/扣费/完成产出/休养触发）、提前结算判定（超预算不计入/欠费不计入）、收回清理、邀请投送/收回、条目日记账 timerDays+1。
  - 更新 `probe-travel-downtime.cjs`（日编号修正 + 推进入口移除）、`probe-downtime-portal.cjs`（my 投影）、`probe-downtime-library.cjs`（迁移映射 portalOpen→邀请）。
- UI（向导步骤、桌面卡片实时刷新）人工验收。

## References

- src/data/downtimeSettlement.ts:39 settlePlanDay
- src/data/downtimeBudget.ts:19 evaluateDayBudget
- src/data/restService.ts:54 advanceGameMinutes
- src/components/roundtable/PlayerDesk.tsx
- functions/api/notifications/_writer.ts
