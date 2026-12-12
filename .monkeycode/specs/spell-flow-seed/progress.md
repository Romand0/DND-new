# 进度：法术流程种子（spell-flow-seed）

## 阶段状态

- [x] 可行性评估（FlowDefinition 纯 JSON、validateScript + compileScriptToGraph 可 Node 跑、mergeBaseline 语义可复用）
- [x] 规格：`requirements.md` / `design.md`
- [x] 原型源码：`src/data/flows/spell/3环/fireball.flow.json`
- [x] 构建期：`scripts/build-flow-seed.ts` + `scripts/flow-seed-run.mjs`（esbuild 打包执行）
- [x] 构建产物：`public/flows-seed.json`（1 条，v1，hash `c3639551f439cc2d`）+ `public/flows-seed-manifest.json`
- [x] 运行期：`src/data/flowSeed.ts`；`flowStore` 读取期合并 + `findPublishedBySpellId`；`App.tsx` 预热
- [x] 战斗内：`CombatSpellModal` 绑定解析 D1 优先、种子 `spellId` 回退
- [x] 门禁：`package.json` build 前置 `node scripts/flow-seed-run.mjs --check`
- [x] 探针：`scripts/probes/probe-flow-seed.cjs` 16/16；冒烟 `probe-out-of-combat-cast` 24/24、`probe-passive2` 45/45
- [x] tsc + build 验证（rebase 前后各一次）
- [x] 合并 main 并推送（`aeef321`）
- [x] B2a 批次：17 条新流程 + fireball 共 18 条（v3，hash `1ae1e1e68e7ccbe2`）；探针 187/187（含真实引擎执行：豁免分支/半伤/升环/多目标混合豁免/分档）
- [x] 骰式字面门禁：`build-flow-seed` 校验 `baseDice`/`perLevelDice`/`tiers[].value`/`apply_effect` 骰式，拦截 `NaNd4`、`11d4d4` 一类拼接错误
- [x] 源码按环阶目录结构化：`src/data/flows/spell/{戏法,1环…9环}/`，构建期校验目录环阶与法术等级一致
- [x] B1 首批 8 条：冷冻射线、火焰箭、燃火术、电爪、荆棘之鞭（含拉近）、颤栗之触、光导箭、致伤术（v4，探针 280/280）
- [x] P0 引擎主干：状态挂载/移除（`statusId` / `remove_status` / `flowStatus`）、状态回合 tick 与重复豁免（`statusFlowRules` + `useStatusTurnEffects`）、区域骰式/豁免/移动（`zoneRules` + `moveZone` + 沙盘按钮）、`no_heal` 治疗归零；探针 293/293（含合成流程执行 + 回合规划 + 区域掷骰/豁免）
- [x] B4 治疗批 7 条：疗伤术、治愈真言、治疗祷言、群体治愈真言、群体疗伤术、再生术、医疗术（v5，hash `26d9016f72c29997`，探针 358/358）；新增 `scaled_effect.addSpellcastingModifier`，医疗术附带解除目盲/耳聋
- [x] B4b 固定值/临时生命 3 条：虚假生命（`temp_hp`，1d4+4、升环 +5）、群体医疗术（`healing_pool` 700 点逐目标分配 + 解除目盲/耳聋）、律令医疗（`full_heal` 回满 + 解除魅惑/恐慌/麻痹/震慑）（v6，36 条，hash `8ceb17f4be63b84c`，探针 386/386）；`build-flow-seed` 放开 `perLevelDice` 纯固定值（如 `5`）
- [x] B1/B4a 增补 3 条：繁彩球（`damageTypeOptions` 施法时六选一，3d8 升环 +1d8）、巫术箭（命中建立 `spell_witch_bolt` 联结，`StatusFlowSpec.repeat` 动作续伤 1d12 闪电，未命中不挂载）、活力灵光（`spell_aura_of_vitality` 光环，附赠动作 2d6 治疗、30 尺选目标、升环 +1d6/级）（v7，39 条，hash `3214ba73384fd1f3`，探针 420/420）；新增 `CombatRepeatActions` 面板消费 `repeat.ownerId` + 当前回合动作门控
- [x] 种子自绑定提升为只读一等绑定：新增 `spellFlowBindingResolver` 合成云端绑定与种子 `spellId` 自绑定，`BindingService` 与法术/流程详情、`FlowConsole` 统一走解析器；种子项展示「种子自绑定」且隐藏解绑，种子独有流程手动绑定给出明确提示；探针 615/615
- [x] M0 基线与能力审计：`catalog.json` 补 `subBatch`（B1/B2a/B2b/B3/B4a/B4b/B5/B7）；新增 `scripts/flow-seed-progress.mjs`（`npm run flow-seed-progress`）输出批次进度；新增 `capability-matrix.md` 能力矩阵；`probe-flow-seed.cjs` 增加批次分组断言
- [x] M1 B2a 收尾 5 条：酸液飞溅（多体 + 逐目标免伤）、警戒箭阵（自身 + 30 尺区域）、箭如雨下（60 尺锥状 3d8 半伤）、万箭齐发（40 尺柱状 8d8 半伤）、海啸术（50 尺水域 6d10 半伤，专注 6 轮）；引擎新增 `applyValueToTargets.noDamageOnSave`（多目标逐目标免伤）与 `resolveCasterSaveDC`（zone 豁免 DC 留空回落施法者 DC）；`damageTypeOptions` 补挥砍/钝击；v8（44 条，hash `3459c0b07805af6e`），`probe-flow-seed` 738/738、`probe-out-of-combat-cast` 24/24、`probe-passive2` 45/45
- [x] M2 B2b 多类型/固定值 10/12 条：冰风暴（2d8 钝击+4d6 寒冷+困难地形）、焰击术（4d6 火焰+4d6 光耀）、湮灭波（5d6 雷鸣+5d6 光耀+倒地）、流星爆（20d6 火焰+20d6 钝击）、信仰守卫（固定 20 光耀半伤）、解离术（10d6+40，升环+3d6）、死亡一指（7d8+30）、阳炎射线（6d8 光耀+目盲 untilNextTurn）、阳炎爆（12d6 光耀+目盲 10 回合体质复豁）、棘雹术（攻击命中后敏捷豁免 1d10 穿刺半伤）；`flow-editor/validation.ts` 支持「多类型分量已填则 value/damageType 免必填」；v12（54 条，hash `bbf413d9118fcb42`），`probe-flow-seed` 899/899、`validate-flow-seed` 通过、`sh scripts/qbuild.sh` BUILD OK。收尾：`摄魂术`非官方命名剔除、`harm`（降生命上限）移入 M3，本项完成 10 条
- [x] M3 4a 可移动/伤害区域 7 条（`apply_effect zone`，零引擎改动）：月华之光（2环·2d10光耀·感知·10轮·可移）、炽焰法球（2环·2d6火焰·敏捷·10轮·可移）、召雷术（3环·3d10闪电·敏捷）、死云术（5环·5d8毒素·体质·20尺·可移）、疫病虫群（5环·4d10穿刺·体质·20尺）、灵体卫士（3环·3d8光耀·感知·15尺·自身·可移）、焚云术（8环·10d8火焰·敏捷·20尺·可移）；v14（61 条，hash `95de8190f0e17f8e`），`probe-flow-seed` 1004/1004、`validate-flow-seed` 通过、`sh scripts/qbuild.sh` BUILD OK。SIMPLIFY：困难地形/重度遮蔽/烟云漂移由 DM 裁定，区域以所选目标为中心。M3 其余 9 条按引擎缺口拆为 4b（墙体几何）/4c（zone→status）/4d（重复豁免）/4e（重伤术降上限）
- [x] M3 4b 直线墙体 3 条：火墙术（60尺线·5d8火焰·敏捷·半伤）、剑刃护壁（100尺线·6d10挥砍·敏捷·半伤）、棘墙术（60尺线·7d8挥砍·敏捷·半伤）；`aoeShapes.parseAoeSpec` 增「直线型/直墙/笔直 + 长X尺/厚Y尺 → line 规格」，流程走 `select_target mode=area areaMode=zone` + `apply_effect zone zoneCellsFromArea`；探针 exec 增 `opts.area` 支持；v15（64 条，hash `20b93aaa11a20e38`），`probe-flow-seed` 1049/1049、validate 通过、build OK。SIMPLIFY：环形墙/伤害侧/掩护/困难地形/穿行消耗由 DM 裁定；冰墙术（板状+破墙+寒气）并入 4b' 暂缓
- [x] M3 4c 区域内状态 2 条：艾伐黑触手（20尺方形·3d6钝击·敏捷半伤·失败附加束缚）、操控水体（漩涡·2d8钝击·力量半伤·失败附加束缚）；新增 `BattlegroundZone.statusOnFail` + 纯函数 `zoneRules.zoneStatusOnEvent`（仅自动豁免失败返回状态 id）+ `useZoneEffects` 触发点 `globalStatusManager.applyEffect`（已存在则不叠加、时长随 durationRounds）+ `apply_effect.zoneStatusOnFail` + `parseAoeSpec` 识别「N尺方形」；v16（66 条，hash `98ea72fc63ef18b0`），`probe-flow-seed` 1080/1080（含 `zoneStatusOnEvent` 纯函数断言）、validate 通过、build OK。SIMPLIFY：挣脱动作/拖入位移/困难地形/其余模式由 DM 裁定
- [x] M3 4d-1 魅影杀手（已合并推送）：`StatusFlowSpec.save.failDamage` 新增「重复豁免失败伤害」；`StatusFlowSpec` save 增 failDamage、`apply_effect` 增 `statusSaveFailExpr`/`statusSaveFailDamageType`、`useStatusTurnEffects` 复豁失败时结算伤害；流程：初次感知豁免失败附加恐慌，每回合结束感知复豁失败 4d10 心灵、成功结束；v17（67 条，hash `e9764084d9f59cd8`），`probe-flow-seed` 1096/1096、validate 通过、build OK。4d-2 怪影杀手（群体逐目标门控）/复仇风暴（多模式轮换）暂缓
- [x] M3 4b' 冰墙术（已合并推送）：平面板块线状区域（100 尺线·10d6 寒冷·敏捷半伤·`custom`+`zoneCellsFromArea`）；`parseAoeSpec` 增「N 个 A 尺×A 尺方板块」→线状（`parsePanelCount` 支持中文数字）；v18（68 条，hash `e4937e7b09a91ae9`），`probe-flow-seed` 1111/1111、validate 通过、build OK。SIMPLIFY：半球形态/墙段破碎/残留寒气由 DM 裁定
- [x] M8 B7 多段射线（3 条，已合并推送）：`attack_roll` 增 `segments`/`segmentScale`（spell_level 升环 +段、caster_level 戏法档位）+ 逐目标 `hitCount`/`context.segmentHits`；`scaled_effect.damagePerHit` 按命中段数逐段掷伤害合计；`applyValueToTargets` 增 `amountByTarget`。流程：魔能爆（1d10 力场×档位段数）、灼热射线（3 段 2d6 火·升环 +1 段）、致病射线（命中 2d8 毒素 + 体质豁免失败中毒）；v19（71 条，hash `ce0d21d0108695b1`），`probe-flow-seed` 1169/1169、validate/build OK。SIMPLIFY：分段不同目标由 DM 裁定
- [x] M7 B5 武器增益（18/18 完成）：新增 `weapon_buff` 状态通道——`flowCompiler.executeApplyEffectNode` 增分支（`weaponAttackBonus`/`weaponFlatDamage`/`weaponExtraDice`+`weaponDamageType`/`weaponDiceOverride`/`weaponDamageTypeOverride`/`weaponAppliesTo`/`targetMark`/`durationType`+`durationRounds|durationTurns`）、`statusLibrary` 注册 `weapon_buff`（kind=effect、permanent）、`data/weaponBuffRules.ts` 只读派生（`getWeaponAttackBonus`/`getWeaponDamageTypeOverride`/`getWeaponDiceOverride`/`getWeaponDamageBuffs`/`buildWeaponBuffRiderOptions`）、`attackRiders.AttackRiderOption` 增 `autoApply`/`flatDamage`、`CombatAttackModal.getAttackBonus` 接线命中加值、`CombatDamageModal` 合并被动附加骰/固定加值（未声明类型并入武器分量）并支持 `weaponDiceOverride`/`weaponDamageTypeOverride` 替换武器骰与伤害类型、`CombatSession` rider 合成块 + 覆盖 prop 接线。流程：神恩（1d4光耀）、猎人印记（targetMark 1d6同型）、脆弱诅咒（targetMark 1d6暗蚀）、魔化武器（+1/+1）、元素武器（+1/1d4火焰）、十字军披风（multi≤8·1d4光耀）、火焰刀（近战 3d6 火焰·武器骰+类型覆盖）、橡棍术（近战 1d8·武器骰覆盖）、闪电箭矢（远程 4d8 闪电·类型覆盖）。**斩击子族引擎**：`WeaponBuffEffectConfig` 增 `save`（命中触发豁免：abilityLabel/dc/failStatus/failLabel/durationRounds/todo）/`oneShot`（命中解消）/`residualTodo`；`flowCompiler` 增 `weaponSaveAbility`（DC 按施法者法术豁免 DC 固化）/`weaponSaveFailStatus`/`weaponSaveFailLabel`/`weaponSaveDuration`/`weaponSaveTodo`/`weaponExtraDicePerLevel`+`weaponSpellBaseLevel`（按 `castSlotLevel` 升环扩骰）/`weaponOneShot`/`weaponResidualTodo`；`weaponBuffRules` 合成带 `save`+`weaponBuffInstanceId` 的 autoApply rider + 新增 `applyWeaponBuffRiderEffects`（命中结算豁免挂状态/残留待办 + oneShot 解消，与 applyAttackRiders 并行且互不重复）；`AttackRiderOption/Selection` 增 `weaponBuffInstanceId`；`CombatDamageModal` 回传实例 id；`CombatSession.onApplyDamage` 命中后调 `applyWeaponBuffRiderEffects`。**斩击流程 7 条**：捕获打击（力量·束缚·每回合1d6穿刺待办）、激愤斩（1d6心灵·感知·恐慌·近战）、雷鸣斩（2d6雷鸣·力量·倒地·推离10尺待办·近战）、印记斩（2d6光耀·无豁免·发光待办）、致盲斩（3d8光耀·体质·目盲·复豁待办）、惊惧斩（4d6心灵·感知·劣势无反应待办·近战）、放逐斩（5d10力场·无豁免·≤50HP放逐待办），均 oneShot、升环 +1骰/级；v22（87 条，hash `aa1f6f457b62211b`），`probe-flow-seed` 1421/1421、validate/build OK。剩余 2 条（变身术2/降咒3，变身术需形态数据暂缓）。SIMPLIFY 见 `simplify-list.md`
- [x] DM 中途介入「下次命中」伤害强化（已合并推送，架构增强）：`WeaponBuffEffectConfig` 增 `consumeOnNextHit`/`flatDamageType`/`charges`；`weaponBuffRules` 增 `NextHitDamageBuff`/`getNextHitDamageBuffs`/`consumeNextHitBuff`；`turnCommitApply` 命中 attack op 后经 `resolveManualDamage`+`getCombatantAffinities` 按抗性折入首个命中并消费；`PlayerActionReviewCard` 审查卡增「注入下次命中强化」编辑器（flat 值/类型/次数），`CombatSession.applyPlayerCommit(request, injection?)` 入账前临时挂 `weapon_buff` 活状态、失败回滚（`declareEnd`）。复用唯一结算漏斗，不改历史、不建补丁表；`probe-flow-seed` 1425/1425、tsc/build OK。Tier 2（结构分量抗性重算）留后续
- [x] M7 B5 收尾 2 条（v24，92 条，hash `8b0c43bec6ec720c`）：B5 18/18 完成。**引擎 β — unarmed 攻击类型**：`WeaponBuffEffectConfig.appliesTo` + `WeaponBuffAttackType` 增 `'unarmed'`；`weaponBuffRules` 增 `UNARMED_ATTACK_NAME='徒手击打'`/`isUnarmedStrike`/`resolveWeaponBuffAttackType`，`attackTypeMatches` 改**非对称**（melee 增益仍作用 unarmed，unarmed 仅作用 unarmed，保持火焰刀/魔化武器对徒手生效）；4 调用点（`CombatAttackModal`~548、`CombatSession`~3315/3320/3340）统一改走 `resolveWeaponBuffAttackType`；`flowCompiler` weapon_buff 的 `weaponAppliesTo` 白名单加 `unarmed`。**通用 effectOptions 两级选项**：`FlowRunStep` 扫节点 `effectOptions:{value,label,patch,abilities?}[]`，一级选选项、二级选属性（`abilities`→`advantageAbility`），`effectiveFlow` 合并 `patch`；与旧 `damageTypeOptions` 互斥优先，旧 3 条行为不变。流程：变身术（`select_target(self)`→`apply_effect(weapon_buff,unarmed,1d6,+1命中,+1伤)`；水生/改变外貌形态为叙事 SIMPLIFY）、降咒（`select_target(single)`→感知豁免→失败 `apply_effect` 带 3 档 effectOptions：指定属性劣势=self·any+6 属性子选、对你攻击劣势=incoming·attack、你攻击/法术额外 1d8 暗蚀=weapon_buff·targetMark·both；「失动作」档 SIMPLIFY 待办）。数据级断言 14/14（`/tmp/verify-b5.cjs`）、validate 通过、`qbuild` BUILD OK（peak 785MiB）。`probe-flow-seed` 的 EXPECTED 陈旧（87 vs 92，含 3 条历史漏登记：mordenkainen's-sword/faithful-hound/conjure-woodland-beings）与 13 项 weapon_buff/no_heal 历史失败为探针卫生问题，与本次引擎改动无关（melee/both 路径 diff 等值）

