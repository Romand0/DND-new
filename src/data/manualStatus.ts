// 手动状态记录的数据层：附加/解除状态实例，封装 statusManager 生命周期与持久化。
// hook 与探针共用同一实现，避免手动状态结算在 UI 与测试之间漂移。
// 语义对齐主动技能 status 通道：放映模式按回合过期，模拟模式永续待手动解除；
// 力竭由 statusManager.applyEffect 内部按等级累积。
import statusLibrary from '@/data/statusLibrary';
import { globalStatusManager } from '@/data/statusManager';
import { persistCombatStatuses } from '@/data/statusPersistence';
import type { StatusInstance } from '@/types/status';

export interface ManualStatusContext {
  recordId: string;
  targetId: string;
  /** 附加时写入实例 metadata 的来源追溯（施加者），供状态面板/回溯显示 */
  sourceId?: string;
  sourceName?: string;
  /** 来源描述文本（法术名/效果名） */
  sourceLabel?: string;
  /** 放映模式：按回合过期；模拟模式：永续待手动解除 */
  isPlayback: boolean;
  /** 放映模式下的施放回合（绝对回合） */
  startRound: number;
}

export interface ManualStatusResult {
  ok: boolean;
  error?: string;
  /** 附加得到的实例（解除操作时为 undefined） */
  instance?: StatusInstance;
  /** 解除的实例数量 */
  removed?: number;
}

/** 附加状态/条件到目标；force 由 DM 裁定，跳过免疫判定 */
export function applyManualStatus(
  statusKey: string,
  rounds: number,
  ctx: ManualStatusContext,
): ManualStatusResult {
  const def = statusLibrary.get(statusKey);
  if (!def) return { ok: false, error: '状态定义不存在' };
  const instance = globalStatusManager.applyEffect(ctx.targetId, statusKey, 'combat', ctx.recordId, {
    metadata: {
      sourceId: ctx.sourceId,
      sourceName: ctx.sourceName,
      ...(ctx.sourceLabel ? { sourceLabel: ctx.sourceLabel } : {}),
      manual: true,
    },
    ...(rounds > 0 ? { durationRounds: rounds } : {}),
    ...(ctx.isPlayback
      ? { combatMode: 'playback' as const, startRound: ctx.startRound }
      : { combatMode: 'simulation' as const }),
  });
  persistCombatStatuses(ctx.recordId);
  return { ok: true, instance };
}

/** 解除目标身上指定状态的所有活跃实例（力竭等多实例按定义 stacking 处理） */
export function removeManualStatus(
  statusKey: string,
  ctx: Pick<ManualStatusContext, 'recordId' | 'targetId'>,
): ManualStatusResult {
  const def = statusLibrary.get(statusKey);
  if (!def) return { ok: false, error: '状态定义不存在' };
  const active = globalStatusManager
    .getActiveStatuses(ctx.targetId, 'combat')
    .filter(i => i.definitionId === statusKey);
  if (active.length === 0) return { ok: false, error: `目标当前没有「${def.name}」状态可解除` };
  for (const inst of active) globalStatusManager.declareEnd(inst.instanceId);
  persistCombatStatuses(ctx.recordId);
  return { ok: true, removed: active.length };
}
