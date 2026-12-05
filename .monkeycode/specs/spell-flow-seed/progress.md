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

1. B4b 剩余：英雄宴（生命上限 +2d10，需 maxHp 修饰与状态过期还原）、神莓术（造物生成 10 颗浆果，需物品创建/消耗引擎）；当前按 DM 裁定，不建流程。
2. 恢复 B1：剩余 4 条挂起：灵体武器/汲血之触（持续或重复攻击）、马友夫强酸箭（未命中半伤 + 延迟伤害）、魔邓肯忠犬/之剑（召唤物）。
3. B2a 剩余 5 条挂起：`酸液飞溅`（2 目标无半伤，需逐目标豁免分支）、`警戒箭阵`（触发式持续箭阵）、`箭如雨下` / `万箭齐发`（伤害类型随材料变化）、`海啸术`（持续水墙 + 重复豁免）。
4. 按 `catalog.md` / `catalog.json` 继续：B2b（28）→ B3（7）→ B5（18），再回头补 B1/B2a 剩余。
5. 每批先做 3–5 条验证模板，再批量补 `src/data/flows/spell/<环阶>/*.flow.json`，同步跑 `npm run flow-seed` + 探针。
6. B7（魔能爆/灼热射线/致病射线）等引擎逐段结算；B6/B8 约 253 条维持声明 + DM 裁定。
7. 后续可选项：种子流程编辑器只读徽标 / 删除墓碑 / 团组私有覆盖。