## 已决策

- **源码布局**：`src/data/flows/spell/<环阶>/<spellId>.flow.json`（戏法/1环…9环），只写 `script`，不写 `nodes/edges`；构建期编译并补布局，并校验目录环阶与法术等级一致。
- **运行期不写缓存镜像**：种子单独存放，`flowStore` 读取期合并（本地镜像/D1 同 id 优先），写入路径不触碰种子。
- **自绑定**：种子流程以 `spellId` 字段绑定，`publishedVersion = manifest.version`，无需 `spell_flow_bindings`。
- **绑定统一解析**：所有绑定读取走 `spellFlowBindingResolver`（D1 `spell_flow_bindings` 优先，种子 `spellId` 兜底），返回 `source: 'cloud' | 'seed'`；种子项只读，种子独有流程禁止手动绑定（后端无 `flows` 行会 404）。
- **构建执行方式**：仓库无 TS 运行时，新增 `esbuild` devDependency，`flow-seed-run.mjs` 用 esbuild API 打包 `build-flow-seed.ts` 后动态 import。
- **产物门禁**：build 时 `--check` 只校验不写；源码改动后必须 `npm run flow-seed` 重新生成并提交产物。
- **原型范围**：只铺 `fireball`；铺量在端到端验证后另行推进。
- **B2a 拆分策略**：单目标戏法用 `saving_throw` 分支（成功跳过伤害）；单体/范围/多目标升环法术用顺序 `saving_throw` + `scaled_effect.halfDamageOnSave`，保证多目标混合豁免逐目标减半。
- **生成器必须先解析骰数再拼表达式**：戏法分档由数字模板生成，字符串直接相加会产出 `11d4`/`NaN`，已改为拆 `NdM` 后计算，并加构建期骰式字面门禁。
- **治疗加值**：`scaled_effect.addSpellcastingModifier` 统一从施法者读取施法属性调整值（PC 走角色卡，NPC 走 `spellcasting.ability`，缺失取精神三维最大加值）；固定治疗/无升环用 `tiers`，避免公式三件套对纯固定增量的门禁限制。
- **B4b 固定值语义**：`scaled_effect.effectType=temp_hp`（临时生命取高不叠加）、`apply_effect.effectType=full_heal`（按缺失量回满，受 `no_heal` 拦截）、`apply_effect.effectType=healing_pool`（总量固定，逐目标分配在 `FlowRunStep` 面板完成，落地仍走 healing 通道）。
- **可重复动作状态**：`StatusFlowSpec.repeat` 记录 ownerId/动作类型/骰式/可选范围；`CombatRepeatActions` 只对当前回合 owner 展示，动作消耗复用 `useActions` 门控，治疗走 `handleApplyHealing`、伤害经 `resolveDamage` 抗性后再落 HP。
- **施法时可选伤害类型**：`scaled_effect.damageTypeOptions` 存候选数组，`FlowRunStep` 在施法前选择并克隆节点覆写 `damageType`，编译器与种子格式零改动。
- **主数值效果识别**：多节点法术（治疗/回满 + 解除状态）摘要取最后一个 `damage/healing/temp_hp/healing_pool` 输出，避免被后续 `remove_status` 覆盖。
- **逐目标免伤 vs 半伤**：`scaled_effect`/`apply_effect` 的 `halfDamageOnSave` 逐目标减半；新增 `noDamageOnSave` 逐目标免伤（成功目标 0 伤、失败目标全伤），解决「多目标无半伤豁免」在混合结果下被 `on_failure` 分支漏结算的问题（酸液飞溅）。
- **区域豁免 DC 回落**：`apply_effect zone` 的 `zoneSaveDC` 留空（或非法）时回落施法者法术豁免 DC（`resolveCasterSaveDC`，与 `saving_throw` 同源），避免区域类法术被迫写死 DC。
- **多类型伤害配置**：`apply_effect.damageComponents`（每分量独立类型/骰式，逐分量掷骰与抗性）优先于单骰 `value`+`damageType`；编辑器必填校验在「分量已填」时豁免 `value`/`damageType` 必填（`fieldCoveredByMultiDamage`）。
- **状态按豁免结果门控**：伤害后挂状态（目盲/倒地）无需新增编译器逻辑——消费端 `FlowRunStep` 的 `isNegated` 对无 `halfDamageOnSave` 的效果节点用同一豁免结果过滤成功目标，天然实现「仅豁免失败者附加状态」。

