# 圆桌·物资投送 技术设计

Feature Name: round-table-supplies
Updated: 2026-12-14
关联需求：`.monkeycode/specs/round-table-supplies/requirements.md`
关联底座：`.monkeycode/specs/round-table-checks/design.md`（信箱）、`.monkeycode/specs/round-table-hub-ui/design.md`（三区布局）

## Description

物资投送把「玩家获得货币与装备」的三条渠道接入圆桌，复用已交付的 `TableRing` 投递目标区与 `table_messages` 信箱底座：

- **交易入口（商店）**：DM 用「装备库子集 + DM 定价」组成商店，`open` 后全桌玩家可自助购买。购买是玩家自助写入自己绑定角色的唯一合法路径，由服务端专用购买端点收口校验与落库。
- **宝藏投送**：DM 把 `Treasure` 只读快照作为 `type=supply / supplyKind=treasure` 消息投放全桌，玩家查阅；入库分配仍走既有 DM 端 `TreasureDistribute`，写入端唯一在 DM。
- **装备投送**：DM 定向把装备写入指定角色背包，同时生成 `type=supply / supplyKind=equipment` 通知消息。

三类形态的投送粒度不同：商店与宝藏是**全桌投放**（广播给团组已绑定玩家），装备是**定向投送**（单个角色，复用座位选择）。

投送入口：装备投送同时支持「拖拽到座位」与「发起面板选择装备 + 角色」两种入口，二者等价，最终调用同一 `equipment-deliver` 端点；商店与宝藏只经发起面板投放，不参与座位选择。

## Architecture

```mermaid
graph TD
    subgraph DM 端 /table
        A["RoundTable 页"] -->|"POST /shops 创建"| S1["functions/api/shops/index.ts"]
        A -->|"POST /shops/:id/open · close"| S2["functions/api/shops/[id]/status.ts"]
        A -->|"POST /table/treasure-handout"| D1["functions/api/table/treasure-handout.ts"]
        A -->|"POST /table/equipment-deliver"| D2["functions/api/table/equipment-deliver.ts"]
        A -->|"轮询 inbox?outbox=1"| I["functions/api/table/inbox.ts"]
    end
    subgraph 玩家端 /player/table
        P["PlayerRoundTable 页"] -->|"GET /shops"| S3["functions/api/shops/index.ts"]
        P -->|"POST /shops/:id/purchase"| S4["functions/api/shops/[id]/purchase.ts"]
        P -->|"轮询 inbox"| I
        N["SupplyMessageCard"] --> P
        SC["ShopCard 购买"] --> P
    end
    S1 --> DB[("D1 shops")]
    S2 --> DB
    S3 --> DB
    S4 --> DB
    S4 -->|"服务端写角色卡"| C[("D1 characters")]
    D1 --> M[("D1 table_messages")]
    D2 --> M
    D2 -->|"服务端写角色卡"| C
    I --> M
```

```mermaid
stateDiagram-v2
    [*] --> draft: DM 创建商店
    draft --> open: DM 开放（广播供应消息）
    open --> closed: DM 关闭
    closed --> [*]
    open --> open: 玩家购买（写角色卡）
```

关键边界：

- **写入端收口**：玩家自助购买是「玩家永不直写角色卡」的唯一例外，且由服务端购买端点承担校验与写入——玩家只能触发、不能携带任意角色数据；通用角色写权限（`characters` PUT）仍只给 `isAdmin`。
- **宝藏分配不由玩家触发**：宝藏消息只读，分配入库仍在 DM 端 `TreasureDistribute` 内完成，避免玩家自助领取与 DM 分配两套写入。
- **物资通知不可变**：`supply_delivery` 一类消息写入后 payload 只读；仅沿用 `table_messages` 既有 `status / reply_message_id` 回填语义（本功能不使用回填）。

## Components and Interfaces

### 前端新增

