# 需求实施计划 — 法术流程种子后续开发

> 基线：44 条种子流程已入库（B1 10/15、B2a 23/23、B2b 0/28、B3 0/7、B4 11/13、B5 0/18、B7 0/3），`probe-flow-seed` 738/738。
> 剩余 63 条：B2b 28、B3 7、B1 5、B4 2、B5 18、B7 3。
> 排序原则：先补数据可表达的批次，再补引擎能力；同一阶段内先做 3–5 条模板再铺量。

- [x] 1. 基线与能力审计
  - 为 `catalog.json` 增加 `subBatch` 字段（`B2a` / `B2b` / `B3` / `B5` / `B7`），并新增脚本按子批次输出「已做 / 剩余」清单，作为批次进度唯一口径。
    - 已落地：`catalog.json` 补 `B1/B2a/B2b/B3/B4a/B4b/B5/B7`；新增 `scripts/flow-seed-progress.mjs`（`npm run flow-seed-progress`，支持 `--json`）。
  - 新增 `capability-matrix.md`：逐项标注 11 种 `FlowNodeType`、`effectType`（damage/healing/status/zone/forced_move/remove_status/temp_hp/full_heal/healing_pool/check_modifier/advantage）、区域触发时机（enter/end_turn）、专注、TurnTodo 的「已支持 / 缺口 / 验证探针」。
    - 已落地：`capability-matrix.md`（节点 10 种 + 效果 11 种 + 区域/专注/回合 + 里程碑缺口索引）。
  - 扩展 `probe-flow-seed.cjs` 为批次分组断言：种子可见、`findPublishedBySpellId`、编译图骨架、效果落地；新增批次只追加断言组，不改旧断言。
    - 已落地：新增 `SEED_BATCH` 分组断言（B1/B2a/B4a/B4b 计数 + 每条 `cast_start`/`cast_end` 骨架）。
  - 固化批次验收命令：`npm run flow-seed && npm run validate-flow-seed && npx tsc -p tsconfig.app.json --noEmit && npm run build`，并跑 `probe-flow-seed` 与两条冒烟。
    - 已落地：`capability-matrix.md` §6 与 `progress.md` 验证命令。
  - [ ]* 为 `spellFlowBindingResolver` 与子批次清单补单元/属性测试（云绑定优先、种子兜底、计数幂等）。

- [x] 2. B2a 收尾（5 条）
  - 酸液飞溅（2 目标、无半伤、逐目标豁免）、警戒箭阵（进入/回合结束触发区域）、箭如雨下（区域豁免）、万箭齐发（区域豁免）、海啸术（区域 + 重复豁免 + 倒地）。
  - 引擎核对：`select_target` 多体/区域、`saving_throw` 逐目标结果、`scaled_effect.halfDamageOnSave`、区域 enter/end_turn 触发；缺失项以合成流程探针先验证。
  - 门禁：5 条流程 + 混合豁免断言 + 全量探针。
  - 已落地：
    - `acid-splash`：多体 + `saving_throw` 步骤 + `scaled_effect`（caster_level 1/2/3/4d6，`noDamageOnSave` 逐目标免伤）。
    - `cordon-of-arrows` / `tsunami`：自身 + `apply_effect zone`（`zoneRadius` 6/5 格，`zoneSaveDC` 留空回落施法者 DC）。
    - `conjure-barrage` / `conjure-volley`：区域 group + 豁免 + `apply_effect`（3d8/8d8，`halfDamageOnSave`，`damageTypeOptions` 穿刺/挥砍/钝击默认穿刺）。
    - 引擎新增：`applyValueToTargets` 的 `noDamageOnSave`（多目标逐目标免伤，混合豁免不漏结算）；`scaled_effect`/`apply_effect` schema 与 `flowDescribe` 同步；`resolveCasterSaveDC` 助手（saving_throw 与 zone 共用）。
    - 简化说明：`tsunami` 以 50 尺半径水域表现水墙，长/高 300 尺、逐轮伤害衰减、50 尺推移由 DM 裁定；墙体/直线几何与逐轮衰减归入第 4 项（B2b 持续区域）。
  - 门禁：`probe-flow-seed` 738/738、`probe-out-of-combat-cast` 24/24、`probe-passive2` 45/45、`sh scripts/qbuild.sh` BUILD OK。

