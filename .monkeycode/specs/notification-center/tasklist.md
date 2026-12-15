# Task List — notification-center

> 上游规划：`docs/roadmap/v0.9.md` V9-4；设计见本目录 `design.md`。
> 分期对齐 roadmap P1-P3（P4 Web Push 顺延）。

## P1 数据层（migration + writer + 端点 + 探针）

- [x] T1.1 新建 `migrations/0023_notifications.sql`（notifications + notification_prefs，见 design.md 数据模型）；部署时 D1 手动 apply（本地 dev 无活 D1）
- [x] T1.2 新建 `src/types/notification.ts`（NotificationItem / NotificationPrefs / 事件类型联合与中文名映射）
- [x] T1.3 新建 `functions/api/notifications/_writer.ts`：`pushNotifications`（幂等批量 + 偏好过滤 + 自我抑制）、`expandDmRecipients`、`NOTIFICATION_EVENT_TYPES`
- [x] T1.4 新建 `functions/api/notifications/poll.ts`（合并轮询：增量 + 游标 + 未读计数，复用 inbox 游标实现）
- [x] T1.5 新建 `functions/api/notifications/index.ts`（分页列表：unread/type/campaignId 过滤）
- [x] T1.6 新建 `functions/api/notifications/read.ts`（单条 ids / 全部 all 置 read_at）
- [x] T1.7 新建 `functions/api/notifications/prefs.ts`（GET / PATCH，mutedTypes 枚举校验）
- [x] T1.8 `src/lib/api.ts` 增加通知端点客户端函数（authHeaders）
- [x] T1.9 新建 `scripts/probes/probe-notifications.cjs`：幂等重写、自我抑制、偏好静音、游标推进/回退、单条与全部已读、越权裁剪
- [x] T1.10 类型检查 + 构建门禁通过，提交并合并

## P2 铃铛 UI + 通知中心

- [x] T2.1 新建 `src/hooks/useNotificationPoll.ts`（复用信箱退避模型，暴露 unreadCount/items/refresh）
- [x] T2.2 新建 `src/components/NotificationBell.tsx`（Navbar 双端常驻 + 角标，样式对齐 RoundTableBadge）
- [x] T2.3 `src/components/Navbar.tsx` 挂载 NotificationBell（DM 与 player 变体均显示）
- [x] T2.4 新建 `src/pages/Notifications.tsx`（列表 / 类型过滤 / 仅未读 / 全部已读 / 点击跳转）
- [x] T2.5 `src/App.tsx` 注册 `/notifications`（DM 组）与 `/player/notifications`（玩家组）
- [x] T2.6 通知偏好入口（总开关 + 分类静音，通知中心页内小节即可）
- [x] T2.7 人工验收：轮询角标出现、跳转定位、跨设备已读一致；构建门禁通过，提交并合并（角标/列表/全部已读/点击跳转已用 playwright 临时冒烟脚本验证；跨设备已读待真实账号复核）

## P3 事件源接入

- [x] T3.1 圆桌检定：`functions/api/table/check-request.ts` → 通知目标玩家；`check-result.ts` → 通知发起 DM
- [x] T3.2 变更审批：提交 → 通知团组 DM；审批完成 → 通知提交玩家
- [x] T3.3 成长任务：指派 / 提交 / 审核 → 分别通知对端账号
- [x] T3.4 道具投送：`story` 投送端点 → 通知目标玩家
- [x] T3.5 工坊事件桥接：workshop_events 产生处同步展开写入通知
- [x] T3.6 扩展探针覆盖各源触发路径
- [x] T3.7 `docs/roadmap/v0.9.md` V9-4 状态标注已交付；构建门禁 + 本域探针通过（全量基线 11 个域外既有 FAIL，见 progress.md），提交合并推送 main

## 验证

- 基线：`sh scripts/probes/run.sh`（期望 `ALL PROBES OK`）
- 本功能：`QUIET=1 node scripts/probes/probe-notifications.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`