| 文件 | 职责 |
|------|------|
| `src/types/shop.ts` | `Shop` / `ShopItem` 类型（与后端同构常量） |
| `src/components/roundtable/ShopComposer.tsx` | DM 组装商店：标题 + 从装备库选商品（复用 `fetchAllEquipments`）+ 逐件定价 + 保存/开放/关闭 |
| `src/components/roundtable/ShopCard.tsx` | 玩家商店卡：商品清单、售价、余额校验、加入购物车、购买提交；每张角色一个结算主体 |
| `src/components/roundtable/SupplyMessageCard.tsx` | 物资通知卡：`treasure` 只读清单 / `equipment` 到货通知；无写入入口 |
| `src/components/roundtable/TreasureHandoutPicker.tsx` | DM 选宝藏（复用 `treasureStore.getAll`）→ 生成只读快照 → 投送 |
| `src/components/roundtable/EquipmentDeliverPicker.tsx` | DM 装备投送面板：先选装备库条目，再选目标角色，直接投送；与拖拽入口等价，共用同一投送端点 |

### 前端修改

| 文件 | 改动 |
|------|------|
| `src/components/roundtable/TableRing.tsx` | `TableDeliverable` 由 `'check' \| 'task' \| 'treasure'` 扩展为 `'check' \| 'task' \| 'equipment' \| 'treasure' \| 'shop'`；`equipment` 支持两种入口——拖到座位定向选择、或发起面板选择装备+角色后直接投送；`treasure`/`shop` 走全桌投放（不要求座位） |
| `src/pages/RoundTable.tsx` | `handleSeatDeliver` 放行 `equipment`（选中目标角色并滚动到装备投送表单）；新增「商店管理 / 宝藏投放 / 装备投送」发起面板；加载本团组商店列表 |
| `src/pages/PlayerRoundTable.tsx` | 渲染开放商店卡与物资通知卡（并入任务流分区 `hub-supplies`） |
| `src/types/roundTable.ts` | 消息类型联合追加 `'supply'` 与 `SupplyPayload` |
| `src/hooks/useRoundTableInbox.ts` | 复用游标拉取；`supply` 消息按普通收件处理（无需新增分支） |
| `src/lib/api.ts` | 新增商店 CRUD/开放关闭/购买 + 宝藏投送 + 装备投送客户端函数 |

### 后端新增

| 端点 | 方法 | 认证 | 职责 |
|------|------|------|------|
| `functions/api/shops/index.ts` | GET | JWT | DM（`?all=1`）返回本团组全部商店；玩家仅返回 `open` 商店（服务端过滤，前端只是缓存） |
| `functions/api/shops/index.ts` | POST | JWT + isAdmin | 创建商店（`draft`）：body `{title, items:[{equipmentId, price}]}`，服务端从 `equipments` 表载入快照嵌入 |
| `functions/api/shops/[id].ts` | GET / PATCH | JWT / isAdmin | 读取单店；`draft` 期可改标题与商品定价 |
| `functions/api/shops/[id]/status.ts` | POST | JWT + isAdmin | `open`（写投放广播）/ `close`；幂等 |
| `functions/api/shops/[id]/purchase.ts` | POST | JWT | 玩家自助购买：校验绑定、在售、定价、余额 → 扣款 + 写背包 + 写日志（单事务） |
| `functions/api/table/treasure-handout.ts` | POST | JWT + isAdmin | 宝藏只读快照广播给团组已绑定玩家（N 条 `supply` 消息） |
| `functions/api/table/equipment-deliver.ts` | POST | JWT + isAdmin | 定向写目标角色背包 + 生成一条 `supply` 消息给其绑定账号 |

共享工具：`functions/api/shops/_shared.ts` 提供 `loadShop`、`ensureShopInCampaign`、`parseShopItems`、服务端货币换算（`currencyToCopper` / `copperToCurrency` / `deductCurrency`，与 `src/data/characterStore.ts:563` 同口径）与装备实例构造（`buildEquipmentInstance(snapshot, childId)`，对齐 `Equipment` 实例字段）。绑定查询与消息映射复用 `functions/api/table/_shared.ts` 的 `findBoundUserId` / `toApiMessage`。

