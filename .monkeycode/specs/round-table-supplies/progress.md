# 进度：round-table-supplies

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标

把玩家获得货币与装备的三条渠道接入圆桌：商店自助购买（玩家端）、宝藏只读投送（DM 分配入库保持唯一写入端）、装备定向投送（DM 直写 + 通知）。复用 `TableRing` 投递目标区与 `table_messages` 信箱底座。

## 阶段状态

- [x] P0 需求与设计：`requirements.md` + `design.md` 初稿完成（2026-12-14），三项关键决策已确认
- [x] P1 商店数据层：`migrations/0023_shops.sql` + `src/types/shop.ts` + `functions/api/shops/`（CRUD/status）+ DM `ShopComposer` / 玩家 `ShopCard`
- [x] P2 自助购买：`functions/api/shops/[id]/purchase.ts`（服务端校验 + 原子落库 + 乐观锁）+ 购买日志
- [x] P3 宝藏只读投送：`functions/api/table/treasure-handout.ts` + `SupplyMessageCard`（treasure 只读）+ `TreasureHandoutPicker`
- [x] P4 装备定向投送：`functions/api/table/equipment-deliver.ts` + `EquipmentDeliverPicker` + `TableRing` deliverable 扩展 + 玩家通知卡
- [x] P5 圆桌接线与回归：`RoundTable` / `PlayerRoundTable` 分区接入、`src/lib/api.ts`、`src/types/roundTable.ts` 扩展
- [x] P6 数据级探针：`scripts/probes/probe-supplies.cjs` 12 项（定价换算前后端+characterStore 一致、实例构造/childId 唯一/源快照不变、商店投影与快照冻结、损坏 items 容错、货币换算与扣款 pp 保留）；变异测试（ep 改 50）确认断言非空
- [x] P7 商店商品选择重构：抽受控 `EquipmentFilterBar`（`EquipmentPicker` 复用），新增 `ShopItemPicker` 多选选择器（按分类/子分类批量全选 + 单条点选，排除虚拟条目：生成器/卷轴泛条目/具体卷轴），`ShopComposer` 从「搜索下拉单条添加」改为调用选择器批量加入（保留已加条目定价）
- [x] P8 任务投送（检定归入任务）：`TableRing` 用单个「任务」定向投送物替代独立「检定」+禁用占位「任务」；DM「发起任务」区分页签 检定/目标委托；新增 `type=task`（`taskKind=objective`）+ `type=task_result` 消息与端点 `table/task-assign`、`table/task-complete`（镜像 check-result 原子批+幂等）；DM/玩家任务 hub 统一「任务」分区；待办判定改看「状态 + 是否收到回执」修复 outbox 状态滞后

当前：P1-P12 全部完成，tsc + build 全绿（P6 探针不变）。

- [x] P9 圆桌投送改分页（用户 2026-12-15）：圆桌页 5 个 DM 投送功能（发起任务 / 战斗投送 / 装备投送 / 宝藏投送 / 商店管理）从「堆叠可折叠区」改为「共用上方 `TableRing` 玩家选择面板的分页面板」：顶部 `RT_TABS` 分页条 + 单一内容区，5 个面板常驻挂载用 `hidden` 切显隐（保留各自内部状态）；顶部 `JumpCard` 点击由「展开+滚动」改为 `goTab()` 切换分页；座位投送（任务/装备）与全桌投放（宝藏/商店）也统一落到对应分页；移除 `CollapsibleSection` 包裹与 5 个 open 状态，错误/提示条上移到面板顶部全局显示。右列「任务流」历史分区保持 `CollapsibleSection` 不变。

- [x] P10 圆桌细节（用户 2026-12-15）：① 宝藏投送成功后 `navigate` 到 `/inventory/treasures/:id/distribute`，把「只读广播 → 分配入库」串成一条链路；② `TableRing` 新增可选 `onSeatDoubleClick`，DM 双击座位头像（非 armed/非只读）跳转 `/characters/:id` 角色详情；③ `SyncButton` 展示范围收敛为白名单（`Layout.SHOW_SYNC_BUTTON_PATHS`：`/`、`/c/:campaignId/home`、`/characters`、`/characters/:id`），并从 `CharacterInventory` 移除内联 `<SyncButton />`。规则已写入 `.monkeycode/MEMORY.md`。

