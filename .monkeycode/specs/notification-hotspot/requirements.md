# Requirements Document — notification-hotspot

Feature Name: notification-hotspot
Updated: 2026-12-16
Related: `notification-center`（requirements.md / design.md）、`docs/roadmap/v0.9.md` V9-4

## Introduction

通知中心的「热点消息」软式插入：对需要本人立即处理的事件（DM 要求立即完成的检定/掷骰、决策裁定、施法申报、指派任务、成长任务审核等），在收到新通知时通过设备振动 + 从屏幕侧边滑出一个悬浮铃铛按钮提示。悬浮铃铛约数秒后自动缩回屏幕边缘，只露出半个铃铛与未读角标；点击跳转到对应条目并标已读。不主动弹出全屏弹窗，不打断用户当前操作。

## Glossary

- **热点消息（Hotspot）**：需要接收者本人立即处理的新通知，类型集合见事件类型表 `HOTSPOT_EVENT_TYPES`。
- **悬浮铃铛（HotspotBell）**：屏幕右侧滑出的可点击按钮，带事件类型图标与摘要；自动缩回后贴边半露。
- **立即处理事件**：进入 `HOTSPOT_EVENT_TYPES` 的通知类型，包括检定请求、校验结果回传（对 DM）、决策请求/结果、施法请求/结果、任务指派/完成、成长任务指派/提交/审核、变更审批提交/审核、道具投送、休整活动指派/完成、工坊提案/审核。
- **轮询周期**：沿用 `useNotificationPoll` 的 3s/15s/10s 退避模型。
- **未读通知**：`readAt == null` 的通知项。

## Requirements

### Requirement 1 — 热点事件判定

**User Story:** AS 已登录用户，I want 只有需要我立即处理的新通知触发悬浮铃铛与振动，so that 提醒集中且不干扰。

#### Acceptance Criteria

1. WHEN 轮询拉取到新的未读通知，系统 SHALL 按 `HOTSPOT_EVENT_TYPES` 集合判断该通知是否为热点消息。
2. WHEN 通知类型属于热点集合，系统 SHALL 触发热点提示。
3. WHEN 通知类型不属于热点集合，系统 SHALL 仅更新未读角标，不触发振动与悬浮铃铛。
4. WHEN 同一通知 id 已触发过热点提示，系统 SHALL 不重复触发（按会话内已提示 id 去重）。
5. WHEN 首次加载页面已有未读通知，系统 SHALL 以轮询建立游标为基线，只对基线之后的新通知触发热点提示。

### Requirement 2 — 振动反馈

**User Story:** AS 用户，I want 收到热点消息时设备轻振，so that 我无需盯屏也能察觉。

#### Acceptance Criteria

1. WHEN 热点消息触发且浏览器支持 `navigator.vibrate`，系统 SHALL 调用 `navigator.vibrate` 产生短暂振动（不超过 200ms）。
2. WHEN 同一批轮询收到多条热点消息，系统 SHALL 合并为一次振动。
3. WHEN 浏览器不支持振动 API，系统 SHALL 静默跳过振动并继续显示悬浮铃铛。

### Requirement 3 — 悬浮铃铛滑出与自动缩回

**User Story:** AS 用户，I want 铃铛从屏幕侧边滑出后自动缩回贴边，so that 我能感知提醒且不被遮挡。

#### Acceptance Criteria

1. WHEN 热点消息触发，系统 SHALL 从屏幕右侧滑出一个悬浮铃铛按钮，显示热点类型图标与摘要文本。
2. WHEN 悬浮铃铛滑出后 4 秒内未被点击或悬停，系统 SHALL 将其缩回屏幕边缘，仅露出半个铃铛与未读角标。
3. WHEN 用户点击贴边半露的铃铛，系统 SHALL 重新展开悬浮铃铛。
4. WHILE 悬浮铃铛展开且用户悬停或聚焦在其上，系统 SHALL 暂停自动缩回计时。
5. WHEN 连续多条热点消息在展开期间到达，系统 SHALL 更新展示为最新一条并重置自动缩回计时。
6. WHEN 同时在多处挂载悬浮铃铛，系统 SHALL 仅渲染一个实例（单例）。

### Requirement 4 — 点击交互与已读

**User Story:** AS 用户，I want 点击悬浮铃铛直达对应条目并标已读，so that 我能立即处理热点事件。

#### Acceptance Criteria

1. WHEN 用户点击展开状态的悬浮铃铛，系统 SHALL 调用已读接口将对应通知标为已读。
2. WHEN 已读成功，系统 SHALL 导航到该通知的 `link`。
3. WHEN 已读接口失败，系统 SHALL 仍执行导航，并在控制台记录错误。
4. WHEN 用户点击悬浮铃铛上的关闭按钮，系统 SHALL 收起悬浮铃铛且不标已读。

### Requirement 5 — 移动端安全区与可访问性

**User Story:** AS 移动端用户，I want 悬浮铃铛避开系统安全区并支持键盘操作，so that 操作可达且不遮挡关键内容。

#### Acceptance Criteria

1. WHEN 页面运行在支持 `env(safe-area-inset-right)` 的移动浏览器中，系统 SHALL 为悬浮铃铛预留右侧安全区。
2. WHEN 悬浮铃铛展开，系统 SHALL 提供可聚焦的按钮元素与 `aria-label`。
3. WHEN 页面路由切换到通知中心页或登录页外，系统 SHALL 保持悬浮铃铛挂载状态（全局单例）。

### Requirement 6 — 即时类事件源补齐

**User Story:** AS 跑团用户，I want 检定、决策、施法申报、任务指派/完成这些即时类事件都产生通知，so that 热点消息覆盖所有需本人立即处理的动作。

#### Acceptance Criteria

1. WHEN DM 发起检定请求、校验结果回传、DM 裁定决策请求、DM 回填施法结果、DM 指派任务、玩家标记任务完成，系统 SHALL 分别写入对应事件类型的通知（`check_result` / `decision_request` / `decision_result` / `spell_request` / `spell_result` / `task_assigned` / `task_completed`）。
2. WHEN 写入即时类事件通知，系统 SHALL 沿用 `pushNotificationsQuietly` 幂等 + 自我抑制 + 偏好过滤语义。
3. WHEN 事件源为 `task` 且 payload 带 `taskCategory='downtime'`，系统 SHALL 使用 `downtime_assigned`；当 `task_result` 对应原始任务为 `downtime`，系统 SHALL 使用 `downtime_completed`。
4. WHEN 通知事件类型新增，系统 SHALL 同步更新前后端枚举与中文标签。

## 不做（Boundary）

- Web Push、邮件、短信、第三方 IM 通道
- 全屏弹窗或强制跳转打断当前操作
- 自定义振动模式/声音（声音可后续加）