## Data Models

### 迁移 `migrations/0023_shops.sql`

```sql
CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',   -- draft | open | closed
  items TEXT NOT NULL,                    -- JSON ShopItem[]
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shops_campaign_status
  ON shops(campaign_id, status, updated_at);
```

### `ShopItem`（`items` JSON 数组元素）

```json
{
  "id": "uuid",
  "equipmentId": "装备库模板 id",
  "equipmentSnapshot": { "…完整 EquipmentItem / Equipment 快照…" },
  "price": { "amount": 50, "unit": "gp" },
  "stock": null
}
```

- 售价以 `ShopItem.price` 为结算权威，独立于 `equipmentSnapshot.price`（DM 定价覆盖）。
- `equipmentSnapshot` 在商店创建时冻结；装备库后续变更不影响在售商店。
- `stock` 首期不追踪（恒为 `null`，不限量），仅预留字段给二期库存。

### 物资消息 payload（存 `table_messages.payload`，`type = 'supply'`）

**treasure**：

```json
{
  "supplyKind": "treasure",
  "treasureId": "…",
  "title": "酒馆地下室战利品",
  "currency": { "pp": 0, "gp": 120, "ep": 0, "sp": 0, "cp": 0 },
  "items": [{ "name": "治疗药水", "quantity": 2, "unitPrice": { "amount": 50, "unit": "gp" }, "equipmentSnapshot": { } }],
  "experience": 300,
  "note": "DM 附言（可选）",
  "snapshotAt": 1765766400000
}
```

**equipment**：

```json
{
  "supplyKind": "equipment",
  "characterId": "…",
  "characterName": "艾拉",
  "items": [{ "name": "+1 长剑", "quantity": 1, "equipmentId": "…", "equipmentSnapshot": { } }],
  "note": "DM 附言（可选）",
  "deliveredAt": 1765766400000
}
```

### 消息类型常量

- 后端 `functions/api/table/_shared.ts` 的 `TableMessageType` 追加 `'supply'`。
- 前端 `src/types/roundTable.ts` 同步追加 `'supply'` 与 `SupplyPayload`。

## Correctness Properties

1. **写入端收口**：玩家自助写角色卡仅经 `purchase.ts`；该端点只接受 `characterId` 与 `shopItemId`，角色数据全部由服务端从库中读出、按白名单修改后写回，请求体不携带任意角色 JSON。
2. **归属校验**：`purchase.ts` 以 `user_characters(user_id=auth.sub, character_id=characterId)` 存在为前置；缺失即 403，杜绝购买写入他人角色。
3. **定价权威**：结算金额 = `ShopItem.price × quantity`（铜币换算），不读 `equipmentSnapshot.price`。
4. **原子落库**：扣款、写背包、写 `character_logs` 走同一 `env.DB.batch`；任一失败整批回滚。
5. **并发幂等**：角色写入以 `WHERE id=? AND updated_at=?` 乐观锁为抢占判据，`meta.changes = 0` 即 409「角色卡已被修改，请刷新重试」，与成长任务 approve 同构。
6. **货币精度**：统一换算为整数铜币结算；扣款后按既有面额规则回填各币种，保留 `pp` 原值（对齐 `characterStore.deductCurrency`）。
7. **消息不可变**：`supply` 消息一经写入 payload 只读；投送使用宝藏快照，源宝藏后续变更不影响已投送消息。
8. **可见性**：`GET /shops` 玩家侧服务端仅返回本团组 `open` 商店；`inbox` 仅按 `to_user_id` 拉取，玩家看不到他人物资通知与商店。
9. **定向目标合法**：`equipment-deliver.ts` 校验目标角色 `campaign_id = ctx.campaignId`，跨团组返回 404。
10. **游标单调**：沿用 `created_at + id` 游标，`supply` 消息与既有类型共用同一增量拉取，断线重连不丢不重。

## Error Handling

