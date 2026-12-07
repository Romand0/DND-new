// 流程状态持续结算落地：回合开始/结束时按实例 flowStatus 结算持续伤害与重复豁免。
// 纯规则在 statusFlowRules；本 hook 负责掷骰、写伤害、记日志、回写回合标记。
import { useCallback } from 'react';
import combatStore from '@/data/combatStore';
import { globalStatusManager } from '@/data/statusManager';
import statusLibrary from '@/data/statusLibrary';
import { parseDice } from '@/utils/diceExpr';
import { rollDice } from '@/data/diceService';
import { saveBonusFor } from '@/data/aoeSaveEngine';
import { planStatusTurn, readStatusFlowSpec, type StatusTurnTiming } from '@/data/statusFlowRules';
import type { CombatRecord, OperationLogEntry } from '@/types/combat';
import type { DamageApplication, DamageApplyResult } from '@/types/damage';

export interface UseStatusTurnEffectsProps {
  applyDamage: (event: DamageApplication) => DamageApplyResult | null;
  recordOperation: (combatantId: string | null, text: string, kind: OperationLogEntry['kind']) => void;
}

export function useStatusTurnEffects(record: CombatRecord | null, props: UseStatusTurnEffectsProps) {
  const { applyDamage, recordOperation } = props;

  const resolveStatusTurn = useCallback((
    combatantId: string,
    round: number,
    timing: StatusTurnTiming,
  ) => {
    if (!record) return;
    const latest = combatStore.get(record.id) ?? record;
    const combatant = latest.combatants.find(c => c.id === combatantId);
    if (!combatant || combatant.isDead) return;

    const instances = globalStatusManager.getActiveCombatInstances(record.id)
      .filter(i => i.targetId === combatantId);

    for (const instance of instances) {
      const plan = planStatusTurn(instance, timing, round);
      if (!plan) continue;
      const label = statusLibrary.get(instance.definitionId)?.name ?? instance.definitionId;
      let ended = false;
      let flowSpec = readStatusFlowSpec(instance) ?? {};

      if (plan.save) {
        const { bonus } = saveBonusFor(combatant, plan.save.ability);
        const roll = rollDice({ sides: 20, count: 1, mode: 'sum' }).total;
        const total = roll + bonus;
        const success = total >= plan.save.dc;
        recordOperation(
          combatantId,
          `${label} 重复${plan.save.ability}豁免：${roll}${bonus >= 0 ? '+' : ''}${bonus}=${total} vs DC${plan.save.dc} ${success ? '成功' : '失败'}`,
          'status',
        );
        flowSpec = { ...flowSpec, lastSaveRound: round };
        if (success && plan.save.endsOnSuccess) {
          globalStatusManager.declareEnd(instance.instanceId);
          recordOperation(combatantId, `${label} 豁免成功，状态结束`, 'status');
          ended = true;
        } else if (!success && plan.save.failDamage) {
          // 重复豁免失败立即结算伤害（魅影杀手/怪影杀手）
          const fd = plan.save.failDamage;
          const parsed = parseDice(fd.expr);
          const count = Math.max(1, parsed.count || 1);
          const sides = parsed.sides > 0 ? parsed.sides : 1;
          const amount = Math.max(0, rollDice({ sides: sides as 4 | 6 | 8 | 10 | 12 | 20, count, mode: 'sum' }).total + (parsed.bonus || 0));
          const result = amount > 0
            ? applyDamage({
                targetId: combatantId,
                amount,
                sourceId: undefined,
                sourceName: label,
                sourceKind: 'effect',
                damageType: fd.damageType,
              })
            : null;
          recordOperation(
            combatantId,
            `${label} 豁免失败 → ${fd.expr} ${amount}${fd.damageType}伤害${result ? '' : '（已抵消）'}`,
            'damage',
          );
        }
      }

      if (plan.tick && !ended) {
        const parsed = parseDice(plan.tick.expr);
        const count = Math.max(1, parsed.count || 1);
        const sides = parsed.sides > 0 ? parsed.sides : 1;
        const amount = Math.max(0, rollDice({ sides: sides as 4 | 6 | 8 | 10 | 12 | 20, count, mode: 'sum' }).total + (parsed.bonus || 0));
        const result = amount > 0
          ? applyDamage({
              targetId: combatantId,
              amount,
              sourceId: undefined,
              sourceName: label,
              sourceKind: 'effect',
              damageType: plan.tick.damageType,
            })
          : null;
        recordOperation(
          combatantId,
          `${timing === 'turn_start' ? '回合开始' : '回合结束'}【${label}】${plan.tick.expr} → ${amount}${plan.tick.damageType}伤害${result ? '' : '（已抵消）'}`,
          'damage',
        );
        flowSpec = { ...flowSpec, lastTickRound: round };
      }

      if (!ended && (plan.tick || plan.save)) {
        globalStatusManager.patchMetadata(instance.instanceId, { flowStatus: flowSpec });
      }
    }
  }, [record, applyDamage, recordOperation]);

  return { resolveStatusTurn };
}
