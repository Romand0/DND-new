# Task List — notification-hotspot

> 上游规划：`docs/roadmap/v0.9.md` V9-4 通知中心延伸；设计见本目录 `design.md`。

## P1 即时类事件源补齐

- [x] T1.1 `functions/api/notifications/_writer.ts` 新增事件类型：`decision_request` / `decision_result` / `spell_request` / `spell_result` / `task_assigned` / `task_completed` / `spectate_invite`
- [x] T1.2 `functions/api/table/decision-request.ts` → 通知 DM（link `/table`）
- [x] T1.3 `functions/api/table/decision-result.ts` → 通知玩家（link `/player/table`）
- [x] T1.4 `functions/api/table/spell-request.ts` → 通知 DM（link `/table`）
- [x] T1.5 `functions/api/table/spell-decision.ts` → 通知玩家（link `/player/table`）
- [x] T1.6 `functions/api/table/task-assign.ts` → 通知玩家（downtime 用 `downtime_assigned`，否则 `task_assigned`）
- [x] T1.7 `functions/api/table/task-complete.ts` → 通知 DM（downtime 用 `downtime_completed`，否则 `task_completed`）
- [x] T1.8 `functions/api/table/spectate-invite.ts` → 通知收件人（`spectate_invite`，link `/player/spectate?room=<roomId>`）
- [x] T1.9 扩展 `scripts/probes/probe-notifications.cjs` 覆盖新事件源写入与幂等

## P2 前端热点核心

- [x] T2.1 `src/types/notification.ts` 同步新事件类型 + 中文标签 + `HOTSPOT_EVENT_TYPES` + `isHotspotEventType`
- [x] T2.2 `src/hooks/useNotificationPoll.ts` 增 `onNewItems` 回调（仅增量、首次基线不触发）
- [x] T2.3 新建 `src/hooks/useNotificationHotspot.ts`（热点判定/去重/振动合并/展开缩回状态/已读跳转）

## P3 悬浮铃铛 UI + 全局挂载

- [x] T3.1 新建 `src/components/HotspotBell.tsx`（侧边滑出卡片 + 贴边半露 + 4s 自动缩回 + hover/focus 暂停 + 关闭按钮 + 事件图标/摘要 + 安全区 + aria）
- [x] T3.2 单例宿主实现调整为并入 `NotificationBell`（Navbar 双端唯一轮询实例，避免双轮询；未登录 return null 即隐藏）
- [x] T3.3 挂载随 NotificationBell 生效（覆盖全部已登录布局）
- [x] T3.4 `prefers-reduced-motion` 降级（无动画直接显示/隐藏）

## P4 验证收尾

- [x] T4.1 扩展探针通过 + `tsc -p tsconfig.app.json --noEmit` + `sh scripts/qbuild.sh` 通过
- [ ] T4.2 人工验收清单：振动、滑出、4s 缩回、点击展开、点击已读跳转、多条合并、静音/关闭不触发
- [ ] T4.3 提交合并推送 main + 更新 progress.md 与 roadmap 备注

## 验证

- 本功能探针：`QUIET=1 NODE_PATH=$(npm root -g) node scripts/probes/probe-notifications.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`