- [x] 3. B2b 多类型 / 固定值（收录 10 条；摄魂术非官方法术已剔除；重伤术移入 M3）
  - 冰风暴、焰击术、湮灭波、流星爆（多伤害类型）；信仰守卫（固定 20）；解离术、死亡一指、重伤术、摄魂术（固定加值/降上限）；阳炎射线、阳炎爆、棘雹术（攻击+豁免混合）。
  - 引擎核对：`apply_effect.damageComponents` 多类型、`scaled_effect.tiers` 固定值、`harm` 最大生命降低、`hail-of-thorns` 攻击与豁免混合、`damageTypeOptions` 施法时选型。
  - 门禁：12 条流程 + 多类型/固定值/降上限断言 + 全量探针。
  - 已落地（10/12）：
    - 多类型：`ice-storm`(2d8 钝击+4d6 寒冷，困难地形区域)、`flame-strike`(4d6 火焰+4d6 光耀)、`destructive-wave`(5d6 雷鸣+5d6 光耀，倒地状态)、`meteor-swarm`(20d6 火焰+20d6 钝击)。
    - 固定值：`guardian-of-faith`(固定 20 光耀，成功减半)。
    - 固定加值：`disintegrate`(10d6+40，升环 +3d6)、`finger-of-death`(7d8+30)。
    - 区域+目盲：`sunbeam`(6d8 光耀，失败目盲 untilNextTurn)、`sunburst`(12d6 光耀，失败目盲 10 回合 + 每回合体质豁免)。
    - 攻击+豁免：`hail-of-thorns`(攻击命中后敏捷豁免 1d10 穿刺，成功减半)。
    - 引擎/校验：`flow-editor/validation.ts` 增加「多类型分量已填则 value/damageType 免必填」；目盲/倒地等状态仅对豁免失败目标生效复用既有消费端 `isNegated` 过滤（status 节点无 `halfDamageOnSave` 即被成功者过滤）。
    - 多类型分量 schema 既有（`types/flow.ts` `damageComponents` + `rollEffectComponents`），本批首次实装种子。
  - 待办（2 条）：
    - `harm`：缺「伤害不降至 1 以下」下限与「豁免失败按暗蚀伤害减损生命上限（1 小时/移除疾病还原）」；需新增引擎效果与落地/还原机制。
    - `摄魂术`：种子库中无此法术（`grep 摄魂` 无命中），疑为笔误或非 PHB 2014，暂缓。
  - 门禁：`probe-flow-seed` 899/899、`sh scripts/qbuild.sh` BUILD OK。
  - 收尾：`摄魂术`非官方命名，从清单剔除；`harm`（降生命上限）移入 M3，见第 4 项。本项完成 10 条。

