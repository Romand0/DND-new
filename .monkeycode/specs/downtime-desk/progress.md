# progress — downtime-desk

## 阶段状态
- Phase 1（requirements）：完成（3 个口径已确认，见 Resolved Decisions）
- Phase 2（design）：完成
- 实现：完成（前端 + 后端 + 探针全部通过）
- 验证：tsc OK / qbuild OK / functions esbuild bundle OK / 探针 6 个全过（travel 22、library 16、portal 34、desk 63、story-graph 18、player-desk 11）
- 待办：合并 main 并推送；人工验收 UI（向导分步 / 桌面实时刷新）；确认后删除无引用遗留组件（DeclareDialog.tsx / DowntimeCloseDialog.tsx）

## 已决策
- 前一方向（downtime-activity-library 的全局 portalOpen + 手动推进天）被取代；活动库制品与结算引擎沿用。
- 入口 = 按角色邀请（`invitations: Record<characterId, DowntimeInvitation>`），DM 在 DowntimePanel 投送/收回。
- 天编号：`timerDays` = 已结算天数，ongoing 日 = `timerDays + 1`（声明当天即第 1 天）。
- 消息中心 = 站内通知中心（notifications 铃铛）；新事件类型 `downtime_settled` / `downtime_recalled`（`downtime_assigned` 沿用）。
- 剩余可用时间口径 `min(距当日24时, 960−当日已记非休整)` 下限 0，展示「X 时 X 分」；0:00 时预算上限先到（=960）。
- 手动「推进 N 天（休整）」按钮移除；StoryNowBar 固定「1 天」按钮走 `advanceGameMinutes(1440)`，跨午夜由 restService 挂钩自动结算。
- 跨午夜次数按推进前时刻 + 分钟数推算；负数（回拨）与 `gameTimeStore.set` 直设不触发。
- 收回入口 = 提前结算（settlePlanDay 判定当日计入与否）→ 计划 revoked/completed 归档 planHistory → 隔离释放（保留 planHistory）→ 删邀请 → `downtime_recalled` 通知。
- 「继续以前的活动」= planHistory revoked 计划延续 `continueProgress`（钳制 0..costDays），声明仍重置 timerDays/entries。
- 通知写入失败不阻断结算落账（pushNoticesBestEffort 吞错）；玩家仅可为本角色投递通知，DM 任意。
- 结算通知逐人逐日一条（R4.2/R4.3），link `/player/table`。

## 下一步
- （合并后）人工验收：玩家向导 4 步流、桌面卡片 30s 实时刷新、DM 面板投送/收回。
- 用户确认后删除 DeclareDialog.tsx / DowntimeCloseDialog.tsx（规则禁止自行删文件）。

## 验证命令
- `npx tsc -p tsconfig.app.json --noEmit`
- `sh scripts/qbuild.sh`
- 探针：`QUIET=1 node scripts/probes/probe-downtime-desk.cjs`（新增 63 断言）
- 适配过的旧探针：probe-travel-downtime（日编号 timerDays+1）、probe-downtime-library（邀请 API + 旧 portalOpen 迁移断言）、probe-player-desk（downtimeInvites 主题）
- functions bundle：`npx esbuild functions/api/story/downtime-notice.ts --bundle --platform=neutral --format=esm --outfile=/tmp/x.js`（portal/plan/recuperate 同理）
