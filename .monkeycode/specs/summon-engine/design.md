# 召唤引擎 技术设计（summon-engine）

> 配套需求：`requirements.md`。本文件给出落地到现有代码的改造点、数据结构与任务拆解。
> 设计红线：召唤的创建/移除一律并入 `CombatRecord` 的 `combatants`／`rounds`／沙盘 `tokens`，不新建并行状态表；落账仍走 `applyTurnCommit`。

## 1. 架构总览

```
施法管线
  CombatSpellModal → FlowRunStep (compile/execute)
    └─ flowCompiler.executeApplyEffectNode   ← 新增 effectType='summon' 分支，产出 SummonPlan
        output.effectType='summon', output.summon=<plan>
  FlowRunStep 组装 FlowCastTargetResult    ← 搬运 summon 字段
  CombatSession.onFlowResolved             ← 新增 summon 落地分支
        ↓ 调 summonLifecycle.instantiateSummons(...)
        ↓ 合并进 record.combatants / rounds / battleground.tokens
        ↓ 先攻重排（复用 handleCreateNpc 的重排逻辑）
生命周期钩子（均在数据层，纯函数 summonLifecycle）
  回合推进 → expireSummonsForRound(record, newRound)
  专注移除 → removeSummonsForConcentration(record, summonerId)
  死亡     → （HP 归零路径）按策略 dismiss
  手动遣散 → dismissSummon(record, combatantId)
控制权
  controller='player' → 玩家端 MyTurnPanel 路由
  controller='dm'     → DM 端 CombatSession 操作
```

## 2. 数据模型变更

### 2.1 `Combatant` 扩展（`src/types/combat.ts`，接口 183–311，全部可选）

```ts
  /** 召唤者参战者 id（召唤物专用；undefined = 非召唤物） */
  summonedBy?: string;
  /** 召唤来源法术 id（用于日志/回溯识别） */
  summonSpellId?: string;
  /** 同一次施法产出的整组标识（多只共享；用于整组到期/移除） */
  summonGroupId?: string;
  /** 施法发生回合（放映轮次；回溯与时长锚点） */
  summonStartedRound?: number;
  /** 到期回合（绝对轮次 = summonStartedRound + duration；undefined = 无到期/手动或模拟） */
  summonExpiresRound?: number;
  /** 配置时长（轮；0 = 永久，仅展示用） */
  summonDurationRounds?: number;
  /** 随召唤者专注中断而消失 */
  summonConcentrationLinked?: boolean;
  /** 控制方：玩家 / DM（缺省按 isPc/召唤者推导） */
  controller?: 'player' | 'dm';
  /** 阵营：用于目标筛选与敌我判定（缺省继承召唤者） */
  faction?: 'ally' | 'enemy' | 'neutral';
  /** 召唤物消亡策略（0 HP 时）：'vanish' 消散 | 'corpse' 留尸 */
  summonDisposal?: 'vanish' | 'corpse';
```

> `summonGroupId` 与既有 `childId` 并存：`childId` 是逐实例唯一，`summonGroupId` 是「一次施法」整组共享。两者用途不同，都保留。

### 2.2 `SummonPlan`（新类型，建议置于 `src/types/flow.ts` 或 `src/types/combat.ts`）

```ts
export interface SummonPlan {
  /** 模板 id（npcTemplateStore）；与 statBlock 二选一 */
  templateId?: string;
  /** 内联 statblock（无模板时兜底） */
  statBlock?: Record<string, unknown>;
  count: number;                       // 实例数（>=1）
  durationRounds?: number;             // 0/undefined = 无到期
  concentration?: boolean;             // 是否随专注中断消失
  controller?: 'player' | 'dm';
  faction?: 'ally' | 'enemy' | 'neutral';
  placement?: 'near_caster' | 'choose';// v1 只实现 near_caster
  disposal?: 'vanish' | 'corpse';
  /** 组标识：由生命周期在实例化时统一生成/透传 */
  groupId?: string;
}
```

### 2.3 `apply_effect` 节点新增配置键（`config: Record<string, any>`，无需改类型定义）

