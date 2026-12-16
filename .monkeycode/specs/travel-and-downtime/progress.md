# 进度：travel-and-downtime

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标

在现有「剧情笔记 + 圆桌」架构上新增旅行遭遇与休整期活动两个叙事场景。休整期按标准规则建模：一日 24h 内累计做足 8h 记 1 工日，期间明确的非休整活动占用合计 ≤16h；部分角色休整时进入**角色级隔离态**，持有独立计时器，团队战斗/长短休/遭遇不计入其计时。

## 阶段状态

- [x] P0 需求与设计（2026-12-15 修订为日预算 + 角色隔离模型）
- [x] P1 类型扩展：`sceneType`/`travelInfo`/`downtimeInfo`、`StoryDowntimeActivity`、`LedgerSourceKind` + `downtime`、`ObjectiveTaskPayload.taskCategory`；后端 `normalizeScene` 透传
- [x] P2 场景编辑：类型切换 + 旅行区块 + 活动列表（承担角色 chips + 投送回调）
- [x] P3 投送桥：`src/lib/storyDispatch.ts`（幂等 + 失败隔离）+ `task-assign` 透传 `taskCategory` + `StoryBoard` 接线与 `taskMessageIds` 回填
- [x] P4 时间推进：`StoryNowBar` 休整场景按天推进（复用 `advanceGameMinutes`）
- [x] P5（部分）事件类型注册 `downtime_assigned`/`downtime_completed`（前后端）；账本 `downtime` 类别与回顾标签
- [x] P6 日预算引擎：`src/data/downtimeBudget.ts`（16h 门槛 / 派生工日 / 独立计时器）；边界探针断言 OK
- [x] P7 角色级隔离态：`StoryDowntimeInfo.isolations` + 后端归一化（探针断言 OK）；`downtimeIsolation` 助手；`restService` 默认目标排除隔离角色；`SceneEditor` 隔离/计时器/非休整耗时 UI
- [~] P8 非休整耗时自动采集：长/短休、小时级施法结算自动入 entries；战斗不记条目；DM 手动补记已实现
- [~] P9 账本与通知生产者接线：待 notification-center P3 落地，及 `task` payload 带 `sceneId` 后 `task-complete` 落账

当前：P0-P7 已实现；最新改动（日预算+隔离）未提交。

## 已决策

- **日预算规则**：一日 24h 为预算；非休整耗时 ≤16h 记 1 工日（8h 休整工时），>16h 记 0。工日总数由 `entries` 派生，不存独立计数器。
- **隔离作用域为角色**（非玩家账号）：同账号其他角色不受影响。
- **通知不受隔离影响**：隔离角色仍正常接收通知（大量通知跨场景）。
- **战斗耗时忽略不计**：由 DM 决定隔离角色是否参战；战斗本身不加非休整耗时。
- 小时级动作（战斗外施法等）有相应时长数据时计入非休整耗时（`spell_hourly`）。
- 旅行/休整不新建顶层实体：作为 `StoryScene` 变体，存 `campaign_artifacts(kind='story')`。
- 计划与执行分离：场景存计划，圆桌存执行（`check_request`/`task`），账本存结果。
- 投送复用既有端点（`sendCheckRequest`/`assignObjectiveTask`），不新增 table 端点。
- 承担角色多选用 chips（`Character` 无绑定信息）。
- 幂等判据 `taskMessageIds:string[]` 非空即跳过（已知限制：部分失败无法只重试失败角色）。
- 通知生产者接线归属 notification-center P3，避免并行冲突。
- 放弃方案：为旅行/休整各建独立实体与页面；休整另起消息表。

## 下一步

1. P8：在 `restService.performRest`（隔离角色）、小时级施法结算处自动写入 `entries`；明确战斗不加条目。
2. P9：`task` payload 带 `sceneId`，`task-complete` 写 `sourceKind='downtime'` 账本条目；待 notification-center P3 接线通知。
3. P6 探针补齐：`scripts/probes/probe-travel-downtime.cjs` 覆盖日预算/隔离/投送幂等；双浏览器人工 E2E。

## 验证方式

- 基线：`sh scripts/probes/run.sh`（期望末行 `ALL PROBES OK`）
- 本功能探针：`scripts/probes/probe-travel-downtime.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`
- functions 改动：`npx esbuild <file> --bundle --packages=external --format=esm --outfile=/tmp/x.mjs`
- 已手工断言：`downtimeBudget`（960→1 / 961→0 / timer）；`normalizeArc` 隔离条目往返。

## 分支与提交

- 分支：`feature/travel-and-downtime`（P1-P5 已合并 `1f4afc6` 并推送 main）
- 本次（日预算+隔离模型）：待提交
