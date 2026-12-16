# Notification Hotspot — Technical Design

Feature Name: notification-hotspot
Updated: 2026-12-16
Related: `requirements.md`（本目录）、`notification-center/design.md`

## Description

在通知中心写读链路之上增加前端「热点提示」层：
1. 数据层：补齐即时类事件源的通知写入（决策/施法/任务/休整/观战邀请），新增事件类型枚举；
2. 读取层：`useNotificationPoll` 暴露本轮新到达的通知列表；
3. 展示层：全局单例 `HotspotBell` 组件——振动 + 侧边滑出铃铛 + 4s 自动缩回贴边半露 + 点击已读跳转。

## Architecture

```mermaid
graph TD
    POLL["useNotificationPoll<br/>3s/15s/10s 退避"] --> HOOK["useNotificationHotspot<br/>热点判定 + 去重 + 队列"]
    HOOK --> HAPTIC["navigator.vibrate(80ms)"]
    HOOK --> BELL["HotspotBell<br/>全局单例 / 侧边滑出 / 4s 缩回"]
    BELL --> READ["markNotificationsRead({ids})"]
    BELL --> NAV["navigate(link)"]
    SOURCES["table 端点<br/>check/decision/spell/task/spectate"] --> WRITER["pushNotificationsQuietly"]
    WRITER --> DB[("notifications")]
    DB --> POLL
```

### 状态机（HotspotBell）

```
hidden --新热点--> expanded(4s) --超时--> docked(贴边半露) --点击--> expanded
expanded --点击本体--> 已读 + 跳转 -> hidden
expanded --点击关闭--> hidden
expanded --hover/focus--> 暂停计时
```

### 数据流

- `useNotificationPoll` 在拿到 `batch`（增量通知数组）后，触发 `onNewItems(batch)`；首次加载历史未读不计入（建立游标基线，只有 `cursorRef` 非空之后的 batch 触发）。
- 全局单例挂载在 `App.tsx` 的根布局层（不在 Navbar 内），用 `HotspotHost` 组件消费 `useNotificationHotspot` 并把状态传给 `HotspotBell`。
- 多个 `useNotificationPoll` 实例（Navbar 铃铛 + 通知中心页）共享 `NOTIFICATION_REFRESH_EVENT`；热点消费放在 `HotspotHost` 单个 hook 实例，避免重复触发。为避免多实例重复轮询，`useNotificationHotspot` 单独使用一个共享 poll 实例（或复用 Navbar 的？）→ 设计为独立实例，但仅当已登录且非登录页时启用。
- 模块级已提示 id 集合 `shownIds = new Set<string>()`，防止重复触发；页面刷新后清空（仅会话内）。

## Components and Interfaces

### 后端改动

| 文件 | 改动 |
|------|------|
| `functions/api/notifications/_writer.ts` | `NOTIFICATION_EVENT_TYPES` 新增 `decision_request` / `decision_result` / `spell_request` / `spell_result` / `task_assigned` / `task_completed` / `spectate_invite` |
| `functions/api/table/decision-request.ts` | 通知 DM（`decision_request`，link `/table`） |
| `functions/api/table/decision-result.ts` | 通知玩家（`decision_result`，link `/player/table`） |
| `functions/api/table/spell-request.ts` | 通知 DM（`spell_request`，link `/table`） |
| `functions/api/table/spell-decision.ts` | 通知玩家（`spell_result`，link `/player/table`） |
| `functions/api/table/task-assign.ts` | 通知玩家（`task_assigned` 或 `downtime_assigned`，link `/player/table`） |
| `functions/api/table/task-complete.ts` | 通知 DM（`task_completed` 或 `downtime_completed`，link `/table`） |
| `functions/api/table/spectate-invite.ts` | 通知收件人（`spectate_invite`，link `/player/spectate?room=<roomId>`） |

所有写入走 `pushNotificationsQuietly`；`task-assign`/`task-complete` 按 `taskCategory`/原 task payload 判断是否 downtime。

### 前端改动