| 键 | 类型 | 说明 |
|----|------|------|
| `effectType` | `'summon'` | 新增分支 |
| `summonTemplateId` | string | npc 模板 id |
| `summonStatBlock` | object | 内联 statblock（可选兜底） |
| `summonCount` | number | 实例数，默认 1 |
| `summonDuration` | number | 轮数，0/缺省=无到期 |
| `summonConcentration` | boolean | 随专注消失 |
| `summonController` | `'player'\|'dm'` | 控制方 |
| `summonFaction` | `'ally'\|'enemy'\|'neutral'` | 阵营 |
| `summonPlacement` | `'near_caster'` | 落位方式 |
| `summonDisposal` | `'vanish'\|'corpse'` | 消亡策略 |

同时在节点编辑器的字段 schema（`src/types/flow.ts` 的 `apply_effect` 描述数组，约 684 起）追加这些键的 `visibleWhen: { key: 'effectType', equals: 'summon' }` 描述，供 DM 可视化配置。

### 2.4 `FlowCastTargetResult` / `FlowCastPayload` 扩展（`src/components/combat/FlowRunStep.tsx:45,91`）

- `FlowCastTargetResult.effectType` 联合类型追加 `'summon'`；新增可选字段 `summon?: SummonPlan`。
- `FlowCastPayload.effectType` 联合类型追加 `'summon'`。

## 3. flowCompiler：summon 分支

位置：`src/lib/flowCompiler.ts` 的 `executeApplyEffectNode`（:1159）。新增分支（与 `check_modifier`/`zone` 同风格）：

```ts
if (effectType === 'summon') {
  const count = Math.max(1, Number(config?.summonCount ?? 1) | 0);
  const templateId = String(config?.summonTemplateId ?? '').trim() || undefined;
  const statBlock = config?.summonStatBlock && typeof config.summonStatBlock === 'object'
    ? config.summonStatBlock : undefined;
  if (!templateId && !statBlock) {
    return { status: 'failure', output: { error: '召唤缺少模板或内联 statblock' } };
  }
  const durationRounds = Math.max(0, Number(config?.summonDuration ?? 0) | 0);
  const plan: SummonPlan = { templateId, statBlock, count, durationRounds, /* ...其余键 */ };
  // 与伤害/治疗一致：targetId 缺省指向施法者自身（召唤落到施法者一侧）
  const targetId = String(config?.targetId ?? context.casterId ?? '');
  return {
    status: 'success',
    output: { effectType: 'summon', targetId, summon: plan, value: 0 },
  };
}
```

要点：
- 召唤不需要骰源，不消耗 `diceSource`。
- `targetId` 语义为「落位锚点」，默认召唤者自身。
- 校验失败走 `status:'failure'`，与既有分支一致。

## 4. FlowRunStep：搬运 summon 结果

位置：`src/components/combat/FlowRunStep.tsx` 的 `targetResults` 组装（:462）。在 `r.effectType === 'status'` 等平铺字段处追加：

```ts
summon: r.summon && typeof r.summon === 'object' ? (r.summon as SummonPlan) : undefined,
```

并在 `primaryOutput` 的 effectType 归一处（:516）加一行：
```ts
: primaryOutput?.effectType === 'summon' ? 'summon' as const
```

`summary`（先攻表摘要）为召唤生成简短文本，如「召唤 N 只（模板名）」。

## 5. `src/data/summonLifecycle.ts`（新文件，纯函数）

所有函数无副作用、不改入参，返回「待写回的战斗片段」，由调用方（CombatSession / combatStore）合并。签名建议：

```ts
export interface SummonRemoval {
  combatants: Combatant[];
  rounds: RoundAction[];
  removedIds: string[];
  warnings: string[];
}

/** 实例化召唤物：解析模板/内联 statblock，生成 Combatant[]，分配 groupId 与到期回合。 */
export function instantiateSummons(input: {
  combatants: Combatant[];
  rounds: RoundAction[];
  summoner: Combatant;
  plan: SummonPlan;
  castRound: number;
  templateLookup: (id: string) => NpcTemplate | null;   // 由调用方注入 store 访问
  battleground?: { size: GridSize; tokens: TokenPosition[] };
}): {
  combatants: Combatant[];          // 合并后的全体
  rounds: RoundAction[];
  tokens: TokenPosition[];          // 追加落位后的 token 列表
  created: Combatant[];
  warnings: string[];
};

/** 回合推进到期：移除 summonExpiresRound <= newRound 且已开始过的召唤物。 */
export function expireSummonsForRound(record: {
  combatants: Combatant[]; rounds: RoundAction[];
}, newRound: number): SummonRemoval;

/** 专注联动：移除 summonConcentrationLinked 且 summonedBy=summonerId 的召唤物。 */
export function removeSummonsForConcentration(record: {
  combatants: Combatant[]; rounds: RoundAction[];
}, summonerId: string): SummonRemoval;

/** 手动遣散单只 / 整组。 */
export function dismissSummon(record, combatantId: string): SummonRemoval;
export function removeSummonGroup(record, groupId: string): SummonRemoval;
```

