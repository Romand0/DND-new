# progress — downtime-desk

## 阶段状态
- Phase 1（requirements）：完成（2026-12-19 用户纠偏重写：玩家声明活动、材料来自玩家数据、DM 无活动库；分期 P1-P4）
- Phase 2（design）：完成（与纠偏版 requirements 同步重写）
- 上一版实现状态：按角色入口邀请 / 流程式向导 / 剩余可用时间 / 午夜结算+通知中心 已实现并合入 main（`2331c33`）；其中「活动库 + 活动投送」部分按纠偏口径作废，P1 已拆除。
- 实现：P1 完成（验证通过）/ P2 完成（验证通过）/ P3 完成（验证通过）/ P4 未开始

## 已决策
- 休整活动 = 玩家声明场景（用户 2026-12-19 原话口径）：五类标准活动，材料来自玩家数据（EquipmentPicker 非魔法/工具分类/卷轴模板 + 自由输入）。
- 审批仅手作一类（DM 核对背包工具）；其余四类即时生效。
- 专业实践/休养为持续型计划（ongoing，无完成目标），本期专业实践无附赠；生活方式维持判定顺延至生活方式系统（P4）。
- 手作/抄卷轴从条目价格派生默认工日（price/5 取整）与每日支出（半价原料分摊），玩家可改；训练默认 10 工日/1gp 可改。
- 每日结算 → 通知中心（已实现保留）；计划第一次跨入第 2 天 → plan_request 信箱消息 + 玩家端自动弹出「继续/换活动」决策弹窗（P3 已实现）。
- 入口投送改用 RecipientPicker 批量多选（P2 已实现，带「入口已投送」badge）；收回入口保持按角色（提前结算语义）。
- downtimeActivityStore / downtime-activity 制品 / dispatches / storyDispatch 停用；文件保留待用户确认删除。
- plan_request 服务端同角色 pending 去重（409）；choice 不持久化，「换个活动」服务端撤回（downtime-revoke / plan-decision 内联），隔离/计时/条目保留，计划归档 planHistory.revoked。
- 通知事件类型新增 `downtime_plan_request`。

## P1-P3 落点速查
- 类型：`src/types/story.ts`（DowntimePlan.activityId 可选 + ongoing）；`src/types/roundTable.ts`（downtimeCraft 可选字段 + plan_request/PlanRequestPayload）。
- 引擎：`src/data/downtimeSettlement.ts`（clampProgress ongoing 不封顶；completed 排除 ongoing）；`src/lib/downtimeSettlementApply.ts`（progressText / 通用休养提示 / settleGameDays 挂钩 planRequests 尽力投递）。
- 声明 UI：`DowntimeDeclareFlow.tsx`（五类静态卡 + 价格派生 + resumePlan 直落确认步）；`PlayerDowntime.tsx`（新的活动卡 + 继续此活动携快照）。
- DM 端：`DowntimePanel.tsx`（去活动库 + fetchBoundCharacters + RecipientPicker 批量投送 handleInviteBatch）；`RoundTable.tsx` activateDowntimeCraft 去 activityId。
- 云端：`functions/api/story/downtime-plan.ts`（重写：四类声明、ongoing 强制零费用、目标型 workdayCost 1..365、目标必填校验）；`_downtime.ts`（快照去 activities + revokeIsolationPlan 助手）；`downtime-portal.ts`（activities: [] 兼容）；新端点 `table/plan-request.ts`、`table/plan-decision.ts`、`story/downtime-revoke.ts`。
- 玩家端弹窗：`DowntimePlanChoiceDialog.tsx` + `PlayerRoundTable.tsx`（pendingPlanRequests 队列自动弹出，switch 跳 /player/downtime）。
- 探针：probe-downtime-desk（67 断言：4.5 休养 ongoing + 4.6 持续型 profession 不封顶）、probe-downtime-library（14，活动库停用回归）、probe-travel-downtime（20，去投送节）、probe-downtime-portal（34）、probe-player-desk（11）。

## 下一步
- P4：生活方式维持判定（俭朴/普通/富裕/奢侈 每日支出 → 维持等级判定）顺延至生活方式系统落实，本期不实现。
- 人工验收：五类声明表单（价格派生默认值）、手作审批工具清单、批量投送框、规划弹窗排队与跳转。
- 停用文件已删除（用户 2026-12-19 确认）：downtimeActivityStore.ts、storyDispatch.ts、DeclareDialog.tsx、DowntimeCloseDialog.tsx；probe-downtime-library 含文件缺席断言防复活。

## 验证命令
- `npx tsc -p tsconfig.app.json --noEmit`（TSC_OK）
- `sh scripts/qbuild.sh`（BUILD OK）
- `QUIET=1 node scripts/probes/probe-downtime-desk.cjs`（67）、probe-downtime-library（14）、probe-travel-downtime（20）、probe-downtime-portal（34）、probe-player-desk（11）全过
- functions esbuild bundle 校验（downtime-plan/portal/notice/_downtime/revoke + table/plan-request/plan-decision）全过
