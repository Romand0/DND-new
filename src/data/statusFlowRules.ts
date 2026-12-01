// 流程状态的持续结算规则（纯函数）：读取实例 metadata.flowStatus，
// 判断目标回合开始/结束时是否触发持续伤害与重复豁免。
import type { StatusFlowSpec, StatusInstance } from '@/types/status';

export type StatusTurnTiming = 'turn_start' | 'turn_end';

export interface StatusTurnPlan {
  instanceId: string;
  statusId: string;
  /** 本时机要结算的持续伤害 */
  tick?: StatusFlowSpec['tick'];
  /** 本时机要执行的重复豁免 */
  save?: StatusFlowSpec['save'];
  /** 本回合已结算过，跳过 */
  alreadyTicked: boolean;
  alreadySaved: boolean;
}

export function readStatusFlowSpec(instance: StatusInstance | null | undefined): StatusFlowSpec | null {
  const raw = instance?.metadata?.flowStatus;
  if (!raw || typeof raw !== 'object') return null;
  return raw as StatusFlowSpec;
}

/**
 * 规划单个状态实例在指定回合时机的结算。
 * 返回 null = 无流程规格 / 时机不匹配 / 本回合已结算。
 */
export function planStatusTurn(
  instance: StatusInstance,
  timing: StatusTurnTiming,
  round: number,
): StatusTurnPlan | null {
  const spec = readStatusFlowSpec(instance);
  if (!spec) return null;
  const saveTiming = spec.tick?.timing ?? 'turn_end';
  const tickDue = !!spec.tick && spec.tick.timing === timing;
  const saveDue = !!spec.save && saveTiming === timing;
  if (!tickDue && !saveDue) return null;

  const alreadyTicked = tickDue && spec.lastTickRound === round;
  const alreadySaved = saveDue && spec.lastSaveRound === round;
  if (alreadyTicked && alreadySaved) return null;
  if (tickDue && alreadyTicked && !saveDue) return null;
  if (saveDue && alreadySaved && !tickDue) return null;

  return {
    instanceId: instance.instanceId,
    statusId: instance.definitionId,
    ...(tickDue && !alreadyTicked && spec.tick ? { tick: spec.tick } : {}),
    ...(saveDue && !alreadySaved && spec.save ? { save: spec.save } : {}),
    alreadyTicked,
    alreadySaved,
  };
}

/** 合并写回 flowStatus 的结算回合标记（调用方交给 patchMetadata） */
export function markStatusTurn(
  instance: StatusInstance,
  patch: { ticked?: boolean; saved?: boolean; round: number },
): StatusFlowSpec {
  const spec = readStatusFlowSpec(instance) ?? {};
  return {
    ...spec,
    ...(patch.ticked ? { lastTickRound: patch.round } : {}),
    ...(patch.saved ? { lastSaveRound: patch.round } : {}),
  };
}
