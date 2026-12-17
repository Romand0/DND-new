# Player Desk — 玩家圆桌「桌面」视图（当前主题）

## 需求

- 玩家圆桌翻页式：「圆桌 / 桌面」两页；圆桌页保留现有全部内容
- 桌面页呈现该玩家当前的「主题」——战斗 / 商店 / 休整 三类入口
- 投送时触发：DM 投送战斗邀请 / 开放商店 / 投送休整活动 → 对应主题出现在桌面
- 结束时重置清空：结束战斗投送 / 关闭商店 / 任务完成或取消 → 主题自动消失（状态派生，无需清理落库）
- 无主题时显示空态

## 数据来源（派生，无新后端）

- 战斗：`useCurrentSpectate().room`（被投送的战局）→ 入口 `/player/spectate?room=`
- 商店：`fetchShops()` 玩家侧默认仅 open 商店 → ShopCard 直接购买
- 休整：inbox `type='task'` 且 `payload.taskCategory==='downtime'` 且 pending（未本地标记完成）→ 入口 `/player/downtime`

## 文件

- `src/components/roundtable/PlayerDesk.tsx`（新）
- `src/pages/PlayerRoundTable.tsx`（页级切换接线）
- `scripts/probes/probe-player-desk.cjs`（派生逻辑断言——若抽纯函数）
