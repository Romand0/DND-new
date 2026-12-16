# 进度：notification-hotspot

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
通知中心之上的「热点消息」软式插入：需本人立即处理的新通知 → 设备振动 + 屏幕右侧滑出悬浮铃铛，4 秒自动缩回贴边半露，可展开并点击已读跳转；补齐决策/施法/任务/观战等即时事件源通知。

## 阶段状态
- [ ] P1 即时类事件源补齐（writer 新类型 + table 端点接线 + 探针断言）
- [ ] P2 前端热点核心（types 热点集合 + useNotificationPoll onNewItems + useNotificationHotspot）
- [ ] P3 悬浮铃铛 UI + 全局宿主挂载（HotspotBell / HotspotHost / App.tsx + 动画/安全区/降级）
- [ ] P4 验证收尾（探针 + 构建 + 人工验收清单 + docs）

当前：需求/设计已落档（2026-12-16），待开工 P1。

## 已决策
- 仅「需本人立即处理」的事件触发热点：热点集合见 design.md；普通事件只更新角标（用户 2026-12-16 确认）
- 悬浮铃铛展开后 4 秒自动缩回贴边半露，点击可重新展开（用户 2026-12-16 确认）
- 补齐即时类事件源：decision/spell/task/spectate 等 table 端点接入通知写入（用户 2026-12-16 确认）
- 振动使用 `navigator.vibrate`（与 Battleground 既有用法一致），不新增音频
- 不做遮罩层/全屏打断；铃铛为全局单例挂在 App 根层

## 下一步
1. P1：`functions/api/notifications/_writer.ts` 增补 7 个事件类型；`scripts/probes/probe-notifications.cjs` 扩展断言
2. 接线 `functions/api/table/{decision-request,decision-result,spell-request,spell-decision,task-assign,task-complete,spectate-invite}.ts` 到 `pushNotificationsQuietly`
3. P2/P3：前端 hook + 组件 + App 挂载

## 验证方式
- 基线：`sh scripts/probes/run.sh`（期望末行 `ALL PROBES OK`）
- 本功能探针：`QUIET=1 NODE_PATH=$(npm root -g) node scripts/probes/probe-notifications.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`

## 分支与提交
- 分支：`feature/notification-hotspot`
- 关键提交：spec 四件套（requirements/design/tasklist/progress）
