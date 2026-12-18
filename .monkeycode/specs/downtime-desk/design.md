# Design — downtime-desk（玩家声明活动 + 按角色入口 + 每日自动结算）

Updated: 2026-12-19
对应 requirements.md（2026-12-19 纠偏版）。上游引擎沿用：downtimeBudget（16h/工日）、downtimeSettlement（settlePlanDay(s)）、downtimeIsolation、restService 午夜挂钩、planHistory/continueProgress。

## 架构总览

```
玩家声明（无活动库）                        DM 侧
┌────────────────────────────┐      ┌──────────────────────────────┐
│ PlayerDowntime             │      │ DowntimePanel                │
│  ├─ 五类活动入口（静态列表）│      │  ├─ 入口批量投送（Character-  │
│  ├─ DowntimeDeclareFlow    │      │  │   RecipientPicker 多选）    │
│  │   ├─ crafting:          │      │  ├─ 按角色收回（提前结算）    │
│  │   │   EquipmentPicker   │      │  └─ 计划进度总览              │
│  │   │   (非魔法) / 自由文本│      │  手作审批（RoundTable 决策卡）│
│  │   ├─ scrollScribing:    │      │   + 背包工具清单              │
│  │   │   EquipmentPicker   │      └──────────────────────────────┘
│  │   ├─ training: 工具分类/ │               │
│  │   │   语言手动 + 工日/支出│              │ approve
│  │   ├─ profession/休养: 纯确认             ▼
│  │   └─ 以前的活动/延续声明 │      activateDowntimeCraft（运行态激活）
│  └─ 实时剩余可用时间       │
└────────────────────────────┘
        │ declareDowntimePlan / declareDowntimeCraft
        ▼
functions/api/story/downtime-plan.ts（校验邀请 + 声明字段，不查活动库）
```

## 数据模型变化

### DowntimePlan（types/story.ts）
- `activityId` 改可选（保留字段做旧数据兼容；新声明不写或写合成 id `declared-<kind>`）。
- 新增 `ongoing?: boolean`：持续型计划（profession/recuperation）为 true。
- 完成语义：`settlePlanDay` 的 completed 判定改为 `!plan.ongoing && progress >= workdayCost`（ongoing 永不自动完成，结束只来自收回/换活动）。

### 删除的依赖
- `downtimeActivityStore`、`downtime-activity` 制品、`runtime.dispatches`、`dispatchDowntimeActivity/recallDowntimeActivity`：停用（文件保留待用户确认删除）。休养检定提示不再查活动库，改通用文案「可在圆桌发起检定」。
- 旧数据兼容：旧计划快照自含 targetText/workdayCost 等，无库仍可结算与完成；迁移 `ensureMigrated` 只迁 isolations/portal→invitations/dispatches，不再 import 活动。

## P1 声明模型重构

### 前端声明表单（DowntimeDeclareFlow 改造）
- 步骤 1「选活动类型」→ 五个静态入口（图标+说明），无活动列表。
- 步骤 3 目标声明按类型分支：
  - crafting: `EquipmentPicker` + `filterSelectable={i => i.magicCategory !== '魔法物品'}`；或「自由输入」切换（targetText 手填 + 工日/支出必填）。
  - scrollScribing: `EquipmentPicker`（filterSelectable 限定卷轴类条目）。
  - training: 目标语言 = 纯文本输入；目标工具 = EquipmentPicker（filterSelectable 分类=工具）或手动输入。
  - profession / recuperation: 无步骤 3，直接到确认。
- 价格派生（picked item price.amount 按 gp 折算）：
  ```
  workdayCost = max(1, Math.ceil(priceGp / 5))
  dailyCostGp = max(0, Math.round((priceGp / 2) / workdayCost))
  ```
  玩家可在步骤 4 修改两值（引擎不改，仍是逐日扣费）。
- 步骤 2/4 沿用（选角色、确认耗时支出 + continueProgress 延续勾选）。

### 后端 downtime-plan.ts
- 校验：邀请存在（不变）→ kind ∈ 五类 → 目标型必填 workdayCost≥1 与 targetText；crafting 走 decision_request（不变）；profession/recuperation 置 `ongoing: true`（忽略传入 workdayCost/dailyCostGp）。
- 投影 downtime-portal.ts：`activities` 字段保留返回（兼容旧客户端）但玩家页改用静态类型列表，不再读。

