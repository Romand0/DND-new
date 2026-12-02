# 战斗投送管理

Feature Name: battle-push-hub
Updated: 2026-12-02

## Description

把战斗投送从「发起检定与战斗投送」混合面板中拆出，新增独立的战斗投送管理面板与快速投送弹窗。系统以 `table_spectate_presence` 的每人单行记录作为「当前战局」唯一事实源，投送即覆盖所选玩家的当前房间，不保存投送历史。

## Architecture

```mermaid
graph TD
  A["RoundTable 圆桌"] --> B["检定入口"]
  A --> C["战斗投送管理面板"]
  A --> D["当前战局总览"]
  E["CombatList 战斗记录"] --> F["快速投送弹窗"]
  G["CombatSession 战斗页"] --> F
  C --> F
  F --> H["POST /api/table/spectate-invite"]
  C --> I["GET /api/table/spectate-overview"]
  C --> J["POST /api/table/spectate-cancel"]
  H --> K["table_spectate_presence"]
  I --> K
  J --> K
  K --> L["玩家圆桌当前战斗入口"]
```

## Components and Interfaces

| 组件 | 职责 |
|------|------|
| `src/pages/RoundTable.tsx` | 提供独立「战斗投送」跳转入口；承载受控折叠的管理面板；检定面板移除战斗字段 |
| `src/components/roundtable/BattlePushPanel.tsx` | 战斗记录选择、玩家筛选、投送、当前战局总览与结束投送 |
| `src/components/roundtable/BattlePushDialog.tsx` | 从战斗记录快捷投送，默认全选并允许按玩家细化 |
| `src/components/roundtable/SpectateRecipientPicker.tsx` | 可复用的玩家/角色接收者选择器，含搜索、全选、清空 |
| `src/pages/CombatList.tsx` | 每条未结算记录提供快捷投送按钮 |
| `src/pages/CombatSession.tsx` | 战斗页快捷投送按钮改为打开同一投送弹窗 |
| `src/hooks/useSpectatePresence.ts` | 新增 `useSpectateOverview` 轮询当前战局总览 |
| `functions/api/table/spectate-overview.ts` | 返回本团绑定玩家、角色与当前战局 |
| `functions/api/table/spectate-invite.ts` | 支持可选 `userIds` 收件人筛选 |

## Data Models

```ts
interface SpectateOverviewPlayer {
  userId: string;
  username: string;
  characters: { id: string; name: string }[];
  roomId: string | null;
  roomTitle: string | null;
  updatedAt: number | null;
}

interface SpectateOverviewRoom {
  roomId: string;
  title: string;
  campaignId: string | null;
  recipients: number;
  updatedAt: number;
  players: { userId: string; username: string; characterNames: string[] }[];
}

interface SpectateOverview {
  players: SpectateOverviewPlayer[];
  rooms: SpectateOverviewRoom[];
}
```

`table_spectate_presence` 仍以 `user_id` 主键。玩家名下角色共享当前战局；同一玩家再次投送即覆盖旧记录。

## Correctness Properties

1. 任意玩家在 `table_spectate_presence` 中最多一行，因此最多一个当前战局。
2. 投送只更新被选中的玩家；未选中玩家保留原当前战局。
3. 未传 `userIds` 时保持旧行为：本团全部绑定玩家被覆盖。
4. 管理面板只展示当前仍存在接收玩家的房间，不展示历史投送。
5. 结束投送只删除当前 DM 投送的指定房间，不影响其他 DM 的房间。

## Error Handling

| 场景 | 处理 |
|------|------|
| 未选择战斗记录 | 投送按钮禁用 |
| 未选择任何玩家 | 投送按钮禁用并提示 |
| 所选玩家不属于本团绑定列表 | 后端返回 400，前端展示错误 |
| 本团没有绑定角色卡的玩家 | 面板显示空状态，快捷投送禁用 |
| 结束投送接口失败 | 保留当前列表并提示错误，等待下次刷新 |
| 网络轮询失败 | 保留上一次总览，下一轮重试 |

## Test Strategy

- 类型检查与构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`。
- 数据级验证：
  - 全量投送后，所有绑定玩家 `roomId` 指向新战斗。
  - 筛选投送后，仅选中玩家 `roomId` 变化。
  - 结束房间后，该房间玩家 `roomId` 变为 `null`，其他房间不受影响。
  - 同一玩家连续投送两场，只保留最新房间。
- 人工验收：圆桌入口分离、管理面板筛选、战斗列表/战斗页快捷投送、玩家端当前战局刷新。

## References

- `src/pages/RoundTable.tsx`
- `src/pages/CombatList.tsx`
- `src/pages/CombatSession.tsx`
- `src/hooks/useSpectatePresence.ts`
- `functions/api/table/spectate-invite.ts`
- `migrations/0018_spectate_presence.sql`