内部要点：
- **实例化**复用 `handleCreateNpc` 的造兵取值逻辑（statblock → Combatant 字段映射）；为避免复制，可将 `handleCreateNpc` 内「模板→Combatant」的纯映射抽为共享函数（如 `buildCombatantFromTemplate`），两处共用。`childId` 用 `summon-${templateId}-${Date.now()}-${rand6}`。
- **落位** `near_caster`：在锚点格用切比雪夫距离由近及远找首个无 token 空格；全满则与锚点同格并 `warnings.push('沙盘无空格，已与召唤者同格')`。
- **到期锚点**：`summonExpiresRound = durationRounds>0 ? castRound + durationRounds : undefined`；到期判定 `newRound >= summonExpiresRound`（即创建后第 duration 轮开始消失）。
- **轮到清理**：从每个 `RoundAction` 删除 `removedIds` 对应键（`RoundAction` 是 `{[combatantId]: string}`，`src/types/combat.ts:447`）。

## 6. `CombatSession.onFlowResolved` 接入

位置：`src/pages/CombatSession.tsx:3485`。现有逐目标落地用 `targetResults` 的 `effectType` 分派。新增：

```ts
if (tr.effectType === 'summon' && tr.summon) {
  const summoner = record.combatants.find(c => c.id === casterId);
  if (summoner) {
    const res = instantiateSummons({
      combatants: record.combatants, rounds: record.rounds,
      summoner, plan: tr.summon, castRound: currentRound,
      templateLookup: (id) => npcTemplateStore.get(id),
      battleground: battlegroundStore.get(record.id),
    });
    // 合并 combatants/rounds，写 battleground.tokens（placeToken/setTokens）
    // 先攻重排：复用 handleCreateNpc 的重排（按 initiative 降序，平局稳定）
    // 操作日志：写入 combatEvents / 日志摘要
  }
}
```

`casterId` 来自当前施法动作的 actor（该函数已有 actor 上下文）；`currentRound` 取 `record.playbackState?.currentTurn?.round ?? 0`。

> 若施法经由回合提交漏斗（`applyTurnCommit` cast 分支）落地，则在漏斗内调用同一 `instantiateSummons`，保证只有一处造兵实现。二选一以实现阶段实测更顺的挂点为准（见 §13 P2 备注）。

## 7. 生命周期触发点

| 触发 | 位置 | 动作 |
|------|------|------|
| 回合推进 | 回合前进逻辑（`advanceTurn`/`findNextValidTurn` 所在 store）+ 进入新轮次处 | `expireSummonsForRound(record, newRound)` 合并回写、清 rounds 键、`removeToken` |
| 专注移除 | `combatStore.removeConcentrationStatuses`(:2020) / `cleanupBrokenConcentration`(:2516) | 对受影响 combatant 先算 `removeSummonsForConcentration`，与既有 statusIds 清理一并落地 |
| 召唤者死亡 | HP 归零/死亡标记路径（含 `cleanupBrokenConcentration` 调用点） | 由专注联动覆盖（死亡→专注中断→召唤解除）；若召唤不依赖专注，按需求另定，v1 由专注覆盖 |
| 召唤物死亡 | HP 归零路径 | 读 `summonDisposal`：`vanish`→`dismissSummon`；`corpse`→保留 |
| 手动遣散 | DM 端参战者/沙盘操作 | 调 `dismissSummon`；
| 回溯 | `startPlayback` + `TurnSnapshot`（已含 combatants/rounds/battleground，`src/types/combat.ts` TurnSnapshot） | 无需额外逻辑：回到创建前快照即无召唤物；`summonExpiresRound` 随快照恢复保持一致 |

## 8. 控制权与玩家端路由

