# 进度：notification-hotspot

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
通知中心之上的「热点消息」软式插入：需本人立即处理的新通知 → 设备振动 + 屏幕右侧滑出悬浮铃铛，4 秒自动缩回贴边半露，可展开并点击已读跳转；补齐决策/施法/任务/观战等即时事件源通知。

## 阶段状态
- [x] P1 即时类事件源补齐（writer 新类型 + table 端点接线 + 探针断言）
- [x] P2 前端热点核心（types 热点集合 + useNotificationPoll onNewItems + useNotificationHotspot）
- [x] P3 悬浮铃铛 UI + 全局宿主挂载（HotspotBell + NotificationBell 集成 + 动画/安全区/降级）
- [x] P4 验证收尾（探针 + 构建通过；人工验收清单待用户执行）

当前：P1–P4 开发与自动验证完成（2026-12-16），待合并推送 main。

## 已决策
- 仅「需本人立即处理」的事件触发热点：热点集合见 design.md；普通事件只更新角标（用户 2026-12-16 确认）
- 悬浮铃铛展开后 4 秒自动缩回贴边半露，点击可重新展开（用户 2026-12-16 确认）
- 补齐即时类事件源：decision/spell/task/spectate 等 table 端点接入通知写入（用户 2026-12-16 确认）
- 振动使用 `navigator.vibrate`（与 Battleground 既有用法一致），不新增音频
- 不做遮罩层/全屏打断
- 决策更新：热点宿主并入 `NotificationBell`（Navbar 双端唯一轮询实例）而非独立 App 根层 HotspotHost，避免铃铛与热点双实例双轮询；未登录 return null 即全局隐藏（2026-12-16）
- 轮询 `onNewItems` 仅在游标基线建立后的真增量触发；首载历史未读只进角标，弹热点（防开屏轰炸）
- 热点去重走会话级 shownIds Set（StrictMode 双挂载/游标回退重放安全）；同批次多热点合并一次振动

## 下一步
1. 合并 `feature/notification-hotspot` 入 main（--no-ff），main 上构建验证后推送
2. 人工验收：振动、滑出、4s 缩回、贴边点击展开、点击已读跳转、多条合并顶替、hover 暂停、关闭不标已读、reduced-motion 降级
3. roadmap V9-4 备注热点延伸交付情况

## 验证方式
- 基线：`sh scripts/probes/run.sh`（期望末行 `ALL PROBES OK`）
- 本功能探针：`QUIET=1 NODE_PATH=$(npm root -g) node scripts/probes/probe-notifications.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`

## 分支与提交
- 分支：`feature/notification-hotspot`
- 关键提交：spec 四件套（requirements/design/tasklist/progress）
