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
| P2 玩家申报 + DM 审批 + 日志 | [ ] 待开工 | 弹窗、审批卡、结果回传、角色刷新 |
| P3 DM 代录 + 历史 + 账本候选 + 验收 | [ ] 待开工 | `spell-record`、筛选、人工验收 |

## 下一步

1. 开工 P2：玩家端 `OutOfCombatCastDialog`（选卡 / 已知法术或卷轴 / 施法方式 / 目标与效果 / 成本预览）接入圆桌。
2. DM 端 `SpellDeclarationCard`：审批、驳回、材料豁免理由、结果回传；通过后调用 `characterStore.replaceAllFromBackend` 刷新本地卡。
3. 两端圆桌兼容 `spell_request` / `spell_result` 与 `processing` 状态；UI 交互链人工验收。
4. P3 再做 DM 代录 `spell-record`、历史筛选与剧情账本候选。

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