- `controller='player'`：该召唤物参战者在玩家端 `MyTurnPanel`（`src/components/spectate/MyTurnPanel.tsx`）中出现操作入口。玩家 ↔ 参战者绑定沿用现有 myTurnActor 推导（`PlayerSpectate.tsx:339`）；需要把「玩家拥有的召唤物」纳入 `myTurnActor` 判定（按 `summonedBy` 关联的施法者是否为该玩家角色）。
- `controller='dm'`：不进玩家面板，DM 在 `CombatSession` 操作。
- 阵营/敌我筛选（自动攻击、借机等）读取 `faction`，缺省 `isPc` 派生。

## 9. 已确认决策

1. **先攻模型**：召唤物独立掷先攻（整组共享一次投骰，取同值），与 `handleCreateNpc` 现有重排一致；「跟随召唤者回合」留配置位，P5 再做。
2. **死亡消散**：默认 `vanish`，`SummonPlan.disposal` 可覆盖为 `corpse`。
3. **第三条试点**：`召唤林地妖精`（单只、专注、语义干净）；若 catalog 缺失则用 `寻获座骑`。

## 10. 试点法术映射

| 法术 | 模板来源 | count | duration | concentration | controller | disposal |
|------|----------|-------|----------|---------------|------------|----------|
| 魔邓肯忠犬 | npc 模板「忠实猎犬」/内联 | 1 | 0（或 8h→按场次） | false | dm | vanish |
| 魔邓肯之剑 | npc 模板「秘法之剑」/内联 | 1 | 1（每分钟 10 轮） | false | dm | vanish |
| 召唤林地妖精 | npc 模板「林地妖精」/内联 | 1 | 10 | true | player | vanish |

> 具体模板 id 以 `npm run seed -- monster ...` 查询结果为准；缺模板时用内联 statblock 兜底，并把「无现成模板需内联」记入 simplify-list。

## 11. 兼容与迁移

- 新字段全可选；`combatStore.load()` 对旧记录按「非召唤物」处理（`summonedBy` 缺省即普通参战者），无需迁移脚本。
- `TurnSnapshot` 已捕获 `combatants/rounds/battleground`；旧快照缺 summon 字段时按普通参战者还原，不报错。
- 不触碰 D1：召唤状态属战斗临时状态，随 `CombatRecord` 本地存储与 artifact，不入库。

## 12. 测试计划

- **探针（数据级，纯函数直调）** `scripts/probes/probe-summon.cjs`：
  - AC1：`instantiateSummons` 后 `created.length === count`、每只 `summonedBy` 正确、`summonGroupId` 相同、`summonExpiresRound === castRound+duration`、token 数增加。
  - AC2：`expireSummonsForRound(record, castRound+duration)` 返回 `removedIds` 含全部该组、rounds 各键被清、token 被移除。
  - AC3：`removeSummonsForConcentration` 仅移除「专注联动 + 对应召唤者」者，非联动不动。
  - AC4：多只组到期整组移除。
  - AC6：缺模板/内联时 `warnings` 非空、`created.length===0`、不抛错。
  - AC7：以快照轮次构造 `summonExpiresRound`，回溯到创建前 `instantiateSummons` 未执行即无残留（用快照对比断言）。
- **构建门禁**：`npx tsc -p tsconfig.app.json --noEmit` + `sh scripts/qbuild.sh /tmp/qbuild.log`。
- **人工验收**：`effect-landing-routing/manual-verify.md` 追加召唤双开步骤（DM 施放→玩家端见召唤物 token 与回合、到期消失、专注中断消失）。

## 13. 任务拆解（与 tasklist.md 对应）

- **P0 类型与纯函数**：`Combatant` 扩展、`SummonPlan`、`FlowCast*` 联合类型；`summonLifecycle.ts` 五函数 + 探针。**纯数据，先绿探针。**
- **P1 编译与搬运**：`flowCompiler` summon 分支 + 节点编辑器 schema + `FlowRunStep` 搬运。**不接 UI，单测 output。**
- **P2 落地接入**：`CombatSession.onFlowResolved`（或 `applyTurnCommit`）造兵+落位+重排；`handleCreateNpc` 模板映射抽共享函数。**首个端到端可视化节点。**
- **P3 生命周期钩子**：回合推进到期、专注联动、死亡消散、手动遣散、组移除；回溯快照对齐。
- **P4 控制权 + 试点**：玩家端路由；绑定 3 条试点法术到 flow-seed，`npm run flow-seed` + `validate-flow-seed`；simplify-list 归档裁定项。
