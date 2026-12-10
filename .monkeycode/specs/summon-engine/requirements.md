# 召唤引擎 需求规格（summon-engine）

> 目标：把「召唤生物」立为一等引擎——一次施法即可把 npc 模板实例化为参战者、落到沙盘、进入先攻，并按持续时间/专注/死亡/手动遣散走完整生命周期；落账仍走 `applyTurnCommit` 唯一漏斗。

## 0. 背景与范围

现状缺口：
- B5 尾部的 `魔邓肯忠犬`（Mordenkainen's Faithful Hound）/`魔邓肯之剑`（Mordenkainen's Sword）被标记为「召唤物 token 生命周期」缺口（`spell-flow-seed/tasklist.md` M5）。
- B8 声明型约 160 条含 conjure/summon/creation，目前只做「声明 + DM 裁定」，不建流程。
- 现有基建已具备但未串联：`battlegroundStore.placeToken/removeToken`、`TokenPosition`、`ItemToken` 掉落范式、`CombatSession.handleCreateNpc`、`npcTemplateStore`、`Concentration.statusIds`、`useStatusTurnEffects`、回合推进钩子。

本文只覆盖引擎 core + 2–3 条试点召唤；不做「回合内每步流式往返」（延后 P5）。

## 1. 术语

- **召唤物（Summon）**：由某次施法实例化、与召唤者有关联、带生命周期与归属的参战者。
- **召唤计划（SummonPlan）**：流程 `apply_effect` 产出的待落地规格（模板、数量、时长、专注、控制方、阵营、落位方式）。
- **召唤者（summoner）**：发起该次施法的参战者。
- **召唤组（summonGroupId）**：一次施法产出的多个召唤物共享的批量标识，用于整组到期/移除。

## 2. 功能需求（EARS）

### 2.1 召唤创建

- **R1（事件驱动）** 当流程 `apply_effect` 节点的 `effectType='summon'` 结算成功时，系统应依据 `SummonPlan` 为每个召唤物创建 `Combatant`，并写入 `summonedBy`、`summonGroupId`、`summonSpellId`、`summonExpiresRound`（时长>0 时）、`summonConcentrationLinked`、`controller`、`faction`。
- **R2（状态）** 当召唤物被创建时，系统应把其加入 `record.combatants` 与对应 `rounds`，按先攻重排顺序，并在沙盘为其放置 `TokenPosition`。
- **R3（数据来源）** 当 `SummonPlan` 提供 `summonTemplateId` 时，系统应从 `npcTemplateStore` 取 statblock 实例化；当未提供模板但提供内联 `summonStatBlock` 时，系统应用内联数据实例化。
- **R4（缺省兜底）** 若既无模板也无内联 statblock，系统应跳过该召唤物的生成、在操作日志中记录警告，且不阻断本次结算的其他效果。
- **R5（数量）** 若 `SummonPlan.count > 1`，系统应为每个实例分配唯一 `childId`/参战者 id，并共享同一 `summonGroupId`。

### 2.2 生命周期

- **R6（时长到期）** 当战斗回合推进越过 `summonExpiresRound` 时，系统应移除该召唤物（参战者 + 沙盘 token + rounds 条目）。
- **R7（专注联动）** 当召唤者的专注被移除（专注中断、新专注覆盖、召唤者死亡）时，系统应移除所有 `summonConcentrationLinked=true` 且 `summonedBy=召唤者.id` 的召唤物。
- **R8（死亡）** 当召唤物当前 HP 降至 0 时，系统应按其 `SummonPlan` 的消失策略处理：默认立即移除（召唤物消散），可配置为保留尸体。
- **R9（手动遣散）** DM 应能对任一召唤物执行「遣散」，即时移除该召唤物（等价于 R6 的移除动作）。
- **R10（组移除）** 当移除同一 `summonGroupId` 的任一时长/专注触发时，系统应移除该组全部存活召唤物（一次施法产出的整组同生共死）。

### 2.3 控制权与阵营

- **R11（控制方路由）** 当 `controller='player'` 时，召唤物的回合操作入口应出现在对应玩家端面板；当 `controller='dm'` 时，应由 DM 端控制。
- **R12（阵营）** 召唤物的 `faction` 应可用于目标筛选与敌我判定，默认继承召唤者阵营，可被 `SummonPlan` 覆盖（如召唤敌对恶魔）。

### 2.4 落位

- **R13（自动落位）** 当 `placement='near_caster'` 时，系统应在召唤者所在格附近按切比雪夫距离最近的空格放置 token；无空格时放在召唤者同格并记录警告。
- **R14（DM 可调）** 召唤物落位后，DM 应能通过既有沙盘拖拽调整其位置。

### 2.5 结算漏斗

- **R15（单一漏斗）** 召唤的创建与移除应通过 `applyTurnCommit` 或其调用的 `summonLifecycle` 纯函数完成，不得新建并行的战斗状态表或补丁记录。
- **R16（放映回溯）** 当处于放映/回溯模式时，召唤物的 `summonExpiresRound` 应以施法发生回合为锚点，回溯到创建前应使该召唤物一并消失。

### 2.6 试点法术

- **R17** 引擎应至少支撑 3 条试点法术端到端可用：`魔邓肯忠犬`、`魔邓肯之剑`、一条 conjure 系列（如 `召唤动物`/`寻获座骑`）。
- **R18（与 simplify 对齐）** 试点法术中超出引擎能力的裁定项应记入 `spell-flow-seed/simplify-list.md`，不以流程硬编码兜底。

## 3. 非功能需求

- **N1** 引擎核心逻辑为纯函数（`src/data/summonLifecycle.ts`），可在 node 探针中以数据级断言验证，不依赖 DOM。
- **N2** 所有新增 `Combatant` 字段为可选，旧记录 `load()` 缺字段时按「非召唤物」处理，不报错。
- **N3** 类型变更需通过 `npx tsc -p tsconfig.app.json --noEmit` 与 `sh scripts/qbuild.sh`。
- **N4** 不破坏现有 `handleCreateNpc` 造兵链路与 `ItemToken` 掉落链路。

## 4. 验收标准（Given/When/Then 摘要）

- **AC1** 给定一条召回的 `apply_effect(summon)` 流程，施法结算后 `record.combatants` 新增带 `summonedBy` 的参战者，沙盘出现对应 token，先攻表出现该单位。
- **AC2** 给定 `duration=3` 的召唤物，回合推进至第 4 回合时该参战者、token、rounds 条目均被移除。
- **AC3** 给定专注型召唤，召唤者专注中断后召唤物立即消失。
- **AC4** 给定 `count=4` 的一组召唤，任一到期触发后整组移除。
- **AC5** 给定 `controller='player'` 的召唤物，其回合在玩家端面板可操作；`controller='dm'` 时在 DM 端。
- **AC6** 给定缺模板的召唤计划，结算不抛错、日志有警告、其余效果正常落地。
- **AC7** 回溯到召唤创建前，放映中不残留该召唤物。

## 5. 已确认决策（原待澄清项，已拍板）

1. **先攻模型**：召唤物独立掷先攻，一次施法整组共享同一投骰值（与现有 `handleCreateNpc` 造兵重排一致）；「跟随召唤者回合」留配置位，P5 再做。
2. **死亡消散**：召唤物 0 HP 默认消散（`summonDisposal='vanish'`），可由 `SummonPlan` 覆盖为 `corpse` 留尸。
3. **第三条试点**：`召唤林地妖精`（单只、专注、语义干净）；若 catalog 缺失则退回 `寻获座骑`。
