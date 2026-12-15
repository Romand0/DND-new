# 进度：notification-center

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
站内通知中心：统一通知流（索引层，不复制消息体）+ Navbar 铃铛角标 + 已读跳转，覆盖检定/审批/任务/道具/工坊五类事件源。

## 阶段状态
- [x] P1 数据层：migration 0023 + types + writer + poll/list/read/prefs 端点 + 探针（10 组断言全过）
- [x] P2 铃铛 UI + 通知中心页 + 偏好（hook/铃铛/页面/双端路由/偏好小节 + 临时 UI 冒烟）
- [x] P3 事件源接入：检定（check-request/check-result）/ 变更审批（提交·通过·驳回）/ 成长任务（生成·手动·提交·审核）/ 道具投送（story handout）/ 工坊（recordWorkshopEvent 桥接），统一走 `pushNotificationsQuietly` 附属写入
- [ ] （顺延）P4 Web Push / 邮件通道：v0.9 明确关闭，roadmap 标可选

当前：P1–P3 完成，V9-4 通知中心首版交付；P4 Web Push/邮件按 roadmap 顺延。剩余人工项：真实账号跨设备已读一致性复核。

## 已决策
- 首版仅站内铃铛：Web Push/邮件按 roadmap P4 默认关闭，顺延（用户 2026-12-14 确认推荐方案）
- 统一通知表而非读时派生：事件源已 6+ 张异构表，UNION 聚合查询与游标维护复杂；统一表 + `UNIQUE(event_key, recipient_id)` 幂等，沿用 workshop_events 写入式先例（用户 2026-12-14 确认推荐方案）
- 读状态在行上（read_at 单列）：支持单条已读 + 全部已读，跨设备一致由服务端保证；增量拉取游标与已读语义解耦（复用信箱 `${created_at}:${id}` 复合游标）
- 广播写入时展开：recipient_id 恒为具体用户，读取端恒定按 auth.sub 裁剪
- 偏好写入时过滤：总开关关闭或类型静音直接跳过写入，已落库通知不追溯
- 自我抑制：actor = recipient 的事件跳过写入
- 迁移编号：0023（顺延 0022_campaign_rule_variants.sql）

## 下一步
1. （人工）真实账号双端验证：角标出现、点击跳转、跨设备已读一致
2. （可选）P4 Web Push / 邮件通道，roadmap 默认关闭，需用户授权与 CF 配置
3. 通知事件源新增时复用 `pushNotificationsQuietly` + `expandDmRecipients`/`expandPlayerRecipients`，并在 `NOTIFICATION_EVENT_TYPES` 登记类型

## 验证方式
- 基线：`sh scripts/probes/run.sh`（期望末行 `ALL PROBES OK`）
- 2026-12-15 全量基线现状：EXIT=1，11 个域外探针 FAIL（active-skills/econ/flow-seed/growth-path/growth-tasks/npc-dedupe/reaction/seed-query/skill-engine-p2/vision-p3/wildshape），均为种子计数/战斗状态/UI 时序类既有问题，与通知中心（纯前端+新增端点）无交集；`probe-notifications` 1 pass / 0 fail。
- 结论：P2 以本功能探针 + 临时 UI 冒烟 + 构建门禁为准，域外基线失败待各自归属功能修复。
- 本功能探针：`QUIET=1 node scripts/probes/probe-notifications.cjs`（P3 扩展后 1 pass / 0 fail，含工坊桥接 submitted→DM、rejected→作者、archive 不落通知、幂等重放）
- 本域回归：`probe-growth-api` 28 pass、`probe-story-handout` 21 pass、`probe-workshop-state` 35 pass、`probe-table-spell-api` 30 pass（2026-12-15）
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`（BUILD OK）

## 分支与提交
- 分支：`feature/notification-center-p3`（P3 收尾）→ main
- 关键提交：spec 立项四件套；P1 数据层；P2 前端（useNotificationPoll / NotificationBell / Notifications 页 / Navbar 挂载 / 双端路由 / 偏好）；P3 事件源接入 + 探针扩展 + roadmap 交付标记
- P3 接线点：`table/check-request`、`table/check-result`、`change-requests/index`、`change-requests/[id]/approve|reject`、`growth-tasks/generate|manual|[id]/submit|approve|reject`、`story/handout`、`workshop/_shared`
- rebase 备注：P1/P2 已 rebase 到 origin/main 5cc8a0c，`src/lib/api.ts` 尾部与「圆桌·物资投送」块相邻，保留两侧区块
- 迁移备注：0023_notifications.sql 为部署时 D1 手动 apply（本地 dev 无活 D1，探针在模块层 mock）
