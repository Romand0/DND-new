# 进度：notification-task-badge

## 目标
通知中心任务型消息：未完成时类型 chip 与行内显示红点、完成后消失；任务类消息附「前往任务」按钮按来源跳转任务界面。

## 阶段状态
- [x] P1 后端 taskPending 派生（_taskState + 列表接口 + 探针）
- [x] P2 前端红点与跳转按钮（types + Notifications + PlayerRoundTable hash）
- [x] P3 验证与合并推送

当前：已完成并验证，待合并推送。

## 已决策
- 红点位置：类型筛选 chip 上（用户 2026-12-16 确认）
- 任务型范围：task_* + downtime_* + growth_task_* 共 7 类（用户确认）
- 未完成判定：源表实时状态（table_messages pending/processing；growth_tasks open/in_progress/review）（用户确认）
- 跳转策略：按事件来源分流——目标委托/休整活动走圆桌（玩家 /player/table、DM /table）；成长任务 DM /growth-tasks、玩家 /player/table#hub-growth（用户确认）
- 红点聚合走未过滤扫描集一次请求（limit 200），不改服务端筛选语义、不加轮询

## 下一步
无。合并 main 并推送后收尾。

## 验证方式
- 本功能探针：`QUIET=1 NODE_PATH=$(npm root -g) node scripts/probes/probe-notifications.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`

## 分支与提交
- 分支：`feature/notification-task-badge`