- [ ] 4. B2b 持续区域 / 重复豁免（16 条 + 重伤术）
  - 月华之光、炽焰法球、召雷术、灵体卫士、火墙术、艾伐黑触手、魅影杀手、死云术、疫病虫群、冰墙术、剑刃护壁、棘墙术、焚云术、复仇风暴、怪影杀手、操控水体；重伤术（自 M2 移入）。
  - 引擎核对：持续区域伤害骰式与豁免、`statusSaveAbility/statusSaveDC/statusSaveEnds` 重复豁免、专注维持与断专注、墙体/直线区域几何、施法时伤害类型选择。
  - 新增引擎缺口（重伤术）：伤害「不降至 1 以下」下限 + 豁免失败按暗蚀伤害减损生命上限（1 小时或移除疾病还原，需落地/还原机制）。
  - 门禁：16+1 条流程 + 回合 tick/重复豁免/专注/降上限断言 + 全量探针。
  - [x] 4a 可移动/伤害区域（7 条，`apply_effect zone`，已合并推送）：月华之光（2环·2d10光耀·感知·10轮·可移）、炽焰法球（2环·2d6火焰·敏捷·10轮·可移）、召雷术（3环·3d10闪电·敏捷）、死云术（5环·5d8毒素·体质·20尺·可移）、疫病虫群（5环·4d10穿刺·体质·20尺）、灵体卫士（3环·3d8光耀·感知·15尺·可移·跟随施法者）、焚云术（8环·10d8火焰·敏捷·20尺·可移）。SIMPLIFY：困难地形/重度遮蔽由 DM 裁定，区域几何以所选目标为中心。
  - [x] 4b 直线墙体 3 条（已合并推送）：火墙术（60尺线·5d8火焰·敏捷·半伤）、剑刃护壁（100尺线·6d10挥砍·敏捷·半伤）、棘墙术（60尺线·7d8挥砍·敏捷·半伤）。增强 `aoeShapes.parseAoeSpec` 识别「直线型/直墙/笔直」+「长X尺/厚Y尺」→ 线状规格；流程用 `select_target mode=area areaMode=zone` + `apply_effect zone zoneCellsFromArea`。SIMPLIFY：环形墙、伤害侧、掩护、困难地形、穿行消耗由 DM 裁定。
  - [x] 4b' 冰墙术（简化版已合并推送）：以「十个 10 尺×10 尺方板块」平面墙线状区域表现（100 尺线、厚 1 尺），成型时范围敏捷豁免失败 10d6 寒冷、成功减半（`zoneType=custom`+`cold`+`zoneCellsFromArea`）。增强 `parseAoeSpec` 识别「N 个 A 尺×A 尺方板块」→ 线状（支持中文数字数量解析 `parsePanelCount`）。SIMPLIFY：半球/球状形态、墙段 AC12/30HP 破碎、破碎后残留寒气 5d6 由 DM 裁定。
  - [x] 4c 区域内状态 2 条（已合并推送）：艾伐黑触手（20 尺方形·3d6 钝击·敏捷半伤 + 失败附加束缚）、操控水体（漩涡模式·2d8 钝击·力量半伤 + 失败附加束缚）。引擎：`BattlegroundZone.statusOnFail` + 纯函数 `zoneRules.zoneStatusOnEvent`（仅自动豁免失败返回状态 id）+ `useZoneEffects` 在区域触发点 `globalStatusManager.applyEffect`（同状态已存在则不重复叠加，时长随 `durationRounds`）；`apply_effect` 增 `zoneStatusOnFail` 配置，`parseAoeSpec` 识别「N 尺方形」→立方。SIMPLIFY：挣脱动作、拖入位移、困难地形、其余模式由 DM 裁定。
  - [x] 4d-1 魅影杀手（单目标重复豁免失败受伤，已合并推送）：初次感知豁免失败附加「恐慌」，`StatusFlowSpec.save.failDamage` 新增「每回合结束感知复豁失败受 4d10 心灵、成功结束」；`apply_effect` 增 `statusSaveFailExpr` / `statusSaveFailDamageType`；`useStatusTurnEffects` 在重复豁免失败时结算伤害。
  - [ ] 4d-2 多目标/多模式重复豁免（怪影杀手、复仇风暴）：怪影为 30 尺球群体恐慌+每回合复豁，需逐目标状态门控（当前 `saving_throw` 混合结果走 `partial` 不落任一分支，止损于群体只有全成功/全失败）；复仇风暴为多模式轮换（酸雨/雷击/冰雹）+耳聋，需计时器/多阶段引擎。暂缓。
  - [ ] 4e 重伤术降生命上限：见上「新增引擎缺口」。

- [ ] 5. B3 自动命中 / 区域持续（7 条）
  - 魔法飞弹（自动多镖）、匕首之云、灼热金属、荆棘丛生、哈达之欲、延迟爆裂火球、禁制术。
  - 引擎缺口：延迟结算计时器、移动触发区域伤害、困难地形移动消耗、自动多目标、仪式/声明型占位。
  - 门禁：7 条流程 + 延迟/移动触发/多目标断言 + 全量探针。

- [ ] 6. B1 剩余（5 条）
  - 灵体武器、汲血之触（附赠/动作重复攻击）、马友夫强酸箭（未命中半伤 + 延迟伤害）、魔邓肯忠犬、魔邓肯之剑（召唤物）。
  - 引擎缺口：重复攻击动作、延迟伤害、召唤物 token 生命周期（与 `multiattack-sequence` / `reaction-engine` 对齐）。
  - 门禁：5 条流程 + 重复攻击/延迟/召唤断言 + 全量探针。

- [ ] 7. B4 剩余（2 条）
  - 英雄宴（生命上限 +2d10、中毒免疫、中毒豁免优势、持续时长）、神莓术（造物 10 颗、食用治疗 1 点）。
  - 引擎缺口：最大生命修饰与过期还原、物品创建/消耗、免疫与豁免优势状态。
  - 门禁：2 条流程 + 上限还原/物品消耗断言 + 全量探针。