- [x] P11 批量接收者选择推广（用户 2026-12-15）：把战斗投送的多选接收者框抽成通用 `RecipientPicker`（`Set<id>` + 搜索/全选/清空 + 复选列表，选项载荷 `{id,primary,secondary,badge?,disabled?,searchText?}`）。`SpectateRecipientPicker` 改为薄封装（按玩家），新增 `CharacterRecipientPicker`（按已绑定角色）。装备投送 `EquipmentDeliverPicker` 由单目标改为多选接收角色（逐个调用 `/table/equipment-deliver`，座位投送以 `presetToken` 递增把目标追加进集合，可多次拖拽累积）；发起任务表单 `RoundTable` 把 `charId` 换成 `taskCharIds: Set<string>`，检定/目标委托都逐个派发给所选角色（`CharacterRecipientPicker` + 全选/清空），座位点选保留单目标语义（批量走面板多选框）。tsc + build 全绿。

- [x] P12 DM 任务流分区（用户 2026-12-15）：右列「任务流」从单一混合列表拆成两组明显分区——**组 A 我的待办**（DM 需主动处理的入站事项）与**组 B 玩家任务追踪**（DM 已发出、等玩家答复/完成的任务）。顶部双徽标分别显示 `待办 dmTodoTotal` / `追踪 trackingPending`。组 A 收纳：待我裁定（决策点）、待审批施法、**角色变更待审批**（新，`/change-requests` pending 计数 + 跳 `/characters`）、**任务待跟进**（新，已发出任务超 1 小时无响应，派生自 `pendingTaskItems` 时间戳，可跳到追踪组催办/撤回）、待审成长任务，以及裁定记录 / 施法记录两个历史折叠区。组 B 收纳：任务·待答复（检定 + 目标委托，hint 标注超时数量）、任务记录。

  DM 待办场景设计（当前实现 / 规划）：
  1. 待我裁定：玩家回合中途提交的决策请求（批准 / 驳回 + 理由）— 已实现。
  2. 待审批施法：玩家战斗外施法申报（批准 / 驳回 + 扣费）— 已实现。
  3. 角色卡变更待审批：玩家提交整卡变更，DM 字段级采纳 / 驳回 — 已实现（计数 + 跳转，明细在 `ChangeRequestPanel`）。
  4. 待审成长任务：玩家升级抉择待 DM 确认 — 已实现。
  5. 任务待跟进：已发出任务超 1 小时仍无玩家响应，提示催办或撤回 — 已实现（派生）。
  6. 待分配宝藏（规划）：宝藏广播后未完成入库分配 → 待办；需比对 distribution 记录与宝藏内容，后续接入。
  7. 战斗投送进行中（改判：不入 DM 待办，归战斗面 / 通知系统）：战斗场景状态（进行中战局数、房间列表）只在战斗分页内容（`BattlePushPanel`）内呈现，不再把实时计数溢出到非战斗界面——已移除「战斗投送」JumpCard 的「N 场进行中」副标题与徽标、以及 battle 分页签上的房间数角标。跨场景的「战斗/战局」提醒应走通知中心（`NotificationEventType` 目前无战斗事件类型，后续按需新增），不塞进圆桌任务流。

## 已决策

