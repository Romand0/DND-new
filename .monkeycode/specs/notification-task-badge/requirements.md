# Requirements Document — notification-task-badge

Feature Name: notification-task-badge
Updated: 2026-12-16
Related: `notification-center`、`notification-hotspot`、`docs/roadmap/v0.9.md` V9-4

## Introduction

通知中心的任务型消息增强：当某任务类型存在未完成任务时，在对应类型筛选 chip 上显示红点，任务完成后红点消失；任务类通知行附「前往任务」按钮，按事件来源跳转到对应任务界面。

## Glossary

- **任务型通知**：`task_assigned` / `task_completed` / `downtime_assigned` / `downtime_completed` / `growth_task_assigned` / `growth_task_submitted` / `growth_task_reviewed` 共 7 类（`TASK_NOTIFICATION_EVENT_TYPES`）。
- **未完成任务（taskPending）**：以源表实时状态判定——`table_messages` 为 `pending`/`processing`，`growth_tasks` 为 `open`/`in_progress`/`review`；`answered`/`cancelled`/`done`/`rejected` 为已完成。
- **类型筛选 chip**：通知中心顶部的事件类型过滤按钮组。
- **任务界面**：目标委托/休整活动 → 圆桌（玩家 `/player/table`、DM `/table`）；成长任务 → DM `/growth-tasks`、玩家 `/player/table#hub-growth`。

## Requirements

### Requirement 1 — 任务类型 chip 红点

**User Story:** AS 用户，I want 在存在未完成任务的消息类型上看到红点，so that 我能一眼定位需要处理的任务类型。

#### Acceptance Criteria

1. WHEN 通知列表加载完成且某任务型事件类型存在 `taskPending === true` 的通知，系统 SHALL 在该类型 chip 上显示红点。
2. WHEN 该类型所有任务通知的源任务均已完成（`taskPending === false`），系统 SHALL 不显示红点。
3. WHEN 非任务型事件类型，系统 SHALL 不显示红点。
4. WHEN 用户刷新列表或重新进入页面，系统 SHALL 按源表最新状态重算红点（任务完成后红点消失）。

### Requirement 2 — 列表行任务未完成标记

**User Story:** AS 用户，I want 在任务类通知行看到未完成提示，so that 我能区分已处理与待处理任务消息。

#### Acceptance Criteria

1. WHEN 列表行是任务型通知且 `taskPending === true`，系统 SHALL 在类型标签旁显示红点。
2. WHEN 任务已完成，系统 SHALL 不显示行内红点。

### Requirement 3 — 任务类消息跳转按钮

**User Story:** AS 用户，I want 从任务类通知一键跳到任务界面，so that 我能立即处理任务。

#### Acceptance Criteria

1. WHEN 通知行是任务型消息，系统 SHALL 显示「前往任务」按钮。
2. WHEN 点击「前往任务」，系统 SHALL 先按点击通知同样规则标已读，再跳转到对应任务界面。
3. WHEN 事件为 `growth_task_*`，DM SHALL 跳到 `/growth-tasks`，玩家 SHALL 跳到 `/player/table#hub-growth`。
4. WHEN 事件为 `task_*` 或 `downtime_*`，DM SHALL 跳到 `/table`，玩家 SHALL 跳到 `/player/table`。
5. WHEN 玩家圆桌带 `#hub-growth` hash 进入且成长任务数据就绪，系统 SHALL 滚动到成长任务分区（仅执行一次）。

## Out of Scope

- 不改通知表结构与写入端；不新增迁移。
- 不改圆桌任务流的分区与状态机。
