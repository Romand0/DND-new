# Requirements Document — 休整期入口（玩家侧声明与计划结算）

Feature Name: downtime-portal
Updated: 2026-12-17
上游规格：`travel-and-downtime`（P0-P9 已实现：场景类型 / 日预算引擎 / 角色隔离态 / 非休整耗时采集 / 投送与账本）。本文档在其上新增**玩家侧交互层**：DM 开关控制的休整期入口、玩家声明当日计划、24 时结算与进度卡片、DM 关闭裁定。

## Introduction

条件是否适宜开展休整期活动由 DM 判定，因此 DM 控制玩家侧「休整期入口」的开启与关闭。玩家进入入口后，从 DM 预置的活动列表中择取一项作为**当日计划**；计划设定必须精确到最小实现（例如「制造一件板甲」「抄录『卜筮术』卷轴」）。声明当日计划后角色即进入计时，每 24 小时结算一次，判定当日是否使进度 +1 工日。休整期界面以卡片展示每个计划的活动类型、目标、进度条、剩余天数与每日支出。DM 关闭休整期活动时，根据实际情况裁定是否把当日进度计入。

## Glossary

- **Downtime Portal（休整期入口）**：玩家侧的休整活动入口界面，由 DM 的场景级开关控制可见性与可用性。
- **Portal Switch（入口开关）**：DM 在休整场景上设置的布尔开关，控制玩家入口的开放状态。
- **Daily Plan（当日计划）**：一名角色对一项休整活动的当日声明，含活动类型、精确目标、预计工日；声明后进入计时。
- **Plan Progress（计划进度）**：某角色某计划已累计的工日数，由逐日结算派生累加。
- **Activity Kind（活动类型）**：五种取值 `crafting`（手作）、`profession`（专业实践）、`recuperation`（休养）、`training`（训练）、`scrollScribing`（抄录卷轴）。
- **Minimal Implementation（最小实现）**：计划目标的精确表述——制造指定一件物品、抄录指定一张卷轴、训练指定一项语言/工具，泛称无效。
- **Daily Cost（每日支出）**：某活动每日结算时从角色货币扣除的费用（如手作原料费、抄录成本），以 gp 计；可为 0。
- **Approval（审批）**：DM 对需要判定的声明（手作）的通过/驳回流程，复用圆桌裁定消息通道。
- **Lifestyle（生活方式）**：俭朴 / 舒适 / 富裕的生活维持档位；本期未实现系统化建模，专业实践的效果仅做声明与工日记录。
- **Isolation（隔离态）**：沿用上游规格的角色级隔离态；声明当日计划的角色自动进入隔离态并持有独立计时器。

## Requirements

### Requirement 1 — DM 入口开关

**User Story:** AS DM, I want a scene-level switch that opens or closes the downtime portal, so that players only declare plans when the DM judges conditions suitable.

#### Acceptance Criteria

1. The system SHALL store an optional portal switch on every downtime scene, defaulting to closed.
2. WHEN the portal switch is open for the current downtime scene, the player side SHALL show the downtime portal entry.
3. WHILE the portal switch is closed, the player side SHALL hide the downtime portal entry and SHALL reject plan declarations.
4. WHEN the DM toggles the portal switch, the change SHALL take effect on the player side after the next portal refresh.

### Requirement 2 — 活动类型模型

**User Story:** AS DM, I want downtime activities classified into five kinds with per-kind target shapes, so that plan declarations are precise to the minimal implementation.

#### Acceptance Criteria

1. The system SHALL store an activity kind on every downtime activity with values `crafting`, `profession`, `recuperation`, `training`, `scrollScribing`.
2. The system SHALL store a precise target expression on every activity, where a crafting or scroll-scribing target resolves to a concrete equipment-library item, a training target resolves to a named tool or language, and a profession or recuperation target accepts a free-text description.
3. The system SHALL store an optional daily cost in gold pieces on every activity, defaulting to zero.
4. WHEN the DM configures a downtime activity, the scene editor SHALL present the target selector matching the activity kind.