| 模块 | 路径 | 职责 |
|------|------|------|
| 事件类型与热点集合 | `src/types/notification.ts` | 新类型中文标签 + `HOTSPOT_EVENT_TYPES` 常量 + `isHotspotEventType()` |
| 轮询扩展 | `src/hooks/useNotificationPoll.ts` | 新增可选 `onNewItems?: (batch: NotificationItem[]) => void`，仅增量非首次触发 |
| 热点管理 | `src/hooks/useNotificationHotspot.ts` | 消费 poll；维护当前热点、展开/缩回状态、去重集合、振动合并、已读跳转封装 |
| 悬浮铃铛 | `src/components/HotspotBell.tsx` | 侧边滑出 UI：图标 + 摘要 + 关闭；展开 4s 自动缩回贴边半露；`prefers-reduced-motion` 降级 |
| 全局宿主 | `src/components/HotspotHost.tsx` | 渲染 `HotspotBell`（单例），仅登录后启用 |
| 根挂载 | `src/App.tsx` | 在路由外层挂载 `<HotspotHost />` |

### 事件类型新增

`decision_request` 决策请求（DM）、`decision_result` 决策结果（玩家）、`spell_request` 施法申报（DM）、`spell_result` 施法裁定（玩家）、`task_assigned` 任务指派（玩家）、`task_completed` 任务完成（DM）、`spectate_invite` 观战邀请（玩家）。

热点集合 `HOTSPOT_EVENT_TYPES`（需立即处理）：
```
check_request, decision_request, spell_request, task_assigned, task_completed,
downtime_assigned, downtime_completed, growth_task_assigned, growth_task_submitted,
growth_task_reviewed, change_request_submitted, change_request_reviewed
```
（`check_result` / `decision_result` / `spell_result` 是结果回传，对端同样需要看结果，可归入热点集合以便 DM/玩家及时查看；`handout_sent`、`workshop_*` 归普通通知。）

最终热点集合：`check_request`, `check_result`, `decision_request`, `decision_result`, `spell_request`, `spell_result`, `task_assigned`, `task_completed`, `downtime_assigned`, `downtime_completed`, `growth_task_assigned`, `growth_task_submitted`, `growth_task_reviewed`, `change_request_submitted`, `change_request_reviewed`, `spectate_invite`。

### 接口

```ts
// types
export const HOTSPOT_EVENT_TYPES: readonly NotificationEventType[];
export function isHotspotEventType(t: string): t is NotificationEventType;

// hook
export interface HotspotState {
  item: NotificationItem | null;
  expanded: boolean;         // true=滑出卡片，false=贴边半露（item 为 null 时隐藏）
  dismiss: () => void;       // 隐藏当前热点
  expand: () => void;        // 贴边→滑出
  open: () => Promise<void>; // 标已读 + 跳转 + 隐藏
  hoverStart: () => void;    // 暂停缩回
  hoverEnd: () => void;      // 恢复缩回计时
}
export function useNotificationHotspot(): HotspotState;
```

## Data Models

无新表/迁移。复用 `notifications` 表与 `notification_prefs`。新增事件类型仅扩展枚举常量与前端联合类型。

## Correctness Properties

1. **单次触发**：同一通知 id 在会话内最多触发一次热点提示；连续轮询同一批不重复。
2. **基线隔离**：首次轮询返回的历史未读不触发热点（只触发 `cursorRef` 建立后的增量 batch）。
3. **单例**：页面任意时刻最多一个 `HotspotBell` 实例。
4. **不阻塞**：悬浮铃铛不创建遮罩层，不拦截页面其他区域交互；展开超时后回到贴边半露状态。
5. **振动合并**：同一轮询 batch 内多条热点只调用一次 `navigator.vibrate`。
6. **降级安全**：`navigator.vibrate` 不存在、`matchMedia('(prefers-reduced-motion: reduce)')` 命中时，仍可用点击展开/跳转，无动画。

## Error Handling

| 场景 | 处理 |
|------|------|
| 已读请求失败 | 仍导航到 link，控制台记录错误 |
| 通知无 link | 不导航，仅隐藏热点 |
| 未登录 | `HotspotHost` 不启用轮询，不渲染 |
| 登录页/注册页 | `HotspotHost` 不启用（`enabled=false`） |
| 轮询失败 | 沿用 `useNotificationPoll` 的 `connectionLost`，热点层静默 |

## Test Strategy

- 数据级探针扩展 `scripts/probes/probe-notifications.cjs`：新增 table 事件源（decision-request/result、spell-request/decision、task-assign/complete、spectate-invite）写入通知断言；新事件类型枚举校验。
- 人工验收：双端登录，DM 发检定 → 玩家端振动 + 侧边滑出铃铛 → 4 秒缩回贴边半露 → 点击重新展开 → 点击跳转圆桌并标已读；通知关闭/静音偏好下不触发。
- 构建门禁：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`。
