# 法术流程引擎能力矩阵

> 以源码为准。用于判断剩余法术「可直接建流程 / 需补引擎 / 需 DM 裁定」。
> 验证命令统一见文末；新增能力时在本表登记实现位置与探针。

## 1. 节点类型（FlowNodeType）

| 节点 | 状态 | 说明 | 实现 | 探针 |
|------|------|------|------|------|
| `cast_start` | 已支持 | 流程唯一入口，含施法前置 | `flowCompiler.ts` | `probe-flow-seed` |
| `select_target` | 已支持 | self/single/multi/area；area 支持 group/zone/both | `flowCompiler.ts` | `probe-flow-seed` |
| `saving_throw` | 已支持 | 逐目标豁免；DC 留空回落施法者法术豁免 DC | `flowCompiler.ts` | `probe-flow-seed` |
| `attack_roll` | 已支持 | 单次/多段攻击（`segments` + `segmentScale`=spell_level/caster_level，逐段投 d20、逐目标 `hitCount` 写入 `context.segmentHits`）；混合命中为 `partial`（多段时按命中段数，不阻断线性流向伤害） | `flowCompiler.ts` | `probe-flow-seed` |
| `condition_branch` | 已支持 | 表达式分流 | `flowCompiler.ts` | `probe-flow-seed` |
| `apply_effect` | 已支持 | 见下方 effectType 矩阵 | `flowCompiler.ts` | `probe-flow-seed` |
| `scaled_effect` | 已支持 | tiers 固定值 / 公式三件套 / 升环 / `damageTypeOptions` / `addSpellcastingModifier` / `repeat` / `halfDamageOnSave` / `noDamageOnSave` / `damagePerHit`（多段射线：按命中段数逐段掷伤害合计） | `flowCompiler.ts` | `probe-flow-seed` |
| `concentration_check` | 已支持 | 专注检定；断专注联动状态 | `flowCompiler.ts` / `CombatSession.tsx` | `probe-reaction` |
| `cast_end` | 已支持 | 结算结束 | `flowCompiler.ts` | `probe-flow-seed` |
| `custom` | 部分 | 占位；语义由 DM 裁定 | `flowCompiler.ts` | — |

## 2. 效果类型（apply_effect.effectType）

| effectType | 状态 | 说明 | 探针 |
|------------|------|------|------|
| `damage` | 已支持 | 单类型 + `damageComponents` 多类型；`halfDamageOnSave` 逐目标半伤 / `noDamageOnSave` 逐目标免伤 | `probe-flow-seed` |
| `healing` | 已支持 | 含 `addSpellcastingModifier` | `probe-flow-seed` |
| `temp_hp` | 已支持 | 临时生命取高不叠加 | `probe-flow-seed` |
| `healing_pool` | 已支持 | 总量固定，逐目标分配 | `probe-flow-seed` |
| `full_heal` | 已支持 | 按缺失量回满，受 `no_heal` 拦截 | `probe-flow-seed` |
| `status` | 已支持 | `statusId` 挂载状态库；每回合伤害/重复豁免 | `probe-flow-seed` / `probe-status-persistence` |
| `remove_status` | 已支持 | 按 `statusId(s)` 批量结束 | `probe-flow-seed` |
| `check_modifier` | 已支持 | 检定数值平移（如祝福术） | `probe-flow-seed` |
| `advantage` | 已支持 | 任意场景优劣势 | `probe-flow-seed` |
| `zone` | 已支持 | 区域伤害骰式/豁免/持续时间/可移动；DC 留空回落施法者 DC | `probe-flow-seed` |
| `forced_move` | 已支持 | 强制位移 | `probe-flow-seed` |

## 3. 区域（BattlegroundZone）

| 能力 | 状态 | 说明 |
|------|------|------|
| 触发时机 `enter` / `end_turn` | 已支持 | `zoneRules.ts`；进入或回合结束结算 |
| 伤害骰式 / 固定伤害 | 已支持 | 每次触发重掷 |
| 区域豁免（半伤/免伤） | 已支持 | 无回合上下文时按目标豁免加值 |
| 持续时间 / 可移动 | 已支持 | 四向平移 |
| 形状 | 部分 | 仅正方形半径；墙体/直线区域未建模 |
| 移动触发（每 5 尺） | 缺口 | 荆棘丛生类需要移动扣血钩子 |
| 延迟引爆 | 缺口 | 延迟爆裂火球需要计时器 |

## 4. 专注与回合

