# Requirements Document — 旅行遭遇与休整期活动

## Introduction

本文档定义两个跨会话的桌面角色扮演场景的软件需求：**旅行遭遇（Travel Encounter）**与**休整期活动（Downtime Activity）**。两个场景复用现有两套基础设施：剧情笔记（剧情线 / 章节 / 场景 / 当前帷幕 / 账本 / 道具 / 时间线）与圆桌（table_messages 信箱 / 检定与任务投送 / 通知中心 / 游戏时钟）。

本功能不新建独立的顶层领域实体。旅行遭遇与休整期活动在数据层是 `StoryScene` 的场景类型变体，在执行层通过圆桌的检定与任务投送完成玩家交互，在记录层通过剧情账本与通知中心沉淀结果。

## Glossary

- **StoryScene（场景）**：剧情笔记中的最小叙事单元，属于某个 `StoryChapter`，携带地点、在场角色、讲述片段、DM 私记、计划目标、计划奖励。
- **SceneType（场景类型）**：场景的分类标签，取值 `standard`、`travel`、`downtime`。缺省 `standard`。
- **Travel Encounter（旅行遭遇）**：一次旅行途中的事件，包含导航 / 生存 / 察觉检定、环境危害、随机或指定战斗遭遇。
- **Downtime Activity（休整活动）**：冒险之间的休整期内，玩家为角色选择的长期活动，例如制作、训练、研究、社交、休养。
- **Round Table（圆桌）**：DM 与玩家的实时交互面板，基于 `table_messages` 投送检定请求与任务，玩家在玩家圆桌答复。
- **Check（检定）**：一次性掷骰请求，消息类型 `check_request` / `check_result`。
- **Objective Task（目标委托）**：长驻可完成的任务，消息类型 `task` / `task_result`。
- **Notification Center（通知中心）**：站内通知索引层，通过 `pushNotifications` 落库，按事件类型与偏好过滤。
- **Ledger（账本）**：剧情笔记的战役经济与经验记录，条目按 `sourceKind` 分类。
- **Game Clock（游戏时钟）**：全站共享的游戏内时间，支持按分钟推进。
- **DM（地下城主）**：团组管理角色，拥有站点管理员权限。
- **Player（玩家）**：团组成员角色，拥有绑定角色卡。

## Requirements

### Requirement 1 — 场景类型

**User Story:** AS DM, I want to classify a scene as travel, encounter, or downtime, so that the scene editor and reviewers present the relevant fields.

#### Acceptance Criteria

1. The system SHALL store an optional scene type field on every `StoryScene` with values `standard`, `travel`, `encounter`, `downtime`.
2. WHEN a scene lacks a scene type field, the system SHALL treat the scene as `standard`.
3. WHEN the DM selects a scene type, the scene editor SHALL show the fields belonging to the selected type.
4. The system SHALL preserve all existing scene fields when the DM changes the scene type.

### Requirement 2 — 旅行遭遇规划

**User Story:** AS DM, I want to plan a travel leg and its encounters as a scene, so that the party travel and its events are recorded in the story.

#### Acceptance Criteria

1. WHEN the DM creates a scene of type `travel`, the scene editor SHALL show travel fields comprising origin location, destination location, travel days, and travel pace.
2. The system SHALL store travel fields inside the scene record.
3. WHEN the DM adds an encounter objective to a travel scene, the system SHALL list the encounter objective under the scene planned objectives.
4. The system SHALL allow a travel scene to reference one combat record through the existing scene combat reference field.

### Requirement 3 — 旅行检定与危害

**User Story:** AS DM, I want to dispatch travel checks and hazards to the party from the round table, so that players resolve travel events with their characters.

#### Acceptance Criteria

1. WHILE the current scene is a travel scene, the DM SHALL dispatch group ability checks through the round table task tab.
2. WHEN the DM dispatches a travel check, the system SHALL create a `check_request` message for each selected character.
3. WHEN a player answers a travel check, the system SHALL record a `check_result` message and SHALL link the result to the current scene ledger.
4. IF a travel check requires a saving throw, the system SHALL dispatch the saving throw through the same check pipeline.

### Requirement 4 — 旅行战斗遭遇

