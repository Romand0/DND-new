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
- [x] P8 非休整耗时自动采集：`restService.performRest` 隔离角色长/短休入 entries（剧情层入口，`advanceTime:false` 不记）；施法审批通过后按 `castingTime` 解析分钟入 entries（`downtimeBudget.parseCastingTimeMinutes`）；战斗不记条目；DM 手动补记已实现
- [~] P9 账本与通知生产者接线：`task` payload 带 `sceneId` 已落地，`task-complete` 自动写 `downtime`/`task_complete` 日志并挂 `story_ledger_links`（场景/角色归属校验失败软跳过）；仅剩通知生产者接线待 notification-center P3

当前：P0-P8 已实现；P9 仅剩通知生产者接线。

## 已决策

- **日预算规则**：一日 24h 为预算；非休整耗时 ≤16h 记 1 工日（8h 休整工时），>16h 记 0。工日总数由 `entries` 派生，不存独立计数器；无条目天默认整天休整也记 1。
- **自动采集写入走前端剧情弧通道**：休息/施法耗时经 `downtimeIsolation.recordIsolatedTimeEntry` → `storyStore.saveArc`（DM 独占写入 + 乐观锁），后端不改 `campaign_artifacts`。
- **施法时长口径**：`parseCastingTimeMinutes` 解析「N 小时/分钟」，动作/回合/附赠级返回 0 不记；仪式按原施法时间计（+10 分钟由 DM 裁定）。
- **休整任务自动挂账**：`task-complete` 在同一 D1 batch 写 `character_logs(kind='task_complete')` + `story_ledger_links(source_kind='downtime')`；场景/角色归属校验失败时软跳过挂载，任务完成不受影响；UPDATE 抢占保证幂等不重复挂。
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

1. P9 收尾：通知生产者接线（`downtime_assigned`/`downtime_completed` 事件实际下发）待 notification-center P3。
2. 双浏览器人工 E2E：投送 → 玩家完成 → 账本出现「休整活动完成」条目；休整场景隔离角色长休后 SceneEditor 计时器条目自动增加。
3. 基线探针债：`probe-econ`/`probe-seed-query`/`probe-reaction`/`probe-wildshape`/`probe-vision-p3` 等 11 个失败为其他 spec 领域既有失败（基线 stash 对照已确认），与本功能无关，归属各功能会话处理。

## 验证方式

- 本功能探针：`QUIET=1 node scripts/probes/probe-travel-downtime.cjs`（21 passed）+ `probe-rest-service.cjs`（31 passed）
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`
- functions 改动：`npx esbuild <file> --bundle --packages=external --format=esm --outfile=/tmp/x.mjs`
- 全量基线：`sh scripts/probes/run.sh`（当前非全绿；dev server 腐化时先 `--force` 冷重启）

## 分支与提交

- 分支：`feature/travel-and-downtime`（P1-P5 已合并 `1f4afc6`；日预算+隔离已随 `aae8457` 入 main）
- 本次（P8 自动采集 + P9 自动挂账 + 探针）：分支 `feature/downtime-p8-p9`
