# Player Desk — 进度

## 阶段状态

- [x] 需求定稿（requirements.md）
- [x] `src/lib/playerDeskModel.ts`：pickDowntimeDeskTasks / buildPlayerDeskTopics 纯函数
- [x] `src/components/roundtable/PlayerDesk.tsx`：桌面主题卡（战斗 / 商店 / 休整 + 空态）
- [x] `src/pages/PlayerRoundTable.tsx`：翻页式「圆桌 / 桌面」两页
- [x] 探针 probe-player-desk.cjs（10 断言全过）+ 构建通过

## 已决策

- 主题为派生视图（无新桌面端点；休整任务由独立休整活动库投送，见 `downtime-activity-library`）：DM 投送状态驱动出现，结束时（结束战斗投送 / 关闭商店 / 任务完成或取消）自动清空
- 数据来源：战斗 = useCurrentSpectate().room；商店 = fetchShops()（玩家默认仅 open）；休整 = inbox task 且 taskCategory='downtime' 且 pending 且未本地标记完成
- 桌面内商店直接复用 ShopCard 可购买；休整卡提供去 /player/downtime 入口；战斗卡提供进入观战
- 玩家圆桌翻页式与 DM 圆桌翻页式同款交互（页头下页级切换）

## 验证命令

```bash
npx tsc -p tsconfig.app.json --noEmit
sh scripts/qbuild.sh
QUIET=1 node scripts/probes/probe-player-desk.cjs
```
