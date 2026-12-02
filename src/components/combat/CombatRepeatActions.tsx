// 持续效果的可重复动作面板：读取战斗域状态的 flowStatus.repeat，
// 当前行动者可消耗对应动作再次治疗/伤害（活力灵光附赠治疗、巫术箭动作续伤）。
import { useEffect, useMemo, useState } from 'react';
import { Repeat, Sparkles } from 'lucide-react';
import { globalStatusManager } from '@/data/statusManager';
import { getCombatantAffinities } from '@/data/combatAffinities';
import { resolveDamage, normalizeDamageType } from '@/data/damageRules';
import { rollDice, type DiceType } from '@/data/diceService';
import { parseDice } from '@/utils/diceExpr';
import type { CombatRecord, Combatant } from '@/types/combat';
import type { StatusFlowSpec, StatusInstance } from '@/types/status';
import type { DamageApplication, DamageApplyResult } from '@/types/damage';

interface Props {
  record: CombatRecord;
  currentTurn: { round: number; combatantId: string } | null;
  combatantPositions?: Record<string, { col: number; row: number } | null | undefined> | null;
  canUseAction: (combatantId: string) => boolean;
  canUseBonusAction: (combatantId: string) => boolean;
  consumeAction: (combatantId: string) => void;
  consumeBonusAction: (combatantId: string) => void;
  onApplyDamage: (event: DamageApplication) => DamageApplyResult | null;
  onApplyHealing: (targetId: string, amount: number) => unknown;
}

interface RepeatEntry {
  instance: StatusInstance;
  repeat: NonNullable<StatusFlowSpec['repeat']>;
}

function rollExpr(expr: string): number {
  const parsed = parseDice(expr);
  if (parsed.sides <= 0) return Math.max(0, parsed.bonus);
  const result = rollDice({
    sides: parsed.sides as DiceType,
    count: Math.max(1, parsed.count),
    mode: 'sum',
  });
  return result.total + parsed.bonus;
}

export default function CombatRepeatActions({
  record,
  currentTurn,
  combatantPositions,
  canUseAction,
  canUseBonusAction,
  consumeAction,
  consumeBonusAction,
  onApplyDamage,
  onApplyHealing,
}: Props) {
  const [version, setVersion] = useState(0);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, string>>({});

  useEffect(() => {
    const unsubStatus = globalStatusManager.subscribe(() => setVersion(v => v + 1));
    return () => { unsubStatus(); };
  }, []);

  const ownerId = currentTurn?.combatantId ?? null;
  const entries = useMemo<RepeatEntry[]>(() => {
    if (!ownerId) return [];
    return globalStatusManager.getActiveCombatInstances(record.id)
      .map(instance => {
        const repeat = (instance.metadata?.flowStatus as StatusFlowSpec | undefined)?.repeat;
        if (!repeat || repeat.ownerId !== ownerId || !repeat.expr) return null;
        return { instance, repeat };
      })
      .filter((entry): entry is RepeatEntry => !!entry);
    // version 依赖：状态增删/过期时重新收集
  }, [record.id, ownerId, version]);

  if (!ownerId || entries.length === 0) return null;

  const combatantsById = new Map(record.combatants.map(c => [c.id, c]));

  const inAura = (owner: Combatant, candidate: Combatant, feet: number): boolean => {
    if (candidate.id === owner.id) return true;
    const a = combatantPositions?.[owner.id];
    const b = combatantPositions?.[candidate.id];
    if (!a || !b) return true;
    return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row)) * 5 <= feet;
  };

  const run = (entry: RepeatEntry) => {
    const { repeat, instance } = entry;
    const usable = repeat.action === 'bonus' ? canUseBonusAction(ownerId) : canUseAction(ownerId);
    if (!usable) {
      setResults(r => ({ ...r, [instance.instanceId]: repeat.action === 'bonus' ? '附赠动作已用完' : '动作已用完' }));
      return;
    }
    const targetId = choices[instance.instanceId] ?? instance.targetId;
    const target = combatantsById.get(targetId);
    if (!target) {
      setResults(r => ({ ...r, [instance.instanceId]: '目标不存在' }));
      return;
    }
    const amount = rollExpr(repeat.expr);
    if (repeat.action === 'bonus') consumeBonusAction(ownerId);
    else consumeAction(ownerId);

    if (repeat.effect === 'healing') {
      onApplyHealing(target.id, amount);
      setResults(r => ({ ...r, [instance.instanceId]: `${repeat.name}：${target.name} 恢复 ${amount} 点生命` }));
    } else {
      const affinities = getCombatantAffinities(target, record.id);
      const resolution = resolveDamage(
        [{ amount, type: normalizeDamageType(repeat.damageType) ?? '力场' }],
        affinities,
        { kind: 'spell', magical: true },
      );
      const applied = onApplyDamage({
        targetId: target.id,
        amount: resolution.final,
        sourceId: ownerId,
        sourceName: repeat.name,
        sourceKind: 'spell',
        damageType: repeat.damageType ?? 'force',
      });
      const dealt = applied?.damage ?? resolution.final;
      setResults(r => ({ ...r, [instance.instanceId]: `${repeat.name}：${target.name} 受到 ${dealt} 点${repeat.damageType ?? '力场'}伤害` }));
    }
  };

  return (
    <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
        <Repeat className="w-4 h-4" />
        持续效果动作
      </div>
      {entries.map(({ instance, repeat }) => {
        const owner = combatantsById.get(ownerId);
        const targetId = choices[instance.instanceId] ?? instance.targetId;
        const candidates = owner && repeat.auraFeet
          ? record.combatants.filter(c => inAura(owner, c, repeat.auraFeet!))
          : [];
        const usable = repeat.action === 'bonus' ? canUseBonusAction(ownerId) : canUseAction(ownerId);
        return (
          <div key={instance.instanceId} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 dark:text-text-dark light:text-text-light">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              {repeat.name}
              <span className="text-[10px] px-1 rounded bg-primary/10 text-primary">
                {repeat.action === 'bonus' ? '附赠动作' : '动作'}
              </span>
            </span>
            {repeat.auraFeet && candidates.length > 0 && (
              <select
                value={targetId}
                onChange={e => setChoices(c => ({ ...c, [instance.instanceId]: e.target.value }))}
                className="rounded-md border px-2 py-1 dark:bg-bg-dark light:bg-bg-light-2 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
              >
                {candidates.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            <button
              onClick={() => run({ instance, repeat })}
              disabled={!usable}
              className="rounded-md px-2.5 py-1 font-medium bg-primary text-white hover:bg-primary/90 disabled:opacity-40"
            >
              使用（{repeat.expr}）
            </button>
            {results[instance.instanceId] && (
              <span className="text-emerald-500">{results[instance.instanceId]}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
