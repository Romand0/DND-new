# 进度：out-of-combat-spellcasting（战斗外施法申报）

> 唯一状态源。需求与设计于 2026-11-29 定稿。
> 文档：`requirements.md`（R1-R10 + Out of Scope）/ `design.md`（双端成本引擎 + 圆桌审批 + 原子扣费 + 补偿）。
> 上位规划：`docs/roadmap/v0.9.md` V9-2 经济账本 `spell` 事件。

## 已定稿决策

1. **定位**：战斗外施法只做声明与经济账，不做射程、目标合法性、伤害、豁免与效果自动结算；这些由 DM 现场裁定。
2. **审批**：玩家提交申报，DM 必须在圆桌知情并通过后才扣费；驳回或撤回不扣费。
3. **可选范围**：角色已知法术 + 背包中匹配的法术卷轴；未习得且无卷轴的法术拒绝申报。
4. **资源**：法术位、卷轴、消耗型材料自动扣；普通材料、材料包、法器只检查不消耗。
5. **仪式**：带 `ritual` 标记的法术可按仪式施法，不占法术位，展示原时间 + 10 分钟；职业仪式能力由 DM 确认。
6. **记录**：通过后写 `category='spell'`、`kind='spell_cast'`、`source='out_of_combat'` 日志；剧情账本只作为候选，不自动挂载。
7. **传输**：复用 `table_messages`，新增 `spell_request` / `spell_result`，不新增迁移。
8. **并发**：请求携带创建时的角色版本；审批条件更新，冲突返回 409 并补偿，保证不扣费、不留日志。

## 阶段状态

| 阶段 | 状态 | 说明 |
|------|------|------|
| P0 需求 + 设计 | [x] 完成 | 需求与设计定稿（2026-11-29） |
| P1 类型 + 双端成本引擎 + API | [x] 完成 | 双端成本引擎 / 请求·裁定·撤回端点 / 48 项探针通过 |
| P2 玩家申报 + DM 审批 + 日志 | [x] 完成 | 申报弹窗 / 审批卡 / 玩家记录与撤回 / 结果回传刷新 / UI 收敛 + 流程简化 |
| P3 DM 代录 + 历史 + 账本候选 + 验收 | [ ] 待开工 | `spell-record`、筛选、人工验收 |

## 下一步

1. P2 收尾已完成（UI 收敛 + 流程简化），进入人工验收：玩家在角色卡发起申报 → 圆桌出现待审批 → DM 通过/驳回/豁免 → 玩家记录显示结果并刷新角色资源。
2. P3 再做 DM 代录 `spell-record`、历史筛选与剧情账本候选。
3. 关注信箱增量按 `created_at` 游标、状态回填不实时下发的既有约束：施法已改以 `spell_result` 消息判定已决，撤回走本地乐观标记。

## P2 收尾：UI 收敛 + 流程简化（2026-11-30）

- 抽出共用展示件：`src/components/spell/SpellListItem.tsx`（名称/环阶/仅卷轴/流程/专注/仪式徽记 + 基础信息）、`src/components/spell/SpellResourceSelector.tsx`（卷轴 / 法术位含升环 / 仪式 + 消耗提示）；`CombatSpellModal` 与 `OutOfCombatCastDialog` 共用，保证同一法术两处视觉一致。
- `OutOfCombatCastDialog` 重构：复用上述两件 + `src/components/combat/SpellMaterialPanel.tsx`（战斗外传 `heldIds:null`）展示材料状态；戏法单独提示不耗资源。
- 流程简化（用户决策）：目标/效果改为可选；新增可选掷骰（`parseDice` + `rollDice`，支持 `3d6+4` 等，仅 d4/d6/d8/d10/d12/d20），随申报携带骰值+调整值；保留「补充说明」；重点回到经济管理。
- 服务端 `spell-request.ts`：`targetText`/`effectText` 不再必填，新增 `roll` 归一化校验（表达式/骰面/调整值/总值的范围与类型约束）后写入 payload。
- 展示：`SpellDeclarationCard`（DM）与 `PlayerRoundTable` 的申报卡按字段存在与否渲染目标/效果，并展示骰值。
- 验证：`npx tsc -p tsconfig.app.json --noEmit`、`npm run build` 通过；`probe-out-of-combat-cast` 24/24、`probe-table-spell-api` 30/30（新增 K1：目标/效果可选 + 骰值随申报保存）。

