# P0 引擎缺配实施规划（状态挂载 + 持续结算）

目标：打通主干缺配 1、2，让流程可以挂载/移除普通状态，并让状态与区域具备按回合重复结算、重复豁免、区域骰式/豁免/移动的数据通路。铺量法术（B2b/B3/B5）在 P0 之后恢复。

状态：已完成。`tsc` 通过，`probe-flow-seed` 293/293（新增 13 条 P0 断言），已合并 main（`b7aac06`）。

## 范围

### P0.1 状态挂载与移除（流程 → 状态实例）

- `apply_effect` 新增 `statusId`：命中状态库定义时走通用状态挂载，不再只限伤害修饰。
- 保留旧 `status` 语义：未填 `statusId` 时仍按 `affinityKind` 生成 `damage_affinity`（零回归）。
- 新增 `effectType: 'remove_status'`：按 `statusId` / `statusIds` 批量结束目标身上的活跃实例。
- 状态持续时间沿用现有 `durationType` / `durationRounds` / `durationTurns`。
- 状态实例落 `metadata.flowStatus`：来源法术、每回合伤害、每回合豁免规格。
- 状态库补齐常用条件：`restrained` / `blinded` / `charmed` / `deafened` / `slowed` / `no_heal`。
- `no_heal` 在流程治疗结算处生效（治疗量归零并记录原因）。

### P0.2 状态按回合持续结算

- 新增纯规则模块 `statusFlowRules.ts`：读取 `metadata.flowStatus`，判断目标回合开始/结束是否触发。
- 回合边界接线（`useRoundTurn`）：
  - 离开当前角色回合前结算 `turn_end` 状态伤害 / 豁免；
  - 进入新角色回合、写快照前结算 `turn_start` 状态伤害 / 豁免。
- 同实例同回合只结算一次（`lastTickRound` / `lastSaveRound`）。
- 重复豁免自动掷 d20 + 对象豁免加值，DC 来自流程配置；成功按配置结束状态。

### P0.3 区域引擎升级（骰式 / 豁免 / 移动）

- 区域伤害支持 `dice` 表达式（每次触发重掷）并保留固定 `amount` 兼容。
- 区域支持豁免：`ability` / `dc` / 成功结果（半伤或免伤），在进入/回合结束触发时自动结算并写日志。
- 区域支持 `movable` 标记与格子平移 API；沙盘区域清单提供四向移动按钮（仅 movable）。
- 老区域数据缺字段时保持原有固定伤害行为。

## 非目标

- 不实现召唤物、可选伤害类型、逐目标分支、武器附魔 rider（P1/P2）。
- 不实现区域任意拖拽，仅做一格四向平移。
- 不改动已有 B1/B2a 流程产物；新能力用探针合成流程验证。

## 数据契约

`FlowCastTargetResult` 增量字段：

```ts
removedStatusIds?: string[];
flowStatus?: {
  spellName?: string;
  tick?: { timing: 'turn_start' | 'turn_end'; expr: string; damageType: string };
  save?: { ability: AbilityKey; dc: number; endsOnSuccess: boolean };
};
```

`StatusInstance.metadata.flowStatus` 存储同一结构，另加 `lastTickRound` / `lastSaveRound`。

`BattlegroundZone.damage` 增量：

```ts
{
  amount: number;
  dice?: string;
  damageType: DamageType;
  magical?: boolean;
  save?: { ability: string; dc: number; onSuccess: 'half' | 'none' };
}
```

`BattlegroundZone.movable?: boolean`。

## 文件清单

- 类型：`src/types/flow.ts`、`src/types/status.ts`、`src/types/battleground.ts`
- 编译：`src/lib/flowCompiler.ts`
- 状态：`src/data/statusLibrary.ts`、新增 `src/data/statusFlowRules.ts`
- 区域：`src/data/zoneRules.ts`、`src/data/battlegroundStore.ts`、`src/hooks/combat/useZoneEffects.ts`
- 回合：`src/hooks/combat/useRoundTurn.ts`、新增 `src/hooks/combat/useStatusTurnEffects.ts`
- 页面/组件：`src/pages/CombatSession.tsx`、`src/components/combat/FlowRunStep.tsx`、`src/components/Battleground.tsx`
- 探针：`scripts/probes/probe-flow-seed.cjs`

## 验收

1. `npx tsc -p tsconfig.app.json --noEmit` 通过。
2. `npm run flow-seed` / `npm run validate-flow-seed` 不改产物或产物一致。
3. `probe-flow-seed` 新增断言：
   - `statusId='restrained'` 合成流程产出状态挂载，含 duration；
   - `remove_status` 产出 `removedStatusIds`；
   - `no_heal` 状态下治疗归零；
   - 区域 `{dice:'1d6', save:{ability:'dexterity',dc:10,onSuccess:'half'}}` 触发时按骰式与豁免结算；
   - 状态 turn tick 规划函数只在目标回合按时机触发一次。
4. 手工冒烟：战斗内施放带状态流程，状态出现在参战者面板；结束回合时状态持续伤害/豁免写入记录。

## 回滚边界

- 状态挂载优先读 `statusId`，旧流程不填继续走原分支。
- 区域新字段全部 optional；旧数据 normalize 补默认，不写回不改语义。
- 状态 turn tick 仅处理带 `metadata.flowStatus` 的实例，手动附加状态不受影响。