- 交易落库：专用购买 API 直写玩家自己绑定角色。服务端校验归属/在售/定价/余额后原子写入；通用角色写权限仍只给 DM。理由：满足「直接入库」体验，同时把写入端收口到服务端。
- 商店来源：装备库子集 + DM 定价（`ShopItem.equipmentSnapshot` 冻结 + `ShopItem.price` 为结算权威），后续再抽象商店模板（武器店/魔药店）。
- 装备投送：DM 直写目标角色背包 + 生成一条 `type=supply / supplyKind=equipment` 圆桌通知（可回溯），写入端唯一在 DM。
- 装备投送入口：支持两种等价入口——拖拽到座位、发起面板选择装备+角色后直接投送，共用同一 `equipment-deliver` 端点（用户 2026-12-14 明确要求面板路径）。
- 商店库存：首期不追踪库存（`stock` 恒 `null`，不限量），仅预留字段；库存与商店模板留待二期。
- 宝藏投送：只读快照广播全桌；分配入库仍走 DM 端 `TreasureDistribute`（现状双轨，本功能不新增玩家领取写入）。
- 投送粒度：商店/宝藏=全桌投放（广播已绑定玩家），装备=定向投送（座位选择）。
- 消息模型：复用 `table_messages`，新增 `type=supply` 携带 `supplyKind`；不新建消息表。
- 放弃方案：把宝藏做成可领取（玩家确认入库）——会与 DM 分配形成两套写入，违背既有约束。
- 放弃方案：玩家端交易走 DM 审批落卡——与「自发购买直接入库」需求不符。
- 商店选取：按分类/子分类批量全选 + 单条点选组合成商店模板（用户偏好），筛选 UI 抽 `EquipmentFilterBar` 受控组件供 `EquipmentPicker` 与新 `ShopItemPicker` 共用，选项从条目动态派生（`equipmentTaxonomy.ts`）避免硬编码漂移；`ShopItemPicker` 排除无法用 equipmentId 落库的虚拟条目（生成器/卷轴泛条目/具体卷轴）。
- 任务与检定关系（用户 2026-12-15）：检定是任务的一类。在投送入口/信息架构层把检定收进「任务」伞下（`TableRing` 单一「任务」投送物、hub 统一「任务」分区），数据层保留各自 payload（`check_request`/`check_result` 不动，新增 `task`/`task_result` 承载目标委托），用 `taskKind` 判别，避免把掷骰语义与长驻目标语义混到一张表。
- 目标委托生命周期：`pending`（已派发）→ `answered`（玩家标记完成，写 `task_result` 回 DM）/ `cancelled`（DM 撤回，复用 `/table/cancel`）。与 check-result 同构：`env.DB.batch` UPDATE 抢占 + INSERT 回执。
- 成长任务（`growth-tasks` 子系统）保持独立分区，未并入「任务」hub（Phase B 候选）。
- 装备投送面板复用 `EquipmentPicker`（用户 2026-12-15）：面板不再自建搜索下拉，改为弹 `EquipmentPicker` 挑选条目，统一用装备库三层筛选；给 `EquipmentPicker` 新增可选 `filterSelectable` 仅约束可选列表（不影响筛选条选项），投送侧传入排除生成器与卷轴的谓词（这两类无法用 `equipmentId` 落库，与 `ShopItemPicker` 口径一致）。投送仍以 `equipmentId` + 数量提交，与商店创建同构。

## 下一步

1. 上线前置：D1 手动 apply `migrations/0023_shops.sql`（否则 `/shops` 相关端点全 500）。任务投送复用 `table_messages`，无需新迁移。
2. 手动 E2E（双浏览器）：建店→开放→购买→背包/货币/通知一致；余额不足与商店关闭报错；宝藏只读无领取入口；装备拖座位与面板入口等价；**任务投送**：DM 拖「任务」到座位 → 分页签发起检定/目标委托 → 玩家收到并答复/标记完成 → DM 侧待办转记录。
3. 二期候选：商店模板（武器店/魔药店）、库存追踪（`ShopItem.stock` 已预留）、玩家端商店分页；成长任务并入「任务」hub（Phase B）。

## 验证方式

- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`
- functions 打包校验：对新增 `functions/**/*.ts` 逐个 `esbuild --bundle --packages=external`
- 本功能探针：`NODE_PATH=$(npm root -g) BASE_URL=http://localhost:5174 node scripts/probes/probe-supplies.cjs`（12 项，纯函数层；SQL 原子批/乐观锁/广播条数需 wrangler pages dev 实测）
- 回归：`round-table-checks` / `character-growth-tasks` / `probe-table-spell-api.cjs` 相关探针不回归

## 分支与提交

- 分支：`feature/round-table-supplies-impl`、`feature/round-table-supplies-probe`（均已合并 main）
- 关键提交：`4cd5115` 后端端点与类型、`a7142f7` 前端 UI、`7d41924` 合并、`0accf51` 探针+共享定价、`b813ff4` 合并
