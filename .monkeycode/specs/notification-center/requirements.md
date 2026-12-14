# Requirements Document — notification-center

Feature Name: notification-center
Updated: 2026-12-14
上游规划：`docs/roadmap/v0.9.md` V9-4（P1）
Related: `round-table-hub-ui`（信箱游标先例）、`story-management`（道具投送事件源）、`creative-workshop`（workshop_events 桥接）、`character-change-review`、`character-growth-tasks`

## Introduction

站内通知中心：把所有需要用户处理或知悉的事件统一进入通知流，Navbar 铃铛角标显示未读数，点击已读并跳转定位。通知是索引层——只存事件类型、源引用、摘要与跳转路径，消息体保持在各源表。首版仅站内铃铛；Web Push / 邮件通道顺延（roadmap P4，默认关闭）。

## Glossary

- **通知（Notification）**：一条面向具体账号的站内提醒记录，指向一个事件源条目。
- **事件源（Source）**：产生待处理事件的既有模块：圆桌消息（检定）、变更审批、成长任务、道具投送、工坊事件。
- **事件键（event_key）**：`{source_type}:{source_id}:{event_type}` 格式的确定性幂等键。
- **接收者（recipient）**：通知的目标账号（users.id），广播事件在写入时展开为具体账号。
- **触发者（actor）**：产生事件的账号；触发者与接收者相同的事件不产生通知。
- **未读（unread）**：`read_at` 为空的通知。
- **合并轮询接口**：一次响应同时返回增量通知、下一游标与未读计数的接口。
- **通知偏好（prefs）**：每账号的通知总开关 + 静音事件类型列表。

## Requirements

### Requirement 1 — 通知事件落库（写入端）

**User Story:** AS 已登录用户，I want 站内事件自动进入统一通知流，so that 我无需主动打开各页面即可发现待处理事项。

#### Acceptance Criteria

1. WHEN 事件源模块产生需要用户处理或知悉的事件，系统 SHALL 在 `notifications` 表为每个接收者各写入一行通知。
2. WHEN 同一事件键与接收者的通知已存在，系统 SHALL 保留既有行且写入操作返回成功（幂等）。
3. WHEN 写入通知，系统 SHALL 存储事件类型、事件键、源类型、源 ID、接收者、触发者、一行摘要与跳转路径；源记录体保留在源表。
4. IF 接收者与触发者为同一账号，系统 SHALL 跳过写入该通知。
5. IF 接收者已关闭通知总开关或已静音该事件类型，系统 SHALL 跳过写入该通知。

### Requirement 2 — 未读角标与合并轮询

**User Story:** AS 已登录用户，I want 铃铛角标反映未读数，so that 新事件能在我回到页面时被即时感知。

#### Acceptance Criteria

1. WHEN 用户已登录且页面处于聚焦状态，前端 SHALL 以 3 秒周期调用合并轮询接口。
2. WHEN 合并轮询接口被调用，系统 SHALL 在一次响应中返回：自游标以来的新通知、下一游标、当前未读计数。
3. WHEN 页面隐藏，前端 SHALL 将轮询周期延长至 15 秒；WHEN 连续 5 次轮询无新通知，前端 SHALL 将周期延长至 10 秒；WHEN 拉取到新通知，前端 SHALL 恢复 3 秒周期。
4. WHEN DM 抛送检定，目标玩家 SHALL 在 30 秒内看到角标出现。

### Requirement 3 — 通知中心列表

**User Story:** AS 已登录用户，I want 在一个页面浏览、过滤全部通知，so that 我可以集中处理待办与回顾历史。

#### Acceptance Criteria

1. WHEN 用户打开通知中心，系统 SHALL 按时间倒序分页返回请求者的通知。
2. WHEN 用户选择事件类型过滤或仅看未读，系统 SHALL 按条件返回子集。
3. WHEN 用户切换团组上下文，系统 SHALL 按当前团组过滤通知列表。

### Requirement 4 — 已读状态

**User Story:** AS 已登录用户，I want 已读状态跨设备一致，so that 多端使用时角标与列表保持同步。

#### Acceptance Criteria

1. WHEN 用户点击单条通知，系统 SHALL 将该条 `read_at` 置为当前时间戳。
2. WHEN 用户点击全部已读，系统 SHALL 将请求者全部未读通知的 `read_at` 批量置为当前时间戳。
3. WHEN 任一设备完成已读操作，其他设备 SHALL 在下一次轮询中获得一致的未读计数。

### Requirement 5 — 跳转定位

**User Story:** AS 已登录用户，I want 点击通知直达对应条目，so that 我可以立即处理该事件。

#### Acceptance Criteria

1. WHEN 用户点击通知，前端 SHALL 导航至该通知记录的跳转路径。
2. WHEN 跳转路径对应的页面支持定位条目，前端 SHALL 携带源 ID 参数定位。

### Requirement 6 — 权限与裁剪

**User Story:** AS 站点管理员，I want 通知读写严格限定在请求者本人范围，so that 账号间数据隔离。

#### Acceptance Criteria

1. WHEN 通知读取、已读、偏好请求到达，系统 SHALL 校验 JWT 并将结果限定为请求者本人的通知。
2. WHEN 未登录请求到达，系统 SHALL 返回 401。
3. WHEN 写入通知，系统 SHALL 为每行写入具体接收者账号 ID。

### Requirement 7 — 事件源接入

**User Story:** AS 跑团用户，I want 各业务动作自动产生通知，so that 协作双方及时获知进展。

#### Acceptance Criteria

1. WHEN DM 抛送检定请求，系统 SHALL 通知目标玩家。
2. WHEN 检定结果回填，系统 SHALL 通知发起 DM。
3. WHEN 玩家提交变更审批，系统 SHALL 通知团组 DM；WHEN DM 完成审批，系统 SHALL 通知提交玩家。
4. WHEN 成长任务被指派、玩家提交选择、DM 完成审核，系统 SHALL 分别通知对端账号。
5. WHEN 道具被投送，系统 SHALL 通知目标玩家。
6. WHEN 工坊事件产生，系统 SHALL 按事件接收者语义展开写入通知（提交→DM、审核结果→提案玩家）。

### Requirement 8 — 通知偏好

**User Story:** AS 已登录用户，I want 配置通知总开关与分类静音，so that 我可以控制提醒噪音。

#### Acceptance Criteria

1. WHEN 用户更新偏好，系统 SHALL 保存通知总开关与静音事件类型列表。
2. WHILE 通知总开关为关闭状态，系统 SHALL 跳过写入该账号的新通知；已有通知保留可查看、可已读。

## 不做（Boundary）

- Web Push、邮件、短信、第三方 IM 通道（P4 顺延）
- 通知偏好设置矩阵（首版仅总开关 + 分类静音）
- 实时推送（维持轮询；DO 推送另立项）
- 通知保留/清理策略（数据量控制顺延）