### Requirement 3 — 当日计划声明

**User Story:** AS Player, I want to declare one activity from the portal as my character's daily plan, so that my character starts accumulating downtime progress.

#### Acceptance Criteria

1. WHILE the portal is open, the player SHALL declare at most one daily plan per character at a time.
2. WHEN a player declares a daily plan, the system SHALL put that character into the downtime isolation state and start the independent downtime timer for the character.
3. WHEN a player declares a daily plan, the system SHALL initialize the plan progress to zero credited workdays.
4. The system SHALL record the declaration time of every daily plan.

### Requirement 4 — 手作声明与审批

**User Story:** AS Player, I want to declare a crafting plan targeting a non-magical item, so that the DM can judge tool ownership before the plan starts.

#### Acceptance Criteria

1. WHEN a player picks a crafting target, the system SHALL offer the equipment picker restricted to non-magical items and SHALL accept a free-text item name as an alternative.
2. WHEN a player submits a crafting declaration, the system SHALL create an approval request addressed to the campaign DM.
3. WHILE an approval request is pending, the plan SHALL stay inactive and the character SHALL NOT enter isolation.
4. WHEN the DM opens the crafting approval, the system SHALL display the declaring character's tool-category inventory items alongside the declaration.
5. WHEN the DM approves a crafting declaration, the plan SHALL activate and the character SHALL enter isolation with the timer started.
6. IF the DM rejects a crafting declaration, the system SHALL keep the character out of isolation and SHALL record the rejection reason.
7. WHEN a crafting plan bound to an equipment-library item completes, the system SHALL grant one equipment instance of the target item to the character's inventory through the existing equipment grant path.
8. WHEN a crafting plan declared as free text completes, the system SHALL record the completion as a downtime ledger entry and SHALL leave the physical grant to the DM.

### Requirement 5 — 训练产出

**User Story:** AS Player, I want to train a new language or tool proficiency, so that my character gains the corresponding proficiency entry on completion.

#### Acceptance Criteria

1. WHEN a player picks a training target, the system SHALL offer tool selection through the equipment picker tool category and SHALL accept free text for both tools and languages.
2. WHEN a training plan reaches its workday cost, the system SHALL append the trained tool or language to the character's matching proficiency list by exact name.
3. IF the character already owns a proficiency entry with the same name, the system SHALL skip the duplicate append and SHALL mark the plan completed.

### Requirement 6 — 抄录卷轴产出

**User Story:** AS Player, I want to scribe a spell scroll chosen from the equipment picker, so that the finished scroll enters my character's inventory on completion.

#### Acceptance Criteria

1. WHEN a player picks a scroll-scribing target, the system SHALL offer spell scroll selection through the equipment picker scroll entries.
2. WHEN a scroll-scribing plan reaches its workday cost, the system SHALL create one scroll equipment instance in the character's inventory through the existing equipment grant path.
3. The system SHALL record the scribing completion as a downtime ledger entry.

### Requirement 7 — 休养检定触发

**User Story:** AS Player, I want recuperation to trigger its check automatically every three credited workdays, so that my character resolves recovery effects on schedule.

#### Acceptance Criteria

1. WHEN a recuperation plan accumulates three credited workdays, the system SHALL dispatch the activity-configured check to the declaring character.
2. WHEN the recuperation check resolves, the system SHALL offer the character one status instance drawn from the recovery-blocking status roster.
3. The system SHALL maintain the recovery-blocking status roster from status definitions whose effects declare that they impede hit point recovery.
4. WHEN the player selects a status instance from the roster intersection with the character's active statuses, the system SHALL end that status instance automatically and SHALL write a downtime ledger entry recording the removal.
5. The system SHALL resolve the effect selection without DM approval.
6. The system SHALL reset the recuperation trigger counter after each dispatch so that the next trigger requires another three credited workdays.
7. The system SHALL defer saving-throw advantage against disease and poison to a future rules addition and SHALL NOT model it in this phase.

### Requirement 8 — 专业实践与生活方式分期

**User Story:** AS Player, I want to declare a profession practice, so that the DM can judge whether my practice sustains my lifestyle.

