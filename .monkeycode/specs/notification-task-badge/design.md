# Design — notification-task-badge

Feature Name: notification-task-badge
Updated: 2026-12-16
Related: `requirements.md`

## 架构

```
GET /api/notifications（列表）
  → 取当前页行 → resolveTaskPending(env, rows)（_taskState.ts）
      ├─ table_messages: SELECT id, status WHERE id IN (...)
      └─ growth_tasks:   SELECT id, status WHERE id IN (...)
  → 任务型行附加 taskPending: boolean（非任务型不返回该字段）

src/pages/Notifications.tsx
  ├─ load(): 并行拉 [当前筛选列表, 未过滤扫描集(limit 200)]
  │    → pendingTypes = 扫描集中 taskPending=true 的任务类型集合 → chip 红点
  ├─ 行内任务型 + taskPending → 类型标签旁红点
  └─ 任务型行 → 「前往任务」按钮 → openItem(item, resolveTaskRoute(eventType, isAdmin))

src/pages/PlayerRoundTable.tsx
  └─ hash effect（#hub-growth）→ 数据就绪后 scrollIntoView 一次
```

## 子系统与文件

| 文件 | 变更 |
|------|------|
| `functions/api/notifications/_taskState.ts` | 新建：`TASK_NOTIFICATION_EVENT_TYPES`、`resolveTaskPending`（分表 IN 查询，50 一批） |
| `functions/api/notifications/_shared.ts` | `NotificationApiItem.taskPending?`；`toApiNotification(row, taskPending?)` |
| `functions/api/notifications/index.ts` | 列表返回前批量解析 `taskPending` 回填 |
| `src/types/notification.ts` | `NotificationItem.taskPending?`；`TASK_NOTIFICATION_EVENT_TYPES` + `isTaskNotificationEventType` |
| `src/pages/Notifications.tsx` | chip 红点 + 行内红点 + 「前往任务」按钮（`resolveTaskRoute` 按来源/身份分流） |
| `src/pages/PlayerRoundTable.tsx` | `useLocation` + hash 滚动到 `#hub-growth`（一次性） |
| `scripts/probes/probe-notifications.cjs` | 新增 tp1/tp2/tp3：已完成=false、pending=true、完成后翻转 false |

## 数据模型

无新表、无迁移。`taskPending` 为列表接口派生字段（内存计算，不落库）：

- `source_type = 'table_messages'`：`status ∈ {pending, processing}` → true；`answered/cancelled` → false
- `source_type = 'growth_tasks'`：`status ∈ {open, in_progress, review}` → true；`done/rejected/cancelled` → false
- 源行缺失或非任务类型 → 不返回该字段（前端按 falsy 处理）

## 权衡

- 红点采用「通知中心页重新加载时重算」：任务页完成操作后回通知中心即刷新；不引入额外轮询，避免与铃铛轮询叠加开销。
- 扫描集单独一次未过滤请求（limit 200）：服务端仍保持现有 type/unread 过滤语义不变，前端聚合简单且不依赖服务端聚合端点。
