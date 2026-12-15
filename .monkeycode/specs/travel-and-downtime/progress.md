# 进度：travel-and-downtime

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标

在现有「剧情笔记 + 圆桌」架构上新增旅行遭遇与休整期活动两个叙事场景，最大化复用场景树、圆桌投送、账本、时间线、游戏时钟与通知中心，只做最小类型扩展。

## 阶段状态

- [x] P0 需求与设计：`requirements.md` + `design.md` 初稿（2026-12-15），确立「场景类型变体 + 圆桌执行 + 账本沉淀」三边界
- [x] P1 类型扩展：`src/types/story.ts` 加 `sceneType`/`travelInfo`/`downtimeInfo`/`StoryDowntimeActivity`（`taskMessageIds:string[]`）；`ObjectiveTaskPayload` 加可选 `taskCategory`；`LEDGER_SOURCE_KINDS` 与 `LedgerSourceKind` 加 `downtime`；`_shared.ts` 扩展 `normalizeScene` 透传（已验证往返）
- [x] P2 场景编辑：`SceneEditor` 加类型切换 + 旅行区块 + 休整活动列表（承担角色用 chips），新增 `onDispatchDowntime` 回调（组件不直连 API）
- [x] P3 投送桥：新增 `src/lib/storyDispatch.ts`（`dispatchDowntimeActivity`，幂等 + 部分失败隔离）；`task-assign.ts` 接收并透传 `taskCategory`；`StoryBoard.handleDispatchDowntime` 接线 + 回填 `taskMessageIds` + 成功/失败提示
- [x] P4 时间与恢复：`StoryNowBar` 休整场景下按天数「推进 N 天」，复用 `restService.advanceGameMinutes`
- [~] P5 通知与账本：已注册事件类型 `downtime_assigned`/`downtime_completed`（前后端）；**生产者接线延后到 notification-center P3**（该功能 P3 统一接事件源，避免冲突）；账本 on-complete 落账（需求 9.1）待做——需在 task payload 携带 sceneId
- [ ] P6 探针与回归：`scripts/probes/probe-travel-downtime.cjs` 数据级断言；双浏览器人工 E2E

当前：P0-P4 已实现并构建通过（`BUILD OK`，tsc 0），待 P5 收尾 + P6 探针。

## 已决策

- 旅行/休整不新建顶层实体：作为 `StoryScene.sceneType` 变体，持久化仍走 `campaign_artifacts(kind='story')`。
- 计划与执行分离：场景存「计划」（`travelInfo`/`downtimeInfo`/`plannedObjectives`），圆桌存「执行」（`check_request`/`task`），账本存「结果」。
- 投送复用既有端点：旅行检定走 `sendCheckRequest`、休整活动走 `assignObjectiveTask`（新增可选 `taskCategory`），不新增 table 端点。
- 承担角色多选：SceneEditor 内用与「前置场景」一致的 chips（`Character` 无绑定信息，直接复用 `CharacterRecipientPicker` 会显示「未绑定」产生误导）。
- 幂等判据用 `taskMessageIds:string[]`（一条活动可派给多角色）：非空即整条视为已派发、跳过。已知限制：部分失败后无法只重试失败角色（v1 接受，后续可改为 characterId→messageId 映射）。
- 通知生产者接线归属 notification-center P3（其规划 T3.x 统一 `pushNotifications` 接任务/检定等事件源），本功能只注册事件类型，避免与并行功能冲突。
- 放弃方案：为旅行/休整各建独立数据库实体与页面 —— 与既有场景树重复，违背最大化复用目标。
- 放弃方案：休整活动另起一套 messages 表 —— 复用 `task` + `taskCategory` 即可承载。

## 下一步

1. P5 收尾：休整活动完成后写 `sourceKind='downtime'` 账本条目（需求 9.1）——需在 `task-assign` payload 带上 `sceneId`，`task-complete` 据此挂账。
2. 通知生产者接线等 notification-center P3 落地后，在 `task-assign`（`downtime_assigned`）/`task-complete`（`downtime_completed`）处调用 `pushNotifications`。
3. P6：新增 `scripts/probes/probe-travel-downtime.cjs` 数据级断言；双浏览器人工 E2E。

## 验证方式

- 基线：`sh scripts/probes/run.sh`（期望末行 `ALL PROBES OK`）
- 本功能探针：`scripts/probes/probe-travel-downtime.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`
- functions 改动：`npx esbuild <file> --bundle --packages=external --format=esm --outfile=/tmp/x.mjs`

## 分支与提交

- 分支：`feature/travel-and-downtime`
- 关键提交：（本次提交：P1-P5 类型/编辑器/投送桥/时间推进/事件类型注册）
