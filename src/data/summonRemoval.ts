// 召唤移除纯函数层（无运行时依赖，仅类型导入）。
// 独立于 summonLifecycle 的造兵部分，供 combatStore 直接引用而不触发
// combatStore → summonLifecycle → combatantFactory → combatAffinities → combatStore 的循环。
import type { Combatant, RoundAction } from '@/types/combat';
import type { TokenPosition } from '@/types/battleground';

export interface SummonRecordFragment {
  combatants: Combatant[];
  rounds: RoundAction[];
  /** 提供时一并清理 token；缺省则不管沙盘 */
  tokens?: TokenPosition[];
}

export interface SummonRemovalResult {
  combatants: Combatant[];
  rounds: RoundAction[];
  tokens?: TokenPosition[];
  removedIds: string[];
  warnings: string[];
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
