# 进度：summon-engine

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把「召唤生物」立为一等引擎：一次施法实例化 npc 模板为参战者、落到沙盘、进入先攻，并按时长/专注/死亡/手动遣散走完整生命周期；落账并入现有 `CombatRecord`，不新建并行状态表。

## 阶段状态
- [x] P0 类型与纯函数：Combatant 扩展 + SummonPlan + combatantFactory + summonLifecycle + probe-summon（30/30）
- [x] P1 编译与搬运：flowCompiler summon 分支 + 节点 schema + FlowRunStep 搬运（probe-summon 37/37）
- [x] P2 落地接入：CombatSession.onFlowResolved 造兵+落位+先攻重排（DM 施法路径；player 提交路径留 P4）
- [x] P3 生命周期钩子：回合到期 / 专注联动 / 手动遣散（store 级落账 + useRoundTurn 钩子）；probe-summon 46/46
- [x] P4 控制权 + 试点：玩家端 myTurnActor 纳入玩家控制的召唤物；3 条试点 flow（忠犬/之剑/林地妖精）已入种；flows v23 90 条 hash `71cb02480ae1d4d6`
- [ ] P3b 死亡消散 / 死亡留尸（`summonDisposal`）：随 P4 伤害入口接线；回溯已随 `buildTurnSnapshot` 自动对齐

当前：P4 完成（tsc/qbuild 绿，probe-summon 46/46，validate-flow-seed 通过）。剩余 P3b（死亡处置）为可选收尾。
P4 落账决策：`CombatRosterEntry` 增加 `summonedBy/controller/summonGroupId` 投影；`myTurnActor` 在「自身角色」之外追加「controller=player 且召唤师属于我方角色」的召唤物，从而进入玩家可移动/操作集。三条试点用内联 statblock（无合适图鉴模板）：忠犬 0 回合=手动遣散、之剑 10 回合随专注、林地妖精 2 只 600 回合随专注；配置固化在 `.monkeycode/specs/spell-flow-seed/simplify-list.md`。
已知限制：玩家端召唤物面板可移动/结束回合；召唤物「攻击」暂未走玩家端攻击 UI（roster 无 attacks 投影，攻击加值来自角色卡），由 DM 端结算或后续补投影。
P3 落账决策：新增 `src/data/summonRemoval.ts`（无运行时依赖）承载移除纯函数，`summonLifecycle` 再导出以保持 API；`combatStore` 新增 `expireSummons/purgeSummonsBySummoner/dismissSummonCombatant`（读当前记录重建片段→合并→`save`+`battlegroundStore.setTokens`，与单一漏斗一致）。到期钩子挂在 `useRoundTurn.advanceTurn` 的两条「进入新一轮」分支（先 `expireSummons` 再读最新记录重排）；专注联动挂在 `syncCombatantStatusFlags`/`applyConcentrationSaveResult`/`cleanupBrokenConcentration`/`concludeConcentrationMaintain` + `CombatSession.beginConcentration` 替换时（落盘新专注后按 `summonedBy` 清，避免旧快照写回）。
落地决策：选 `CombatSession.onFlowResolved` 作为召唤造兵挂点（读 `combatStore.get` 最新记录再合并，避免与同批 HP 结算互相覆盖；落位锚点为施法者；先攻按 initiative 降序重排；token 走 `battlegroundStore.setTokens`）。

## 已决策
- 召唤立为一等引擎：横切 B5 尾部（魔邓肯忠犬/之剑）、B8 conjure 系列、落位/造兵/生命周期；复用 `TokenPosition`/`ItemToken`/`handleCreateNpc`/`Concentration`/回合钩子。
- 落账并入 `CombatRecord.combatants`/`rounds`/`battleground.tokens`，不建并行表；复用 `applyTurnCommit` 漏斗。
- 生命周期核心为纯函数 `src/data/summonLifecycle.ts`，数据级探针验证。
- `controller`/`faction`/`summonDisposal` 字段驱动控制权与敌我/消亡策略。
- 默认（待最终确认，见 design §9）：先攻独立掷（整组同值）、死亡默认消散、第三条试点用「召唤林地妖精」。
- 放弃方案：v1 回合内每步流式往返 —— 延后 P5。

## 下一步
1. P3b（可选收尾）：伤害入口（`useDamageAndHp.handleApplyDamage`）对 `summon*` 且 HP 归零按 `summonDisposal`（vanish 消散 / corpse 留尸）处理。
2. 召唤物玩家端攻击：为 `CombatRosterEntry` 补 attacks 投影，接入 `MyTurnPanel`/攻击弹窗（当前仅 DM 端结算）。
3. 之后 B5 尾 2 条（变身术形态、降咒多选一）拆 spec。

## 验证方式
- 基线：`sh scripts/probes/run.sh`（期望末行 `ALL PROBES OK`；注意存量 `probe-active-skills`16 / `probe-reaction`9 失败与本功能无关）
- 本功能探针：`NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-summon.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh /tmp/qbuild.log`
- flow-seed（P4）：`npm run flow-seed` + `npm run validate-flow-seed`

## 分支与提交
- 分支：`feature/summon-engine`（待创建）
- 关键提交：<待填>