| 场景 | 处理 |
|------|------|
| 购买时角色未绑定当前玩家 | 403「无权操作该角色」；前端结算前已按绑定角色过滤（双保险） |
| 购买时角色货币不足 | 409「余额不足」+ 需付/实有金额 |
| 购买时商店已关闭 | 409「商店已关闭」并刷新商店卡 |
| 购买时商品已下架 | 409「商品已下架」并刷新 |
| 商店商品缺快照（数据损坏） | 创建时即校验 `equipmentSnapshot` 非空，缺字段 400 拒绝入库 |
| 角色卡版本漂移（并发） | 409 + `versionDrift: true`，前端提示刷新后重试 |
| 装备投送目标越团组 | 404「角色不在当前团组」 |
| 宝藏投送时团组无绑定玩家 | 200 + 0 投递，前端提示「当前无已绑定玩家」 |
| 非法 payload / 枚举越界 | 后端白名单校验（`status` 枚举 / `supplyKind` 枚举 / 数量 ≥ 1），400 返回首个错误字段 |
| 登录过期（401） | 停止轮询，由全局认证层跳转登录 |

## Test Strategy

- **构建门禁**：`npx tsc -p tsconfig.app.json --noEmit` + `npm run build`；改动 `functions/` 后按项目惯例跑 `esbuild --bundle` 校验。
- **数据级探针**（引擎/结算逻辑，按探针投入度分层优先数据级断言）：
  1. `purchase` 扣款与写背包：直调端点（或抽取纯函数）断言货币换算、实例 `childId` 唯一、余额不足/未绑定/关闭返回正确错误码。
  2. 并发幂等：模拟两次 `updated_at` 相同写入，第二次必须 409。
  3. `equipment-deliver`：写入背包 + 生成一条 `supply` 消息，`to_user_id` = 角色绑定账号。
  4. `treasure-handout`：N 个绑定玩家各一条消息，快照与源宝藏解耦（改源不影响消息）。
- **手动 E2E（双浏览器）**：
  1. DM 建店（3 件商品，改价）→ 开放 → 玩家圆桌出现商店卡 → 购买一件 → 玩家角色背包 +1、货币扣减、DM 端角色刷新一致。
  2. 玩家余额不足购买 → 提示余额不足且不写背包。
  3. DM 关闭商店 → 玩家购买报「商店已关闭」。
  4. DM 宝藏投送 → 玩家见只读清单无领取按钮；DM 端仍可分配入库。
  5. DM 拖装备到玩家座位 → 玩家角色 +1 且收到到货通知；跨团组角色不可投送。
  6. 断线恢复：玩家断网 30s 重连 → 游标补拉物资通知不丢不重。
- **回归**：既有检定/成长任务/施法消息不受影响（共用 `table_messages`，仅新增 `type`）；`TableRing` 扩展后可选项不破坏既有检定拖拽。

## References

[^1]: (Filename#L6) - src/components/roundtable/TableRing.tsx `TableDeliverable` / `TableSeat` 定义
[^2]: (Filename#L128) - src/pages/RoundTable.tsx `handleSeatDeliver` 现仅放行 `check` 的占位实现
[^3]: (Filename#L1) - migrations/0013_table_messages.sql 信箱表结构（不可变消息 + 游标）
[^4]: (Filename#L1) - migrations/0019_growth_tasks.sql 独立建表 + 状态回填先例
[^5]: (Filename#L53) - functions/api/growth-tasks/[id]/approve.ts 服务端白名单落卡 + `updated_at` 乐观锁先例
[^6]: (Filename#L563) - src/data/characterStore.ts `currencyToCopper` / `copperToCurrency` / `deductCurrency` 货币换算口径
[^7]: (Filename#L10) - src/data/equipmentFactory.ts `extractBaseFields` 装备字段标准化
[^8]: (Filename#L276) - src/types/character.ts `Character`（`equipment` / `currency`）与 `Equipment` 实例字段
[^9]: (Filename#L1) - functions/api/table/_shared.ts `findBoundUserId` / `toApiMessage` / `TableMessageType`
