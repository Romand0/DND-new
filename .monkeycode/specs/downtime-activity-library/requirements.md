# Requirements Document — 休整活动库（downtime-activity-library）

Feature Name: downtime-activity-library
Updated: 2026-12-17
上游规格：`travel-and-downtime`（隔离态 / 日预算 / 结算引擎）、`downtime-portal`（玩家声明 / 计划 / 休养效果）。

## Introduction

把休整活动从「剧情场景 → downtimeInfo → activities」中拆出，建为独立的 DM 侧活动库；活动不再挂在任何场景上，也不受场景类型、入口开关所在场景或「现在」游标限制。DM 可在任意时刻向承担角色投送任务、收回任务并重新投送；休整期的运行态（入口开关、休整天数、角色隔离态与计划、投送记录）改为团组单例制品独立存储。玩家侧投影、声明、休养效果三端点改读活动库与运行态。

## Glossary

- **Activity Library（活动库）**：独立于剧情场景的活动定义集合（kind / 目标 / 每日支出 / 检定 / 承担角色 / 占用天数）。
- **Runtime State（运行态）**：团组单例的休整期状态——入口开关、休整天数、角色隔离态与计划、按活动记录的投送消息 id。
- **Dispatch（投送）**：把活动库中的一条活动按承担角色派发为圆桌任务（taskCategory=downtime）。
- **Recall（收回）**：撤回该活动已派发的待处理任务，并清除投送记录，使其可重新投送。

## Requirements

### Requirement 1 — 独立活动库
1. 系统 SHALL 以团组制品 `downtime-activity` 存储活动定义列表，字段与既有 `StoryDowntimeActivity` 一致（不含 `taskMessageIds`）。
2. 活动 SHALL 不再依赖任何剧情场景、场景类型、`portalOpen` 或 `story-now` 游标。
3. 系统 SHALL 提供活动的新增、编辑、删除与承担角色勾选。

### Requirement 2 — 运行态独立存储
1. 系统 SHALL 以团组单例制品 `downtime-state` 存储 `portalOpen`、`days`、`isolations`、`dispatches`、`updatedAt`。
2. 声明计划、休养效果、推进天结算 SHALL 仅读写运行态，不再 patch 剧情弧。
3. 既有数据 SHALL 可迁移：旧场景 `downtimeInfo` 中的 `activities` / `portalOpen` / `days` / `isolations` 在首次加载时迁入活动库与运行态。

### Requirement 3 — 随时投送与收回
1. DM SHALL 可在任意页面（圆桌休整期面板）对活动库中任意活动执行投送，不受场景与入口开关限制。
2. 投送 SHALL 按承担角色逐个生成 `taskCategory=downtime` 委托任务，并记录 `activityId → messageIds` 到运行态 `dispatches`。
3. DM SHALL 可收回已投送活动：撤回其待处理任务并清除该活动的投送记录。
4. 收回后活动 SHALL 可重新投送（不再存在「taskMessageIds 非空即永久跳过」的幂等锁）。
5. 投送任务详情 SHALL 由活动自身字段生成，不引用场景标题。

### Requirement 4 — 玩家端投影与声明
1. `GET /api/story/downtime-portal` SHALL 仅读活动库与运行态：返回 `portalOpen`、`days`、活动公开字段、绑定角色的计划与历史。
2. `POST /api/story/downtime-plan` SHALL 校验运行态 `portalOpen` 与活动库中的活动及承担名单，写入运行态隔离态。
3. `POST /api/story/downtime-recuperate` SHALL 从运行态定位计划并回写运行态。
4. 手作审批通过后的计划激活 SHALL 写入运行态，不再校验场景类型。

### Requirement 5 — 结算与隔离态
1. `applyDowntimeAdvance(days)` SHALL 以运行态隔离态为唯一来源，推进计时器与逐日结算，并保存运行态。
2. 休养检定的活动提示 SHALL 从活动库按 `activityId` 查找。
3. 隔离角色集合与非休整耗时采集 SHALL 读写运行态，不再依赖当前场景类型。
4. 关闭入口裁定 SHALL 在运行态上完成。

### Requirement 6 — UI 解耦
1. `SceneEditor` SHALL 移除休整活动配置、入口开关与隔离态编辑区块。
2. `StoryProjector` SHALL 移除手边休整投送/入口开关面板。
3. 圆桌「休整期」面板 SHALL 升级为活动库与运行态管理面板（不依赖当前场景）。
4. 玩家「休整期」页 SHALL 适配不含场景标题的新投影。

## Resolved Decisions

1. 活动库与运行态分别用 `downtime-activity`（列表）与 `downtime-state`（单例）制品，同步沿用 `artifactSync` 本地优先范式。
2. 后端在无运行态记录时回落读取旧场景 `downtimeInfo`，保证迁移前旧数据仍可用。
3. 投送收回的失败明细逐项返回；收回即清除该活动投送记录，允许整体重投。
4. 休整类任务完成账本：无场景时仅写角色日志，不写剧情账本索引（无场景可挂）。
