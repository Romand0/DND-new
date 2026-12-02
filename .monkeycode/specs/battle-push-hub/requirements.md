# Requirements Document

## Introduction

将 DM 的「战斗投送」从混合的检定投送面板中拆出，作为独立的当前战局管理入口。战斗投送只维护每名玩家的当前战局，不展示历史投送记录；快速投送默认覆盖所选玩家的当前战局，并保留按玩家筛选的能力。

## Glossary

- **当前战局**：一名玩家当前被投送到的唯一战斗房间。每名玩家同时只处于一场战斗，其名下角色共享该战局。
- **战斗投送**：DM 将某一场战斗记录设置为一名或多名玩家当前战局的操作。
- **检定投送**：DM 向玩家发起属性、技能或豁免检定的请求，与战斗投送相互独立。
- **战斗投送管理**：展示全团绑定玩家、其角色与当前战局，并提供投送、切换与结束操作的界面。

## Requirements

### Requirement 1 — 入口分离

**User Story:** AS DM, I want 战斗投送与检定投送使用独立入口, so that 两类操作互不干扰。

#### Acceptance Criteria

1. WHEN DM 打开圆桌页，系统 SHALL 分别提供「发起检定」与「战斗投送」入口。
2. WHEN DM 展开检定入口，系统 SHALL 只展示检定目标、类型、DC、可见性与附言字段。
3. WHEN DM 展开战斗投送入口，系统 SHALL 展示战斗投送管理面板。

### Requirement 2 — 当前战局管理

**User Story:** AS DM, I want 查看并管理各玩家的当前战局, so that 我能在同一处掌握全团战斗状态。

#### Acceptance Criteria

1. WHEN 战斗投送管理面板加载，系统 SHALL 展示本团所有绑定角色卡的玩家及其角色名。
2. WHEN 玩家已有当前战局，系统 SHALL 在该玩家条目展示当前战斗标题。
3. WHEN 玩家没有当前战局，系统 SHALL 将该玩家标记为未投送。
4. WHEN DM 结束某场战斗投送，系统 SHALL 清除该房间全部接收玩家的当前战局。
5. WHEN 房间内不再有接收玩家，系统 SHALL 从当前战局列表移除该房间。

### Requirement 3 — 快速投送与筛选

**User Story:** AS DM, I want 从战斗记录快捷投送并可按玩家筛选, so that 常见场景一键完成、特殊场景仍能精确控制。

#### Acceptance Criteria

1. WHEN DM 在任意未结算战斗记录上点击投送，系统 SHALL 打开投送弹窗。
2. WHEN 投送弹窗打开，系统 SHALL 默认选中本团全部绑定玩家。
3. WHEN DM 取消选中部分玩家，系统 SHALL 只覆盖被选中玩家的当前战局。
4. WHEN DM 确认投送，系统 SHALL 把所选玩家的当前战局覆盖为本次战斗。
5. WHEN 投送完成，系统 SHALL 返回实际接收玩家数量。

### Requirement 4 — 弱化历史记录

**User Story:** AS DM, I want 战斗投送只突出当前状态, so that 过往投送不会干扰判断。

#### Acceptance Criteria

1. WHEN 玩家被投送到新战斗，系统 SHALL 只保留该玩家的最新当前战局。
2. WHEN 战斗投送管理面板展示数据，系统 SHALL 只展示当前有效战局，不展示投送历史列表。
3. WHEN 旧版逐条观战邀请存在，系统 SHALL 不将其作为当前战局来源。

### Requirement 5 — 玩家当前战局

**User Story:** AS 玩家, I want 只看到自己当前的战斗, so that 不需要翻找历史投送。

#### Acceptance Criteria

1. WHEN 玩家当前有战局，系统 SHALL 在玩家圆桌展示进入当前战斗的入口。
2. WHEN 玩家没有当前战局，系统 SHALL 不展示战斗入口。
3. WHEN DM 将玩家切换到另一场战斗，系统 SHALL 让玩家下一次轮询后只看到新的当前战局。
