// 召唤生命周期纯函数层。
// 只做「计算 + 返回待写回片段」，不触碰 store，不修改入参；由 CombatSession / combatStore
// 合并回 CombatRecord（combatants / rounds / battleground.tokens），保证落账仍走单一漏斗。
import type { Combatant, NpcTemplate, RoundAction, SummonPlan } from '@/types/combat';
import type { GridSize, TokenPosition } from '@/types/battleground';
import { GRID_PRESETS } from '@/types/battleground';
import { abilityModifier, buildCombatantFromTemplate, synthesizeTemplateFromStatBlock } from '@/data/combatantFactory';

export interface SummonRecordFragment {
  combatants: Combatant[];
  rounds: RoundAction[];
  /** 提供时一并清理/追加 token；缺省则不管沙盘 */
  tokens?: TokenPosition[];
}

export interface SummonRemovalResult {
  combatants: Combatant[];
  rounds: RoundAction[];
  tokens?: TokenPosition[];
  removedIds: string[];
  warnings: string[];
}

export interface SummonInstantiateInput {
  combatants: Combatant[];
  rounds: RoundAction[];
  summoner: Combatant;
  plan: SummonPlan;
  /** 施法发生回合（放映轮次）；用于时长锚点 */
  castRound: number;
  /** 模板查找器（由调用方注入 npcTemplateStore.get） */
  templateLookup: (id: string) => NpcTemplate | null;
  /** 沙盘（提供时自动落位；缺省不落位） */
  battleground?: { size: GridSize; tokens: TokenPosition[] };
  /** 先攻 d20 值；缺省随机 1-20（探针可注入固定值） */
  initiativeD20?: number;
  /** 组 id；缺省自动生成 */
  groupId?: string;
}

export interface SummonInstantiateResult {
  combatants: Combatant[];
  rounds: RoundAction[];
  tokens: TokenPosition[];
  created: Combatant[];
  warnings: string[];
}

const DEFAULT_STATBLOCK_TEMPLATE_ID = 'summon';

/** 解析模板：优先 templateId，缺失回退内联 statBlock；都无则返回 null + 警告 */
function resolveTemplate(
  plan: SummonPlan,
  lookup: (id: string) => NpcTemplate | null,
): { template: NpcTemplate | null; warning?: string } {
  if (plan.templateId) {
    const found = lookup(plan.templateId);
    if (found) return { template: found };
    if (plan.statBlock) {
      return { template: synthesizeTemplateFromStatBlock(plan.statBlock, plan.templateId) };
    }
    return { template: null, warning: `召唤模板「${plan.templateId}」不存在且无内联 statblock` };
  }
  if (plan.statBlock) {
    return { template: synthesizeTemplateFromStatBlock(plan.statBlock, DEFAULT_STATBLOCK_TEMPLATE_ID) };
  }
  return { template: null, warning: '召唤缺少模板或内联 statblock' };
}

function newGroupId(): string {
  return `summon-${crypto.randomUUID().slice(0, 8)}`;
}

function rollD20(): number {
  return 1 + Math.floor(Math.random() * 20);
}

/** 切比雪夫距离最近的空格（含扩容后的已占用格）；全满则返回锚点格 */
function findFreeCell(
  anchor: { col: number; row: number },
  occupied: Set<string>,
  cols: number,
  rows: number,
): { col: number; row: number } {
  const key = (c: number, r: number) => `${c},${r}`;
  const inBounds = (c: number, r: number) => c >= 0 && c < cols && r >= 0 && r < rows;
  const maxR = Math.max(cols, rows);
  for (let radius = 0; radius <= maxR; radius++) {
    for (let dc = -radius; dc <= radius; dc++) {
      for (let dr = -radius; dr <= radius; dr++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== radius) continue; // 只扫当前环
        const c = anchor.col + dc;
        const r = anchor.row + dr;
        if (!inBounds(c, r)) continue;
        if (!occupied.has(key(c, r))) return { col: c, row: r };
      }
    }
  }
  return { col: anchor.col, row: anchor.row };
}