#### Acceptance Criteria

1. The system SHALL accept a profession declaration as a pure statement with a free-text target and SHALL attach no automatic effects.
2. The system SHALL accumulate credited workdays for a profession plan like every other activity kind.
3. The system SHALL defer lifestyle-sustaining judgement to the future lifestyle system and SHALL NOT model lifestyle tiers in this phase.

### Requirement 9 — 每日支出

**User Story:** AS Player, I want daily costs displayed and deducted per settlement, so that my plan's economics are transparent.

#### Acceptance Criteria

1. WHILE a plan is active with a daily cost above zero, the plan card SHALL display the daily cost in gold pieces.
2. WHEN a day settles for an active plan, the system SHALL deduct the daily cost from the character's gold currency through the existing currency path and SHALL write a downtime ledger entry for the deduction.
3. IF the character's gold currency cannot cover the daily cost, the system SHALL credit zero workdays for that day and SHALL notify the DM of the shortfall.

### Requirement 10 — 结算触发与进度判定

**User Story:** AS DM, I want day advancement to settle every active plan automatically, so that progress follows the shared downtime clock without manual bookkeeping.

#### Acceptance Criteria

1. WHEN the DM advances the downtime scene by one day, the system SHALL settle every active plan of isolated characters once.
2. WHEN a settled day's non-downtime hours do not exceed 16 hours, the system SHALL credit one workday to the active plan.
3. WHEN a settled day's non-downtime hours exceed 16 hours, the system SHALL credit zero workdays to the active plan.
4. The system SHALL derive the settled day's non-downtime hours from the character's recorded day entries.
5. The system SHALL stop crediting workdays once a plan's progress reaches its workday cost.

### Requirement 11 — 计划卡片

**User Story:** AS Player, I want a card per active plan showing type, target, progress, remaining days, and daily cost, so that I can track my downtime at a glance.

#### Acceptance Criteria

1. The system SHALL render one card per active plan with the activity kind label, the precise target text, a progress bar of credited workdays against the workday cost, the remaining workday count, and the daily cost when above zero.
2. WHEN a plan completes, the card SHALL show a completed state instead of a progress bar.
3. WHEN a plan is pending approval, the card SHALL show a pending state.

### Requirement 12 — DM 关闭与当日进度裁定

**User Story:** AS DM, I want to decide whether the current day counts when I close the downtime portal or revoke a plan, so that partial days settle fairly.

#### Acceptance Criteria

1. WHEN the DM closes the portal or revokes a character's plan, the system SHALL present a settlement dialog for that plan with the current day's eligibility computed from recorded day entries.
2. WHEN the DM confirms the dialog with the current day counted, the system SHALL settle the current day once before deactivating the plan.
3. WHEN the DM confirms the dialog with the current day excluded, the system SHALL deactivate the plan without crediting the current day.
4. WHEN a plan is deactivated with progress below its workday cost, the system SHALL keep the accumulated progress recorded for a future redeclaration.
5. WHEN a plan is deactivated, the system SHALL revoke the declaring character's isolation state.

### Requirement 13 — 向后兼容

**User Story:** AS maintainer, I want existing downtime scenes to keep working, so that the portal layer is additive.

#### Acceptance Criteria

1. WHEN the system loads a downtime activity without a kind field, the system SHALL treat the kind as `crafting` with a free-text target.
2. WHEN the system loads a downtime scene without the portal switch, the system SHALL treat the portal as closed.
3. The system SHALL keep upstream isolation, budget, and ledger behavior unchanged.

## Resolved Decisions

1. 每日支出币种固定为 gp。
2. 休养效果 = 自动终止一项「妨碍恢复生命值」状态（名单取自状态库中声明了妨碍恢复效应的定义），玩家自助选择，无需 DM 批准；疾病/毒素豁免优势入规划待定。
3. 手作产出按声明方式分流：EquipmentPicker 绑定装备库条目 → 完成自动发放实例落库；纯文本声明 → 落账本条目，DM 手动发放。
