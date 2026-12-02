// 力竭规则：1~6 级累积，长休降低 1 级，6 级致命。
// 持久源是角色卡 character.statuses（global 域）；战斗内也可能存在 combat 域副本，
// 因此读写同时覆盖角色卡与内存状态机，读取取最高等级。

import { characterStore } from './characterStore';
import { globalStatusManager } from './statusManager';
import statusLibrary from './statusLibrary';
import type { StatusInstance, StatusScope } from '@/types/status';

const EXHAUSTION_ID = 'exhaustion';

interface ExhaustionSpec {
  maxLevel: number;
  lethalAt: number;
}

function spec(): ExhaustionSpec {
  return statusLibrary.get(EXHAUSTION_ID)?.condition?.exhaustion ?? { maxLevel: 6, lethalAt: 6 };
}

function isExhaustion(instance: StatusInstance): boolean {
  return instance.definitionId === EXHAUSTION_ID && instance.isActive;
}

function levelOf(instance: StatusInstance): number {
  const raw = instance.metadata?.level;
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
}

function activeStatusesOf(char: { statuses?: StatusInstance[] } | null): StatusInstance[] {
  return (char?.statuses ?? []).filter(s => isExhaustion(s) && (!s.expiresAt || s.expiresAt > Date.now()));
}

function memoryInstances(targetId: string): StatusInstance[] {
  return globalStatusManager.getActiveStatuses(targetId).filter(isExhaustion);
}

function createInstance(
  targetId: string,
  level: number,
  scope: StatusScope = 'global',
  combatId?: string,
): StatusInstance {
  return {
    instanceId: `exhaustion-${targetId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    definitionId: EXHAUSTION_ID,
    targetId,
    scope,
    combatId,
    isActive: true,
    declaredAt: Date.now(),
    expirePolicy: 'manual',
    metadata: { level },
  };
}

/** 当前力竭等级（角色卡持久源与战斗内存实例取最高） */
export function getExhaustionLevel(targetId: string): number {
  const char = characterStore.get(targetId);
  const levels = [
    ...activeStatusesOf(char).map(levelOf),
    ...memoryInstances(targetId).map(levelOf),
  ];
  return levels.length > 0 ? Math.max(...levels) : 0;
}

/**
 * 提升 1 级力竭（至多 maxLevel）。
 * 持久源与内存实例同步写入；目标没有角色卡时直接在内存状态机创建 global 实例。
 * 返回新等级与是否达到致命等级（由调用方落地死亡标记）。
 */
export function increaseExhaustion(
  targetId: string,
  options?: { scope?: StatusScope; combatId?: string },
): { level: number; lethal: boolean } {
  const rule = spec();
  const current = getExhaustionLevel(targetId);
  const level = Math.min(rule.maxLevel, current + 1);

  const char = characterStore.get(targetId);
  // 战斗域提升只写内存实例，待结算按继承流程回写角色卡，避免同一次力竭在角色卡留双份
  if (char && options?.scope !== 'combat') {
    const statuses = [...(char.statuses ?? [])];
    const idx = statuses.findIndex(isExhaustion);
    if (idx >= 0) {
      statuses[idx] = { ...statuses[idx], metadata: { ...statuses[idx].metadata, level } };
    } else {
      statuses.push(createInstance(char.id, level));
    }
    characterStore.update(char.id, { statuses });
  }

  const instances = memoryInstances(targetId);
  if (instances.length > 0) {
    for (const inst of instances) globalStatusManager.patchMetadata(inst.instanceId, { level });
  } else if (options?.scope === 'combat' || !char) {
    const scope = options?.scope ?? 'global';
    const created = globalStatusManager.declareStart(EXHAUSTION_ID, targetId, scope, options?.combatId);
    globalStatusManager.patchMetadata(created.instanceId, { level });
  }

  return { level, lethal: level >= rule.lethalAt };
}

/**
 * 降低 1 级力竭（长休）。降至 0 时结束并清除实例。
 * 返回降低后的等级。
 */
export function decreaseExhaustion(targetId: string): number {
  const current = getExhaustionLevel(targetId);
  const level = Math.max(0, current - 1);

  const char = characterStore.get(targetId);
  if (char) {
    const statuses = (char.statuses ?? [])
      .map(s => (isExhaustion(s) ? { ...s, metadata: { ...s.metadata, level } } : s))
      .filter(s => !(isExhaustion(s) && level <= 0));
    characterStore.update(char.id, { statuses });
  }

  for (const inst of memoryInstances(targetId)) {
    if (level <= 0) globalStatusManager.declareEnd(inst.instanceId);
    else globalStatusManager.patchMetadata(inst.instanceId, { level });
  }

  return level;
}