| 能力 | 状态 | 说明 |
|------|------|------|
| 专注维持 / 断专注 | 已支持 | `CombatSession.concentration` + `concentration_maintain` 待办 |
| 专注联动状态结束 | 已支持 | `concentration.statusIds` |
| 回合待办 TurnTodo | 已支持 | `combatStore.addTurnTodo` / `TurnTodoBoard` |
| 状态回合 tick / 重复豁免 | 已支持 | `statusFlowRules.ts` / `useStatusTurnEffects.ts` |

## 5. 剩余批次缺口索引

| 里程碑 | 法术 | 主要缺口 |
|--------|------|----------|
| M1 B2a（已完成） | 酸液飞溅、警戒箭阵、箭如雨下、万箭齐发、海啸术 | 逐目标免伤（`noDamageOnSave`）、触发式区域、区域 DC 回落已支持；海啸术以 50 尺水域简化，墙体/直线几何归 M3 |
| M2 B2b 多类型/固定值（已完成 10 条） | 冰风暴、焰击术、湮灭波、流星爆、信仰守卫、解离术、死亡一指、阳炎射线、阳炎爆、棘雹术 | 多类型（`damageComponents`）、固定值（`scaled_effect`/固定 `value`）、状态仅对豁免失败者生效（消费端 `isNegated` 复用）、攻击+豁免混合（`if attack_roll` 命中后接豁免）均已支持；摄魂术非官方法术剔除，重伤术（降生命上限）移入 M3 |
| M3 B2b 持续区域（4a 7 + 4b 3 + 4c 2 + 4d-1 1 + 4b' 1 已完成） | 已完成区域：月华之光、炽焰法球、召雷术、灵体卫士、死云术、疫病虫群、焚云术。已完成直线墙：火墙术、剑刃护壁、棘墙术、冰墙术（平面板块化）。已完成区域附加状态：艾伐黑触手、操控水体（`statusOnFail` + `zoneStatusOnEvent`）。已完成重复豁免伤害：魅影杀手（`save.failDamage`）。待办：怪影杀手、复仇风暴、重伤术 | 4a zone、4b 线状+zoneCellsFromArea、4c zone 失败附加状态、4d-1 状态重复豁免失败伤害、4b' 板块线状解析均已支持；缺口：4d-2 群体逐目标状态门控（怪影）+多模式轮换（复仇风暴）、4e 重伤术降生命上限+「不降至1以下」下限 |
| M4 B3 | 魔法飞弹、匕首之云、灼热金属、荆棘丛生、哈达之欲、延迟爆裂火球、禁制术 | 自动多镖、移动触发、困难地形、延迟引爆、仪式声明 |
| M5 B1 剩余 | 灵体武器、马友夫强酸箭、汲血之触、魔邓肯忠犬、魔邓肯之剑 | 重复攻击、未命中半伤+延迟、召唤物 |
| M6 B4 剩余 | 英雄宴、神莓术 | 最大生命修饰、造物/消耗、中毒免疫 |
| M7 B5（16/18 完成） | 被动 9：神恩、猎人印记、脆弱诅咒、魔化武器、元素武器、十字军披风、火焰刀、橡棍术、闪电箭矢；斩击 7：捕获打击、激愤斩、雷鸣斩、印记斩、致盲斩、惊惧斩、放逐斩；待办：变身术/降咒 | 武器增益引擎已支持：`weapon_buff` 状态通道（`flowCompiler` 分支 + `weaponBuffRules` 只读派生 + `attackRiders.autoApply/flatDamage`），命中加值并入 `getAttackBonus`、附加伤害骰/固定加值经 rider 管线并入伤害分量、武器骰变更（`weaponDiceOverride`）/伤害类型覆盖（`damageTypeOverride`）经 `CombatDamageModal` 替换、`targetMark` 仅命中被标记者、`appliesTo` 区分近/远；斩击族：命中触发豁免（`save.dc` 按施法者法术豁免 DC 固化、失败挂标准条件/残留待办）+ `oneShot` 命中解消 + `weaponExtraDicePerLevel` 升环扩骰，落地走 `applyWeaponBuffRiderEffects`；缺口：变身术（形态数据）、降咒（多诅咒选项） |
| M8 B7（已完成 3 条） | 魔能爆、灼热射线、致病射线 | 多段攻击引擎已支持：`attack_roll` 的 `segments`/`segmentScale`（spell_level 升环 +段、caster_level 戏法档位）+ `scaled_effect.damagePerHit`（按命中段数逐段掷伤害合计），逐目标 `hitCount`；致病射线走单段「命中→伤害→体质豁免→中毒」既有链路 |

## 6. 验证命令

```bash
node scripts/flow-seed-progress.mjs
npm run flow-seed
npm run validate-flow-seed
npx tsc -p tsconfig.app.json --noEmit
npm run build

NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-flow-seed.cjs
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-out-of-combat-cast.cjs
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-passive2.cjs
```