**User Story:** AS DM, I want to run a travel combat encounter, so that combat that starts during travel is pushed to the party.

#### Acceptance Criteria

1. WHEN a travel encounter becomes combat, the DM SHALL push the active combat to the party through the existing battle push feature.
2. The system SHALL reuse the existing spectate room invite flow for travel combat pushes.
3. WHEN the DM links a travel scene to a combat record, the system SHALL store the combat record reference on the scene.

### Requirement 5 — 旅行奖励与账本

**User Story:** AS DM, I want travel rewards to enter the ledger, so that the review reconciles travel outcomes.

#### Acceptance Criteria

1. WHEN a travel scene completes, the system SHALL compute a settlement summary from the scene ledger entries.
2. The system SHALL reuse the existing ledger source kinds for travel rewards.
3. WHEN the DM distributes a travel reward, the system SHALL write the reward through the existing equipment, treasure, or currency distribution path.

### Requirement 6 — 休整期规划

**User Story:** AS DM, I want to open a downtime scene and plan its length and activities, so that the party downtime is organized in one place.

#### Acceptance Criteria

1. WHEN the DM creates a scene of type `downtime`, the scene editor SHALL show downtime fields comprising downtime days and a list of planned activities.
2. The system SHALL store each planned activity with a label, assigned characters, day cost, optional check kind, optional DC, and optional reward note.
3. The system SHALL allow the DM to edit and remove planned activities before dispatch.

### Requirement 7 — 休整活动投送

**User Story:** AS DM, I want to dispatch downtime activities to selected characters, so that each player knows the activity for that character.

#### Acceptance Criteria

1. WHEN the DM dispatches a downtime activity, the system SHALL create an objective task message for each selected character.
2. The system SHALL tag dispatched downtime tasks with a downtime task category in the task payload.
3. The system SHALL reuse the multi-recipient selection in the round table task tab for downtime dispatch.
4. WHEN a player completes a downtime activity, the system SHALL record a `task_result` message.

### Requirement 8 — 休整时间与恢复

**User Story:** AS DM, I want downtime to advance game time and apply rests, so that character resources recover consistently.

#### Acceptance Criteria

1. WHEN downtime begins, the system SHALL advance the game clock by the downtime day count.
2. The system SHALL reuse the existing long rest settlement for resource recovery during downtime.
3. WHEN a downtime activity grants a benefit that depends on days, the system SHALL compute the benefit from the downtime day count.

### Requirement 9 — 休整结果落账

**User Story:** AS DM, I want downtime outcomes recorded and notified, so that players and the review see results.

#### Acceptance Criteria

1. WHEN a downtime activity completes, the system SHALL write a ledger entry with the downtime category for the activity outcome.
2. WHEN a downtime activity completes, the system SHALL send a notification to the affected player account through the notification center.
3. The system SHALL exclude the acting account from self-notifications according to the notification writer self-suppression rule.

### Requirement 10 — 玩家视图

**User Story:** AS Player, I want to view travel and downtime content and respond to dispatched tasks, so that my character participates.

#### Acceptance Criteria

1. The system SHALL render travel and downtime scenes in the player story view.
2. The system SHALL render dispatched travel checks and downtime tasks in the player round table task flow.
3. WHEN a player opens a travel or downtime scene, the system SHALL show the scene public snippets and SHALL hide DM private notes.

### Requirement 11 — 回顾与时间线

**User Story:** AS DM, I want travel and downtime events in the campaign review, so that the timeline is complete.

#### Acceptance Criteria

1. The system SHALL include downtime ledger entries in the campaign timeline.
2. The system SHALL allow the review filters to select the downtime category.
3. WHEN the DM exports the review, the system SHALL include travel and downtime entries in the Markdown export.

### Requirement 12 — 向后兼容

**User Story:** AS maintainer, I want existing scenes and messages to keep working, so that the change is safe.

#### Acceptance Criteria

1. WHEN the system loads a scene without the new optional fields, the system SHALL render the scene as a standard scene.
2. WHEN the system loads a task message without a task category, the system SHALL treat the task category as objective.
3. The system SHALL keep existing check and task message schemas backward compatible by adding optional fields.
