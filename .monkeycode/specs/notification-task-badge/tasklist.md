# Task List — notification-task-badge

## P1 后端任务状态派生

- [x] T1.1 `functions/api/notifications/_taskState.ts`：任务类型集合 + `resolveTaskPending` 批量判定
- [x] T1.2 `_shared.ts` 增 `taskPending?` 字段；`index.ts` 列表补全
- [x] T1.3 `probe-notifications.cjs` 新增 tp1/tp2/tp3 断言（completed=false / pending=true / 完成后翻转）

## P2 前端红点与跳转按钮

- [x] T2.1 `src/types/notification.ts`：`taskPending?` + `TASK_NOTIFICATION_EVENT_TYPES` + `isTaskNotificationEventType`
- [x] T2.2 `Notifications.tsx`：类型 chip 红点（未过滤扫描集聚合）、行内未完成红点
- [x] T2.3 `Notifications.tsx`：任务类行「前往任务」按钮，按来源/身份分流跳转并标已读
- [x] T2.4 `PlayerRoundTable.tsx`：`#hub-growth` hash 滚动

## P3 验证收尾

- [x] T3.1 探针 + tsc + qbuild 通过
- [x] T3.2 提交合并推送 main + progress.md / roadmap 备注
