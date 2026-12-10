# 召唤引擎 任务列表（summon-engine）

> 顺序执行，每阶段可独立验证。P0/P1 纯数据可直接探针断言；P2 起端到端可视化。

## P0 类型与纯函数（先绿探针）

- [ ] `src/types/combat.ts`：`Combatant` 追加 summon 字段（§2.1，全可选）。
- [ ] 新增 `SummonPlan` 类型（`src/types/combat.ts` 或 `src/types/flow.ts`）。
- [ ] `src/components/combat/FlowRunStep.tsx`：`FlowCastTargetResult.effectType` 与 `FlowCastPayload.effectType` 联合类型加 `'summon'`；`FlowCastTargetResult` 加 `summon?: SummonPlan`。
- [ ] 新建 `src/data/summonLifecycle.ts`：`instantiateSummons` / `expireSummonsForRound` / `removeSummonsForConcentration` / `dismissSummon` / `removeSummonGroup`（纯函数，§5）。
- [ ] 新建 `scripts/probes/probe-summon.cjs`：覆盖 AC1/AC2/AC3/AC4/AC6/AC7 数据级断言。
- [ ] 验证：`npx tsc -p tsconfig.app.json --noEmit` + 探针全绿。

## P1 编译与搬运（不接 UI）

- [ ] `src/lib/flowCompiler.ts` `executeApplyEffectNode`：新增 `effectType === 'summon'` 分支（§3）。
- [ ] `src/types/flow.ts` `apply_effect` 字段 schema：追加 summon 相关键的 `visibleWhen`（§2.3），供 DM 编辑器配置。
- [ ] `src/components/combat/FlowRunStep.tsx`：`targetResults` 组装搬运 `summon`；`primaryOutput` 归一处加 `'summon'`；`summary` 生成召唤摘要。
- [ ] 探针扩展：compile 一条 summon 流程，断言 `output.summon` 正确、缺模板报 failure。
- [ ] 验证：tsc + 探针。

## P2 落地接入（首个端到端可视化节点）

- [ ] `src/pages/CombatSession.tsx` `handleCreateNpc`(:1085)：抽出「模板→Combatant」纯映射为共享函数（如 `buildCombatantFromTemplate`）。
- [ ] `onFlowResolved`(:3485)：新增 `effectType === 'summon'` 分支，调 `instantiateSummons`，合并 combatants/rounds、写 `battleground.tokens`、先攻重排（复用重排逻辑）、写日志。
- [ ] decision：确认挂点在 `onFlowResolved` 还是 `applyTurnCommit` cast 分支（保证造兵唯一实现），二选一后固化。
- [ ] 验证：dev 手动施放一条 summon 流程 → 沙盘出现 token + 先攻表出现单位；tsc + qbuild。

## P3 生命周期钩子

- [ ] 回合推进路径接入 `expireSummonsForRound`（清 rounds 键 + removeToken）。
- [ ] `combatStore.removeConcentrationStatuses`(:2020) / `cleanupBrokenConcentration`(:2516)：接入 `removeSummonsForConcentration`。
- [ ] 召唤物 HP 归零路径：按 `summonDisposal` 处理（vanish→dismissSummon）。
- [ ] DM 手动遣散入口（参战者表/沙盘）→ `dismissSummon`。
- [ ] 组移除：任一时长/专注触发 → `removeSummonGroup`。
- [ ] 回溯对齐：`startPlayback` + `TurnSnapshot` 验证回到创建前无残留。
- [ ] 验证：探针 AC2/AC3/AC4；人工回溯验收。

## P4 控制权 + 试点铺量

- [ ] 玩家端 `PlayerSpectate.tsx` myTurnActor(:339) 纳入「玩家拥有的召唤物」（`summonedBy` 关联施法者归属该玩家）。
- [ ] `MyTurnPanel.tsx`：`controller='player'` 的召唤物出现操作入口。
- [ ] `controller='dm'` 召唤物不进玩家面板，DM 端可操作。
- [ ] flow-seed：绑定 3 条试点（魔邓肯忠犬/魔邓肯之剑/召唤林地妖精）。
- [ ] `npm run flow-seed` + `npm run validate-flow-seed` 通过，hash 更新。
- [ ] 超引擎裁定项归档 `spell-flow-seed/simplify-list.md`。
- [ ] 人工验收手册追加召唤双开步骤（`effect-landing-routing/manual-verify.md`）。

## 门禁（每阶段收尾）

```
npx tsc -p tsconfig.app.json --noEmit
sh scripts/qbuild.sh /tmp/qbuild.log
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-summon.cjs
```
