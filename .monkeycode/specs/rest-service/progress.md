# 进度：rest-service（团组剧情层统一长短休服务）

> 唯一状态源。目标：把分散在角色卡与剧情当前帷幕的短休/长休收敛为一个编排服务，
> 统一资源恢复、状态结束、时间推进与日志口径，并修掉调查中发现的休息漏洞。

## 已定稿决策

1. **单一编排入口**：`src/data/restService.ts` 的 `performRest(kind, options)` 负责一次休息的全部副作用。
2. **时间归属剧情层**：剧情当前帷幕的休息按钮推进游戏时钟；角色卡快捷入口传 `advanceTime: false`，避免重复推进。
3. **恢复原语下沉**：`resetSpellSlots` / `resetFeaturePools` 返回实际恢复项并支持静默，由服务写一条合并休息日志。
4. **短休补契约施法**：契约施法者（邪术师）短休恢复契约法术位，长休恢复全部法术位。
5. **长休补生命**：长休回满生命值，并恢复至多一半（至少 1 颗）已消耗生命骰。
6. **休息结束状态**：长休消费 `endTrigger.type === 'rest'` 的状态；力竭继续走等级递减特例。
7. **账本可追溯**：休息日志使用 `rest_short` / `rest_long`，账本新增 `rest` 源类别。
8. **短休花费生命骰**：剧情条「短休（全团 +1 时）」弹窗为每名角色选择花费数量，确认后统一掷骰（每颗生命骰 + 体质调整值，clamp 到最大生命），扣减 `hitDice.used`；单角色超出可用数量时按可用封顶。角色卡快捷短休入口不弹窗、不花费生命骰（保持只恢复资源）。
9. **休憩曲接入**：休息目标内清醒（非昏迷）的吟游诗人（`features` 含「休憩曲」）为全团提供额外恢复；骰面按角色 `level` 缩放（≤8 `1d6`、9–12 `1d8`、13–16 `1d10`、17+ `1d12`），多名取最高不叠加。听众判定「能听见」= 不耳聋且不昏迷；仅对实际花费≥1 颗生命骰者追加一次掷骰，并入同一 `hpRestored`。`songOfRestBonusSidesForRest` / `canHearSongOfRest` 导出供 `ShortRestDialog` 预览。

## 阶段状态

| 阶段 | 状态 | 说明 |
|------|------|------|
| P1 统一休息服务 | [x] 完成 | `restService` + 原语扩展 |
| P2 剧情层接入 | [x] 完成 | `StoryNowBar` 全团休息 + 结果反馈 |
| P3 角色卡接入 | [x] 完成 | 长休/短休改走服务 |
| P4 账本接入 | [x] 完成 | `rest` 源类别 + 候选映射 |
| P5 探针与门禁 | [x] 完成 | `probe-rest-service` + tsc + build |
| P6 短休花费生命骰 | [x] 完成 | `ShortRestDialog` + `performRest` 的 `hitDiceToSpend` |
| P7 休憩曲接入 | [x] 完成 | 吟游诗人被动额外 1dX，按等级缩放、耳聋/昏迷不吃、不叠加 |

## 验证命令

```bash
npx tsc -p tsconfig.app.json --noEmit
npm run build
QUIET=1 node scripts/probes/probe-rest-service.cjs
```

## 下一步

1. 人工验收：剧情条长休后全团法术位/特性池/力竭/生命/生命骰同时变化且时间 +8 时。
2. 人工验收：角色卡长休/短休只恢复资源、不推进时钟（时间归属剧情层）。
3. 人工验收：剧情条短休弹窗花费生命骰后生命增加、生命骰 used 增加，摘要显示花骰与回血明细。
4. 人工验收：队伍有吟游诗人时短休弹窗花费行显示「休憩曲 +1dX」，结算后日志含「休憩曲 +N」；失聪/昏迷角色不显示也不吃加成。

## 验证结果

- `npx tsc -p tsconfig.app.json --noEmit`：通过（exit 0）。
- `npm run build`：通过（exit 0；仅有既有 eval / chunk 体积警告）。
- `QUIET=1 node scripts/probes/probe-rest-service.cjs`：31 passed, 0 failed（含短休花费生命骰、封顶、无骰不扣、休憩曲按等级/耳聋不吃/多吟游诗人取最高）。