- [ ] 8. B5 武器 / 攻击增益（18 条）— 已完成 16/18（被动 9 + 斩击 7），剩尾 2（变身术、降咒）
  - 捕获打击、激愤斩、雷鸣斩、猎人印记、神恩、脆弱诅咒、印记斩、火焰刀、元素武器、十字军披风、致盲斩、闪电箭矢、降咒、惊惧斩、放逐斩、变身术、魔化武器、橡棍术。
  - 引擎缺口：新增武器增益效果（命中加值/伤害加值/附加伤害骰/伤害类型覆盖/武器骰变更）、与 `attackRiders` 和 `CombatAttackModal` 接线、专注与法位消耗、命中后消耗式斩击。
  - 门禁：18 条流程 + 命中加值/附加伤害/消耗断言 + 全量探针。
  - [x] 被动子族引擎 + 9 条：`weapon_buff` 通道（`flowCompiler.executeApplyEffectNode` 分支 + `statusLibrary` 载体 + `data/weaponBuffRules.ts` 只读派生 + `attackRiders.autoApply/flatDamage` + 弹窗接线）；神恩、猎人印记、脆弱诅咒、魔化武器、元素武器、十字军披风、火焰刀（武器骰 3d6+火焰覆盖）、橡棍术（武器骰 1d8）、闪电箭矢（远程 4d8 闪电+类型覆盖）。武器骰/类型覆盖经 `CombatDamageModal.weaponDiceOverride/weaponDamageTypeOverride` 消费。v21（80 条，hash `cf450046d4328e0d`），`probe-flow-seed` 1311/1311、validate/build OK。
  - [x] 斩击子族引擎 + 7 条：`WeaponBuffEffectConfig` 增 `save`（命中触发豁免 abilityLabel/dc/failStatus/failLabel/durationRounds/todo）/`oneShot`/`residualTodo`；`flowCompiler` 增 `weaponSaveAbility`（DC 按施法者法术豁免 DC 固化）/`weaponSaveFailStatus`/`weaponSaveFailLabel`/`weaponSaveDuration`/`weaponSaveTodo`/`weaponExtraDicePerLevel`+`weaponSpellBaseLevel`（按 `castSlotLevel` 升环扩骰）/`weaponOneShot`/`weaponResidualTodo`；`weaponBuffRules` 合成带 `save`+`weaponBuffInstanceId` 的 autoApply rider + 新增 `applyWeaponBuffRiderEffects`（命中结算豁免挂状态/残留待办 + oneShot 解消，与 `applyAttackRiders` 并行互不重复）；`AttackRiderOption/Selection` 增 `weaponBuffInstanceId`、`CombatDamageModal` 回传、`CombatSession.onApplyDamage` 命中后调用。流程：捕获打击、激愤斩、雷鸣斩、印记斩、致盲斩、惊惧斩、放逐斩。v22（87 条，hash `aa1f6f457b62211b`），`probe-flow-seed` 1421/1421、validate/build OK。SIMPLIFY 见 `simplify-list.md`。
  - [ ] 剩余 2 条：变身术（需形态数据，暂缓）、降咒（多诅咒选项）。

- [x] 9. B7 多段 / 射线（3 条，已合并推送）
  - 魔能爆、灼热射线、致病射线。
  - 引擎能力（`attack_roll` 多段）：
    - `attack_roll` 新增 `segments`（基准段数）、`segmentScale`（none/spell_level/caster_level）、`segmentBaseLevel`/`segmentPerLevel`（升环 +段）、`segmentCasterTiers`（戏法等级档位，如 `5:2,11:3,17:4`）。逐段各投一次 d20，逐目标写 `hitCount` 并汇总到 `context.segmentHits`；混合命中状态为 `partial`，线性流向（`on_complete`）仍进入伤害。
    - `scaled_effect` 新增 `damagePerHit`：按上一攻击节点逐目标命中段数，每命中一段各掷一次本骰式后合计（每段独立伤害）。`applyValueToTargets` 增 `amountByTarget` 覆盖单分量伤害。
  - 流程：魔能爆（`caster_level` 档位段数×1d10 力场，单目标）、灼热射线（3 段·`spell_level` 升环 +1 段·每段 2d6 火焰）、致病射线（单段·命中 2d8 毒素 + 体质豁免失败中毒至下一回合结束）。
  - SIMPLIFY：多段射线分别瞄准不同目标由 DM 裁定（流程默认全部对准所选目标）。
  - 门禁：3 条流程 + 段数/逐段命中/升环增段/按命中段数结算断言 + 全量探针（1169/1169）。

- [ ] 10. 收尾与文档
  - 流程编辑器种子只读徽标 / 删除墓碑 / 团组私有覆盖（按投入产出评估）。
  - 更新 `progress.md` 阶段状态与已决策、`catalog.md` 批次完成标记、`docs/generated` 相关模块概述。
  - 全量回归：`probe-flow-seed`、`probe-out-of-combat-cast`、`probe-passive2`、`npm run build`，合并推送 main。