### 手作审批展示背包工具（RoundTable 决策卡）
- decision_request(downtime_craft) 渲染处增加：`characterStore.get(payload.characterId).equipment.filter(e => (e.category ?? '') === '工具')` 清单（名称×数量；背包实例读 `eq.childId ?? eq.id` 一致律）。DM 端 characterStore 已含团组全部角色，无新端点。

### DowntimePanel 瘦身
- 删活动库区块（新建/编辑/承担角色/投送/收回），保留：入口区块（P2 改批量框）、计划进度总览、刷新。
- dispatches 展示与 storyDispatch 引用一并移除。

## P2 入口投送批量选择框
- 入口区块顶部嵌入 `CharacterRecipientPicker`（复用 RoundTable 发起检定的同一组件；需要 BoundCharacterInfo — DowntimePanel 的 characters 从 characterStore 取，缺绑定信息时以 `boundUserName` 缺省「未绑定」构造）。
- 「批量投送入口」按钮：对选中且未投送的角色逐个 `setInvitation` + `pushDowntimeNotices(downtime_assigned)`；已投送角色在选择框中 badge 标注并可勾选跳过。
- 收回入口保持按角色行内按钮（提前结算是单角色语义）。

## P3 第 2 天规划任务（立即弹出通道）

### 信箱消息
- 新消息类型 `plan_request`（types/roundTable.ts + functions/api/table/_shared.ts 同步登记）：payload `{characterId, characterName, planSnapshot: {kind, targetText, progressWorkdays, workdayCost, timerDays}, askedAt}`，status pending → answered。
- 新端点 `POST /api/table/plan-request`（DM 权限）：按角色绑定账号写消息（settleGameDays 在 DM 端执行，由 DM 账号创建）。
- 新端点 `POST /api/table/plan-decision`（登录玩家，限本人绑定角色）：`{messageId, choice: 'continue'|'switch'}`。continue → 消息 answered；switch → 消息 answered + 运行态撤回该角色进行中计划（progress 入 planHistory.revoked、plan 清空、隔离保留），复用 `downtimePortalApi` 通道。

### 结算挂钩（settleGameDays）
- 对每个 active 且非 ongoing 的计划：`settledBefore === 0`（第 1 天结算）且结算后未完成 → 生成 plan_request（`planHistory` 无该计划记录）。失败吞错不阻断结算（同通知策略）。

### 玩家端自动弹出（PlayerRoundTable）
- inbox 轮询已有；新增：`messages.filter(type === 'plan_request' && status === 'pending')` 非空且当前无其他强制弹窗 → 打开 `DowntimePlanChoiceDialog`（一次一个，按 createdAt 排队）。
- 弹窗内容：角色名 / 计划摘要（第 N 天、进度、每日支出）/ 两按钮。继续 → POST continue → refresh；换一项 → POST switch → 关弹窗 + `navigate('/player/downtime')`（声明页就绪）。
- 答复过的 plan_request 显示在信箱已答区（简单卡片，无操作）。

## 正确性性质

1. 持续型计划永不因 progress 达标自动完成；唯一终止路径 = 收回入口 / 换活动 / 玩家撤回。
2. 第 2 天规划任务每计划至多一条：以 `settledBefore === 0` + 结算后未完成为闸。
3. 价格派生只产默认值，玩家可改；引擎只认最终 plan 字段。
4. plan_request 状态机与既有消息一致（消息不可变，仅 status/replyMessageId 回填）。
5. 声明校验只依赖邀请 + 声明字段；删除活动库后旧计划（快照自含）结算行为不变。

## 测试策略

- 探针（数据级）：持续型计划不自动完成；价格派生纯函数边界（0 价 → 1 工日 0 支出）；声明校验（无活动库、五类分支）；plan_request 生成闸（settledBefore=0 且未完成）；switch 撤回入 planHistory。
- 人工验收：五类声明表单交互、审批工具清单、批量投送框、规划弹窗排队与跳转（UI 链不维护长探针）。
- 既有探针适配：probe-downtime-library（去活动库断言）、probe-downtime-desk（ongoing 语义 + plan_request）、probe-travel-downtime（不受影响）。