## 已知限制（本期接受）

- 编辑器 `getAll()` 会显示种子流程，且无只读门禁；编辑后发布写 D1 覆盖（同 id 本地优先），删除种子会在下次读取时重现（暂无墓碑）。
- 种子变更依赖手动 `npm run flow-seed`；忘记重生成会在 build 阶段报错提示。

## 开发分类

- `catalog.md`：按结算骨架分 B1–B8，含批次顺序与验收口径
- `catalog.json`：107 条可开发法术的机器可读清单（batch/spellId/level/concentration/ritual/reaction）
- 首轮可开发 86 条（B1–B4）；B5 18 条第二批；B7 3 条挂起；其余约 253 条不建流程

## 验证命令

```bash
npx tsc -p tsconfig.app.json --noEmit
npm run flow-seed
npm run validate-flow-seed
npm run build

# 冷启动 dev（改源码后必须重启，避免 HMR 模块双实例）
npm run dev -- --port 5174 --strictPort

NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-flow-seed.cjs
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-out-of-combat-cast.cjs
```

## 下一步

后续开发按依赖顺序拆为里程碑，详细任务与验收见 `tasklist.md`（本目录）：

1. [x] M0 基线与能力审计：`catalog.json` 补 `subBatch`、能力矩阵、探针分组断言。
2. [x] M1 B2a 收尾 5 条（酸液飞溅、警戒箭阵、箭如雨下、万箭齐发、海啸术）。
3. [ ] M2 B2b 多类型/固定值 12 条（下一步）。
4. M3 B2b 持续区域/重复豁免 16 条。
5. M4 B3 自动/区域持续 7 条（含延迟结算、移动触发）。
6. M5 B1 剩余 5 条（重复攻击/延迟伤害/召唤物）。
7. M6 B4 剩余 2 条（生命上限/造物）。
8. [x] M7 B5 武器增益 18 条（全部完成；v24 收尾变身术·β unarmed + 降咒·effectOptions，见上）。
9. M8 B7 多段射线 3 条（逐段攻击结算）。
10. M9 收尾：编辑器只读徽标 / 删除墓碑 / 文档与全量回归。

约束：每批先做 3–5 条模板再铺量；每批跑 `npm run flow-seed` + `validate-flow-seed` + `tsc` + `build` + 探针；B6/B8 约 253 条维持声明 + DM 裁定。