## P2 落地记录

- `src/components/OutOfCombatCastDialog.tsx`：玩家申报弹窗，左侧已知法术/背包卷轴，右侧施法时间/射程/持续/成分 + 成本预览；方式（法术位含升环/仪式/卷轴）、目标、预期效果、备注；提交调 `sendSpellRequest`。
- `src/components/roundtable/SpellDeclarationCard.tsx`：DM 审批卡，展示声明与成本/材料；通过扣费、驳回（需理由）、豁免材料（需理由）；以 `spell_result` 判定已决，避免重复审批。
- `src/pages/RoundTable.tsx`：`spell_request` 收件分组「待审批施法 / 施法记录」，`spell_result` 从 outbox 配对展示落账。
- `src/pages/PlayerRoundTable.tsx`：新增 outbox hook，展示「待审批施法 / 施法记录」，可撤回（本地乐观标记）；收到通过结果后 `characterStore.replaceAllFromBackend()` 刷新资源。
- `src/pages/CharacterDetail.tsx`：玩家只读视图法术区新增「战斗外施法申报」入口（仅 `readOnly + externalCharacter`）。
- 验证：`npx tsc -p tsconfig.app.json --noEmit`、`npm run build` 通过；`probe-out-of-combat-cast.cjs` 24/24、`probe-table-spell-api.cjs` 29/29。
- 说明：信箱增量按 `created_at` 游标，状态回填不会实时下发；施法端改以结果消息判定，避免已审批卡片仍显示按钮。

## P1 落地记录

- 双端成本引擎：`src/lib/outOfCombatCast.ts` + `functions/api/table/_spellCost.ts`，同口径由 parity 断言覆盖。
- 扣费纯函数：`functions/api/table/_spellSettle.ts`；材料豁免只跳过材料，卷轴作为施法凭证仍消耗。
- 端点：`spell-request`（材料不足仍可申报，成本标记不满足）/ `spell-decision`（先认领 processing，条件更新 + 补偿回滚）/ `spell-cancel`（发起者或收件 DM 撤回 pending）。
- 探针：`probe-out-of-combat-cast.cjs` 24/24；`probe-table-spell-api.cjs` 29/29（内存 D1 覆盖权限、幂等、驳回、撤回、材料缺失、版本漂移、批次冲突补偿、卷轴扣费）。
- 验证：`npx tsc -p tsconfig.app.json --noEmit`、`npm run build` 均通过。

## 验证命令

```bash
npx tsc -p tsconfig.app.json --noEmit
npm run build
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-out-of-combat-cast.cjs
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-table-spell-api.cjs
```

## 分支与提交

- P1 分支：`feature/out-of-combat-spellcasting-p1`
- 提交：P1 类型、双端成本引擎、申报/裁定/撤回端点与探针

## 主要风险

- `evaluateSpellMaterials` 默认优先卷轴，按法术位施法时必须启用 `ignoreScroll`，否则会误扣同法术卷轴。
- 角色法术只存名称；库内改名会导致旧角色无法匹配，首期记录 `spellId` 作为后续迁移依据。
- D1 批次不按条件中止：审批冲突必须走补偿批次，探针要覆盖无日志、无结果、资源不变。

## P2 再简化：极薄申报（2026-11-30）

- 决策：战斗外效果交 DM 现场裁定；目标/区域/段数/结果主要靠口头界定，网站只守经济账 + 审批门 + 持久记录。声明字段由机械表派生为**只读参考**，不做必填表单、不做区域/段数结构化、不做沙盘拾取。
- 实现：
  - `OutOfCombatCastDialog`：移除交互掷骰框；保留一句可选 `note`（maxLength 500）；新增机械表派生的只读参考行（检定方式 / 参考伤害骰 / 半伤 / 段数，按所选环位与角色等级解析）。
  - `PlayerRoundTable` 的 `SpellRequestCard`：优先展示 `note`，旧 `targetText`/`roll` 作为兼容回退。
  - 提交不再携带 `roll`；`SpellCastRequestInput` 的 `targetText`/`effectText`/`roll` 保留为兼容字段。
- 影响：`probe-out-of-combat-cast` 24/24 通过（经济层未变）；`tsc` + `build` 通过。
