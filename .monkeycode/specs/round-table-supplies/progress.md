# 进度：round-table-supplies

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标

把玩家获得货币与装备的三条渠道接入圆桌：商店自助购买（玩家端）、宝藏只读投送（DM 分配入库保持唯一写入端）、装备定向投送（DM 直写 + 通知）。复用 `TableRing` 投递目标区与 `table_messages` 信箱底座。

## 阶段状态

- [x] P0 需求与设计：`requirements.md` + `design.md` 初稿完成（2026-12-14），三项关键决策已确认
- [ ] P1 商店数据层：`migrations/0023_shops.sql` + `src/types/shop.ts` + `functions/api/shops/`（CRUD/status）+ DM `ShopComposer` / 玩家 `ShopCard`
- [ ] P2 自助购买：`functions/api/shops/[id]/purchase.ts`（服务端校验 + 原子落库 + 乐观锁）+ 购买日志 + 探针
- [ ] P3 宝藏只读投送：`functions/api/table/treasure-handout.ts` + `SupplyMessageCard`（treasure 只读）+ `TreasureHandoutPicker`
- [ ] P4 装备定向投送：`functions/api/table/equipment-deliver.ts` + `EquipmentDeliverPicker` + `TableRing` deliverable 扩展 + 玩家通知卡
- [ ] P5 圆桌接线与回归：`RoundTable` / `PlayerRoundTable` 分区接入、`src/lib/api.ts`、`src/types/roundTable.ts` 扩展、消息类型回归、构建与探针

当前：P0 完成（规格待评审），P1 未启动。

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

## 下一步

1. 评审 `requirements.md` / `design.md`，确认商店模板二期口径与库存字段是否首期即纳入。
2. P1 起：新建 `migrations/0023_shops.sql`、`src/types/shop.ts`、`functions/api/shops/index.ts` 与 `[id].ts`。
3. 服务端货币换算 / 装备实例构造抽到 `functions/api/shops/_shared.ts`，与 `src/data/characterStore.ts:563` 口径对齐。

## 验证方式

- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`
- functions 打包校验：对新增 `functions/**/*.ts` 逐个 `esbuild --bundle --packages=external`，见 `.monkeycode/MEMORY.md`「改 functions/ 后必须 --bundle 校验」
- 本功能探针：`scripts/probes/probe-supplies.cjs`（数据级：购买扣款/写背包、并发幂等、装备投送生成通知、宝藏快照解耦）
- 回归：`round-table-checks` / `character-growth-tasks` 相关探针不回归

## 分支与提交

- 分支：`feature/round-table-supplies`
- 关键提交：待创建
