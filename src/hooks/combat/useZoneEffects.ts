// 地形区域效果落地：进入区域 / 回合结束时结算伤害，按回合清理过期区域。
// 纯计算由 zoneRules 提供；本 hook 只负责「读沙盘 → 算伤害 → 走 handleApplyDamage → 写日志」。
import { useCallback, useRef } from 'react';
import battlegroundStore from '@/data/battlegroundStore';
import { computeZoneDamage, findTokenPos, zoneStatusOnEvent } from '@/data/zoneRules';
import { parseDice } from '@/utils/diceExpr';
import { rollDice } from '@/data/diceService';
import { saveBonusFor } from '@/data/aoeSaveEngine';
import { globalStatusManager } from '@/data/statusManager';
import statusLibrary from '@/data/statusLibrary';
import type { CombatRecord, OperationLogEntry } from '@/types/combat';
import type { DamageApplication, DamageApplyResult } from '@/types/damage';

export interface UseZoneEffectsProps {
  applyDamage: (event: DamageApplication) => DamageApplyResult | null;
  recordOperation: (combatantId: string | null, text: string, kind: OperationLogEntry['kind']) => void;
}

/** 同一参战者同回合同一区域的重复触发拦截（会话内即时生效，不等 store 回写） */
export function useZoneEffects(record: CombatRecord | null, props: UseZoneEffectsProps) {
  const { applyDamage, recordOperation } = props;
  const firedRef = useRef<Set<string>>(new Set());

  /**
   * 结算一次区域伤害。
   * @param combatantId 目标参战者
   * @param round 当前回合号（模拟模式传 0）
   * @param trigger 进入区域 / 回合结束
   * @param pos 可选：目标当前格子（移动进入时由调用方直接给出，避免读到旧 store）
   */
  const resolveZone = useCallback((
    combatantId: string,
    round: number,
    trigger: 'enter' | 'end_turn',
    pos?: { col: number; row: number } | null,
  ) => {
    if (!record) return null;
    const latest = battlegroundStore.get(record.id);
    if (!latest) return null;
    const combatant = record.combatants.find(c => c.id === combatantId);
    if (!combatant) return null;
    const cell = pos ?? findTokenPos(latest.tokens, combatantId);
    if (!cell) return null;

    const event = computeZoneDamage(latest.zones, combatant, cell, round, trigger, record.id, {
      rollDiceExpr: (expr) => {
        const parsed = parseDice(expr);
        const count = Math.max(1, parsed.count || 1);
        const sides = parsed.sides > 0 ? parsed.sides : 1;
        return rollDice({ sides: sides as 4 | 6 | 8 | 10 | 12 | 20, count, mode: 'sum' }).total + (parsed.bonus || 0);
      },
      rollSave: (ability, dc) => {
        const bonus = saveBonusFor(combatant, ability).bonus;
        const roll = rollDice({ sides: 20, count: 1, mode: 'sum' }).total;
        return { roll, bonus, total: roll + bonus, success: roll + bonus >= dc };
      },
    });
    if (!event) return null;

    // 会话内去重：同一回合同一区域只触发一次（store 的 hitRounds 作为跨帧持久层）
    const fireKey = `${event.zoneId}:${combatantId}:${round}`;
    if (round > 0 && firedRef.current.has(fireKey)) return null;
    if (round > 0) firedRef.current.add(fireKey);

    const result = event.amount > 0
      ? applyDamage({
          targetId: combatantId,
          amount: event.amount,
          sourceId: undefined,
          sourceName: event.zoneLabel,
          sourceKind: 'effect',
          damageType: event.damageType,
        })
      : null;

    // 登记受伤回合：同回合再次进入 / 结束回合不再重复结算
    const zone = (latest.zones ?? []).find(z => z.id === event.zoneId);
    if (round > 0 && zone) {
      battlegroundStore.updateZone(record.id, zone.id, {
        hitRounds: { ...(zone.hitRounds ?? {}), [combatantId]: round },
      });
    }

    // 区域自动豁免失败附加状态（束缚/擒抱类）：与伤害同一触发点结算
    const statusId = zoneStatusOnEvent(event, zone);
    let statusApplied: string | null = null;
    const alreadyHasStatus = statusId
      ? globalStatusManager.getActiveStatuses(combatantId, 'combat').some(i => i.definitionId === statusId)
      : false;
    if (statusId && !alreadyHasStatus) {
      globalStatusManager.applyEffect(combatantId, statusId, 'combat', record.id, {
        combatMode: round > 0 ? 'playback' : 'simulation',
        ...(round > 0 ? { startRound: round } : {}),
        ...(zone?.durationRounds && zone.durationRounds > 0 ? { durationRounds: zone.durationRounds } : {}),
        metadata: { zoneId: event.zoneId },
      });
      statusApplied = statusId;
    }

    const oldHp = result?.oldHp ?? combatant.currentHp ?? 0;
    const newHp = result?.newHp ?? oldHp;
    const triggerText = trigger === 'enter' ? '进入' : '回合结束于';
    let text = `${triggerText}【${event.zoneLabel}】→ ${combatant.name}：【${event.amount}】${event.damageType}伤害`;
    if (event.diceExpr) text += `（${event.diceExpr}）`;
    if (event.save) {
      text += `，${event.save.ability}豁免 ${event.save.roll}${event.save.bonus >= 0 ? '+' : ''}${event.save.bonus}=${event.save.total} vs DC${event.save.dc} ${event.save.success ? '成功' : '失败'}`;
      if (event.save.success && event.save.onSuccess === 'none') text += '，免受伤害';
    }
    if (statusApplied) {
      const statusName = statusLibrary.get(statusApplied)?.name ?? statusApplied;
      text += `，附加【${statusName}】`;
    }
    if (event.resolution && event.amount !== event.baseAmount) {
      text += `（${event.baseAmount}→${event.amount}）`;
    }
    text += `，HP【${oldHp}→${newHp}】`;
    if (result?.tempAbsorbed) text += `，临时HP吸收${result.tempAbsorbed}`;
    if (result?.status === 'unconscious') text += '，击昏';
    else if (result?.status === 'dead') text += '，杀死';
    recordOperation(combatantId, text, 'damage');

    return { event, result };
  }, [record, applyDamage, recordOperation]);

  /** 棋子移动落点后调用（含拖拽与点击两条路径） */
  const handleTokenMoved = useCallback((combatantId: string, pos: { col: number; row: number }, round: number) => {
    return resolveZone(combatantId, round, 'enter', pos);
  }, [resolveZone]);

  /** 完成回合时对当前回合角色结算「在该区域结束回合」伤害 */
  const resolveEndTurnZone = useCallback((combatantId: string, round: number) => {
    return resolveZone(combatantId, round, 'end_turn');
  }, [resolveZone]);

  /** 进入新回合：清理过期区域，返回被移除的区域（供日志） */
  const expireZonesForRound = useCallback((round: number) => {
    if (!record) return [];
    // 清理会话内去重表，避免无界增长
    firedRef.current = new Set(
      [...firedRef.current].filter(key => {
        const parts = key.split(':');
        const r = Number(parts[parts.length - 1]);
        return Number.isFinite(r) && r >= round;
      }),
    );
    return battlegroundStore.expireZones(record.id, round);
  }, [record]);

  return { handleTokenMoved, resolveEndTurnZone, expireZonesForRound };
}