/** 实例化召唤物：造兵 + 写 summon 字段 + 落位 + 补 rounds 键 */
export function instantiateSummons(input: SummonInstantiateInput): SummonInstantiateResult {
  const { combatants, rounds, summoner, plan } = input;
  const warnings: string[] = [];
  const { template, warning } = resolveTemplate(plan, input.templateLookup);
  if (!template) {
    return { combatants, rounds, tokens: input.battleground?.tokens ?? [], created: [], warnings: warning ? [warning] : [] };
  }

  const count = Math.max(1, Math.floor(Number(plan.count) || 1));
  const groupId = input.groupId ?? plan.groupId ?? newGroupId();
  const durationRounds = Math.max(0, Math.floor(Number(plan.durationRounds) || 0));
  const summonExpiresRound = durationRounds > 0 ? input.castRound + durationRounds : undefined;
  const controller = plan.controller ?? (summoner.isPc ? 'player' : 'dm');
  const faction = plan.faction ?? (summoner.isPc ? 'ally' : 'enemy');
  const disposal = plan.disposal ?? 'vanish';

  // 先攻：整组共享一次投骰 + 该模板敏捷调整
  const d20 = input.initiativeD20 ?? rollD20();
  const initiative = d20 + abilityModifier(template.dexterity);

  const created: Combatant[] = [];
  for (let i = 0; i < count; i++) {
    const base = buildCombatantFromTemplate(template, {
      id: crypto.randomUUID(),
      initiative,
      nameSuffix: count > 1 ? String(i + 1) : undefined,
    });
    created.push({
      ...base,
      summonedBy: summoner.id,
      summonSpellId: plan.spellId,
      summonGroupId: groupId,
      summonStartedRound: input.castRound,
      summonExpiresRound,
      summonDurationRounds: durationRounds,
      summonConcentrationLinked: plan.concentration === true,
      controller,
      faction,
      summonDisposal: disposal,
    });
  }

  // 追加 rounds 键（RoundAction 是按 combatantId 索引的稀疏格）
  const createdIds = created.map(c => c.id);
  const nextRounds = rounds.map(round => {
    const copy = { ...round };
    for (const id of createdIds) copy[id] = copy[id] ?? '';
    return copy;
  });

  // 落位
  let tokens = input.battleground ? [...input.battleground.tokens] : [];
  if (input.battleground) {
    const { size, tokens: existing } = input.battleground;
    const preset = GRID_PRESETS[size];
    const occupied = new Set(existing.map(t => `${t.col},${t.row}`));
    const summonerToken = existing.find(t => t.combatantId === summoner.id);
    const anchor = summonerToken ? { col: summonerToken.col, row: summonerToken.row } : { col: 0, row: 0 };
    for (const c of created) {
      const cell = findFreeCell(anchor, occupied, preset.cols, preset.rows);
      occupied.add(`${cell.col},${cell.row}`);
      tokens = [...tokens, { combatantId: c.id, col: cell.col, row: cell.row }];
    }
  }

  return {
    combatants: [...combatants, ...created],
    rounds: nextRounds,
    tokens,
    created,
    warnings,
  };
}

/** 把种子 id 扩展到同组全部成员（整组同生共死） */
function expandToGroups(combatants: Combatant[], seedIds: Set<string>): string[] {
  const groupIds = new Set<string>();
  for (const c of combatants) {
    if (seedIds.has(c.id) && c.summonGroupId) groupIds.add(c.summonGroupId);
  }
  return combatants
    .filter(c => seedIds.has(c.id) || (c.summonGroupId ? groupIds.has(c.summonGroupId) : false))
    .map(c => c.id);
}

function stripIds(record: SummonRecordFragment, ids: string[]): SummonRemovalResult {
  const idSet = new Set(ids);
  const rounds = record.rounds.map(round => {
    const copy = { ...round };
    for (const id of ids) delete copy[id];
    return copy;
  });
  const result: SummonRemovalResult = {
    combatants: record.combatants.filter(c => !idSet.has(c.id)),
    rounds,
    removedIds: ids,
    warnings: [],
  };
  if (record.tokens) {
    result.tokens = record.tokens.filter(t => !idSet.has(t.combatantId));
  }
  return result;
}

/** 回合推进到期：移除 summonExpiresRound <= newRound 的召唤物，并扩展到整组 */
export function expireSummonsForRound(record: SummonRecordFragment, newRound: number): SummonRemovalResult {
  const seeds = new Set(
    record.combatants
      .filter(c => c.summonExpiresRound !== undefined && newRound >= c.summonExpiresRound)
      .map(c => c.id),
  );
  if (seeds.size === 0) return stripIds(record, []);
  return stripIds(record, expandToGroups(record.combatants, seeds));
}

/** 专注联动：移除 summonConcentrationLinked 且 summonedBy=summonerId 的召唤物，并扩展到整组 */
export function removeSummonsForConcentration(record: SummonRecordFragment, summonerId: string): SummonRemovalResult {
  const seeds = new Set(
    record.combatants
      .filter(c => c.summonConcentrationLinked === true && c.summonedBy === summonerId)
      .map(c => c.id),
  );
  if (seeds.size === 0) return stripIds(record, []);
  return stripIds(record, expandToGroups(record.combatants, seeds));
}

/** 手动遣散单只召唤物 */
export function dismissSummon(record: SummonRecordFragment, combatantId: string): SummonRemovalResult {
  const exists = record.combatants.some(c => c.id === combatantId && c.summonedBy !== undefined);
  if (!exists) return stripIds(record, []);
  return stripIds(record, [combatantId]);
}

/** 移除整组（按时长/专注/手动整组触发） */
export function removeSummonGroup(record: SummonRecordFragment, groupId: string): SummonRemovalResult {
  const ids = record.combatants.filter(c => c.summonGroupId === groupId).map(c => c.id);
  if (ids.length === 0) return stripIds(record, []);
  return stripIds(record, ids);
}
