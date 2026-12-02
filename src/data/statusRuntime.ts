import type { Combatant } from '@/types/combat';
import { globalStatusManager } from './statusManager';
import { deriveConditionFlags, deriveSpeedRestriction } from './conditionRules';
import { SOMATIC_BLOCKING_CONDITIONS } from './somaticCheck';

export interface CombatantStatusFlags {
  isIncapacitated: boolean;
  canSpeak: boolean;
  canGesticulate: boolean;
  concentrationBroken: boolean;
}

/** 目标当前活跃状态 definitionId（战斗范围） */
export function listActiveDefinitionIds(targetId: string): string[] {
  return globalStatusManager.getActiveStatuses(targetId, 'combat').map(i => i.definitionId);
}

/** 目标当前条件闭包（战斗范围） */
export function getActiveConditionClosure(targetId: string): Set<string> {
  return globalStatusManager.getActiveConditionClosure(targetId, 'combat');
}

/** 条件实例记录的来源 ID（如恐惧的恐惧源、施法者），缺省 null */
export function getConditionSourceId(targetId: string, conditionId: string): string | null {
  const instance = globalStatusManager.getActiveStatuses(targetId, 'combat')
    .find(i => i.definitionId === conditionId);
  const source = instance?.metadata?.sourceId;
  return typeof source === 'string' ? source : null;
}

/** 恐惧源（供移动限制与对源攻击劣势判定读取） */
export function getFrightenedSourceId(targetId: string): string | null {
  return getConditionSourceId(targetId, 'frightened');
}

/** 条件导致的速度限制：'zero' 归零，'half' 减半，null 不限制 */
export function getSpeedRestriction(targetId: string): 'zero' | 'half' | null {
  return deriveSpeedRestriction(getActiveConditionClosure(targetId));
}

/** 倒地爬行每尺消耗 2 尺移动力；其余条件返回 1 */
export function getMovementCostMultiplier(targetId: string): number {
  return getActiveConditionClosure(targetId).has('prone') ? 2 : 1;
}

/** 应用条件速度限制后的战斗速度（向下取整） */
export function applyConditionSpeed(baseSpeed: number, targetId: string): number {
  const restriction = getSpeedRestriction(targetId);
  if (restriction === 'zero') return 0;
  if (restriction === 'half') return Math.floor(baseSpeed / 2);
  return baseSpeed;
}

/**
 * 从活跃状态闭包 + HP 标志推导参战者能力字段。
 * 不回读旧 isIncapacitated / canSpeak / canGesticulate，避免回合重置或过期状态把标志写脏。
 */
export function deriveCombatantStatusFlags(
  combatant: Pick<Combatant, 'id' | 'isDead' | 'isUnconscious'>,
): CombatantStatusFlags {
  const down = !!(combatant.isDead || combatant.isUnconscious);
  const closure = globalStatusManager.getActiveConditionClosure(combatant.id, 'combat');
  const conditionFlags = deriveConditionFlags(closure);
  const effects = globalStatusManager.getEffects(combatant.id, 'combat');
  const definitionIds = listActiveDefinitionIds(combatant.id);

  const isIncapacitated = down || conditionFlags.isIncapacitated
    || effects.some(e => e.type === 'action_block');
  const speechBlocked = effects.some(e => e.type === 'speech_block');
  const somaticBlocked = definitionIds.some(id => SOMATIC_BLOCKING_CONDITIONS.has(id));
  const concentrationBlocked = effects.some(
    e => e.type === 'concentration_break' || e.type === 'concentration_block',
  );

  return {
    isIncapacitated,
    canSpeak: !(down || !conditionFlags.canSpeak || speechBlocked),
    canGesticulate: !(down || !conditionFlags.canGesticulate || somaticBlocked),
    concentrationBroken: down || conditionFlags.concentrationBroken || concentrationBlocked,
  };
}

/** 死亡 / 昏迷 / 失能时的动作拒绝原因；可行动时返回 null */
export function actionDeniedReason(
  combatant: Pick<Combatant, 'isDead' | 'isUnconscious' | 'isIncapacitated'>,
): string | null {
  if (combatant.isDead) return '该参战者已死亡，无法行动';
  if (combatant.isUnconscious) return '该参战者已昏迷，无法行动';
  if (combatant.isIncapacitated) return '该参战者已失能，无法行动';
  return null;
}
