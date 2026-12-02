// 试验场·状态附加面板：为任意参战者附加/解除状态库任意状态。
// 数据源 statusLibrary.list() 与 globalStatusManager，与战斗引擎同一状态机。
// damage_affinity 通用伤害修饰按 flowCompiler status 分支同构的 Effect 注入（实例级）。
import { useEffect, useMemo, useState } from 'react';
import { Plus, X, Zap, Dices, TrendingUp, ArrowUp } from 'lucide-react';
import statusLibrary from '@/data/statusLibrary';
import { globalStatusManager } from '@/data/statusManager';
import { immunityLabelFor } from '@/data/conditionImmunity';
import { getExhaustionLevel, increaseExhaustion } from '@/data/exhaustionRules';
import { GENERIC_ADVANTAGE_STATUS_ID, GENERIC_AFFINITY_STATUS_ID } from '@/lib/flowCompiler';
import { getCombatRoundCtx } from '@/data/combatAffinities';
import combatStore from '@/data/combatStore';
import type { AdvantageEffectConfig, CheckModifierMode, CheckScene, Combatant } from '@/types/combat';
import type { Effect, StatusDefinition, StatusInstance } from '@/types/status';

const AFFINITY_KINDS = [
  { kind: 'resistance', label: '抗性', effectType: 'damage_resistance' as const },
  { kind: 'immunity', label: '免疫', effectType: 'damage_immunity' as const },
  { kind: 'vulnerability', label: '易伤', effectType: 'damage_vulnerability' as const },
];

const DAMAGE_TYPES = [
  { key: 'bludgeoning', label: '钝击' },
  { key: 'piercing', label: '穿刺' },
  { key: 'slashing', label: '挥砍' },
  { key: 'fire', label: '火焰' },
  { key: 'cold', label: '冷冻' },
  { key: 'lightning', label: '闪电' },
  { key: 'thunder', label: '雷鸣' },
  { key: 'acid', label: '强酸' },
  { key: 'poison', label: '毒素' },
  { key: 'necrotic', label: '死灵' },
  { key: 'radiant', label: '光耀' },
  { key: 'force', label: '力场' },
  { key: 'psychic', label: '心灵' },
];

/** 奖惩适用范围候选（DM 手动附加用） */
const MODIFIER_SCENES: Array<{ key: CheckScene | 'any' | 'attack' | 'check'; label: string }> = [
  { key: 'any', label: '任意检定' },
  { key: 'attack', label: '攻击检定' },
  { key: 'check', label: '属性/技能检定' },
  { key: 'attack_melee', label: '近战攻击' },
  { key: 'attack_ranged', label: '远程攻击' },
  { key: 'spell_attack', label: '法术攻击' },
  { key: 'saving_throw', label: '豁免检定' },
];

/** 优劣势适用范围候选（DM 手动附加用） */
const ADVANTAGE_SCENES: Array<{ key: string; label: string }> = [
  { key: 'any', label: '任意检定' },
  { key: 'attack', label: '攻击检定（全部）' },
  { key: 'check', label: '属性/技能检定（全部）' },
  { key: 'attack_melee', label: '近战攻击' },
  { key: 'attack_ranged', label: '远程攻击' },
  { key: 'attack_thrown', label: '投掷攻击' },
  { key: 'spell_attack', label: '法术攻击' },
  { key: 'ability_check', label: '属性检定' },
  { key: 'skill_check', label: '技能检定' },
  { key: 'saving_throw', label: '豁免检定' },
];

/** 优劣势可限制的属性候选 */
const ADVANTAGE_ABILITIES: Array<{ key: string; label: string }> = [
  { key: 'strength', label: '力量' },
  { key: 'dexterity', label: '敏捷' },
  { key: 'constitution', label: '体质' },
  { key: 'intelligence', label: '智力' },
  { key: 'wisdom', label: '感知' },
  { key: 'charisma', label: '魅力' },
];

const SOURCE_KINDS = [
  { key: '', label: '全部来源' },
  { key: 'weapon', label: '武器' },
  { key: 'spell', label: '法术' },
  { key: 'effect', label: '效果' },
];

interface Props {
  recordId: string;
  combatant: Combatant;
}

export default function StatusAttachPanel({ recordId, combatant }: Props) {
  const [tick, setTick] = useState(0);
  const [affinityKind, setAffinityKind] = useState<'resistance' | 'immunity' | 'vulnerability'>('resistance');
  const [selectedTypes, setSelectedTypes] = useState<string[]>(['fire']);
  const [sourceKind, setSourceKind] = useState('');
  const [durationRounds, setDurationRounds] = useState(0);
  const [untilNextTurn, setUntilNextTurn] = useState(false);
  const [turnCount, setTurnCount] = useState(1);
  const [error, setError] = useState('');
  // 检定奖惩手动附加（状态型）：方向/骰子/范围/强制/持续
  const [modMode, setModMode] = useState<CheckModifierMode>('bonus');
  const [modDiceCount, setModDiceCount] = useState(1);
  const [modDiceSides, setModDiceSides] = useState(4);
  const [modFlat, setModFlat] = useState(0);
  const [modScene, setModScene] = useState<'any' | 'attack' | 'check' | 'attack_melee' | 'attack_ranged' | 'spell_attack' | 'saving_throw'>('any');
  const [modForced, setModForced] = useState(true);
  const [modDurationRounds, setModDurationRounds] = useState(0);
  const [modLabel, setModLabel] = useState('祝福术');
  // 次数型奖惩手动附加
  const [modUses, setModUses] = useState(3);
  // 优劣势手动附加（状态型）：方向/范围/属性/作用方向/持续
  const [advMode, setAdvMode] = useState<'advantage' | 'disadvantage'>('advantage');
  const [advScene, setAdvScene] = useState<'any' | 'attack' | 'check' | 'attack_melee' | 'attack_ranged' | 'attack_thrown' | 'spell_attack' | 'ability_check' | 'skill_check' | 'saving_throw'>('attack');
  const [advAbility, setAdvAbility] = useState<'' | 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma'>('');
  const [advAppliesTo, setAdvAppliesTo] = useState<'self' | 'incoming'>('self');
  const [advDurationRounds, setAdvDurationRounds] = useState(0);
  const [advLabel, setAdvLabel] = useState('妖火');

  // 状态实例无订阅通道：操作后手动 tick + 轮询兜底过期/倒计时刷新
  useEffect(() => {
    const timer = window.setInterval(() => setTick(t => t + 1), 3000);
    return () => window.clearInterval(timer);
  }, []);

  const activeInstances = useMemo(() => {
    void tick;
    return globalStatusManager.getActiveStatuses(combatant.id, 'combat', getCombatRoundCtx(recordId));
  }, [combatant.id, recordId, tick]);

  const isPlayback = useMemo(
    () => combatStore.get(recordId)?.mode === 'playback',
    [recordId, tick],
  );

  const conditionDefinitions = useMemo(() => statusLibrary.list('condition'), []);
  const effectDefinitions = useMemo(() => statusLibrary.list('effect'), []);
  const activeDefIds = useMemo(
    () => new Set(activeInstances.map(i => i.definitionId)),
    [activeInstances],
  );

  const handleAttach = (def: StatusDefinition) => {
    // 条件免疫：免疫的状态不可附加（5e 状态免疫语义）
    const immuneLabel = immunityLabelFor(combatant, def.id);
    if (immuneLabel) {
      setError(`「${combatant.name}」免疫${immuneLabel}，无法附加该状态`);
      return;
    }
    if (def.id === 'exhaustion') {
      const { level, lethal } = increaseExhaustion(combatant.id, { scope: 'combat', combatId: recordId });
      if (lethal) {
        const record = combatStore.get(recordId);
        if (record) {
          combatStore.update(recordId, {
            combatants: record.combatants.map(c =>
              c.id === combatant.id ? { ...c, isDead: true, isUnconscious: false, currentHp: 0 } : c
            ),
            updatedAt: Date.now(),
          });
        }
        setError(`力竭达到 ${level} 级：${combatant.name} 死亡`);
      } else {
        setError('');
      }
      setTick(t => t + 1);
      return;
    }
    try {
      globalStatusManager.applyEffect(combatant.id, def.id, 'combat', recordId);
      setTick(t => t + 1);
    } catch (e) {
      setError(`附加「${def.name}」失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleDetach = (instance: StatusInstance) => {
    globalStatusManager.declareEnd(instance.instanceId);
    setTick(t => t + 1);
  };

  const handleStandUp = () => {
    const record = combatStore.get(recordId);
    const result = combatStore.standUpFromProne(
      recordId,
      combatant.id,
      record?.mode ?? 'simulation',
      record?.mode === 'playback',
    );
    if (!result.ok) {
      setError(result.reason ?? '起身失败');
      return;
    }
    setError(`起身完成${result.cost ? `（消耗 ${result.cost} 尺移动力）` : ''}`);
    setTick(t => t + 1);
  };

  const handleAttachAffinity = () => {
    setError('');
    if (selectedTypes.length === 0) {
      setError('请至少选择一种伤害类型');
      return;
    }
    const kindMeta = AFFINITY_KINDS.find(k => k.kind === affinityKind)!;
    const effect: Effect = {
      id: `proving.damage_affinity.${affinityKind}`,
      type: kindMeta.effectType,
      target: 'self',
      config: {
        types: [...selectedTypes],
        ...(sourceKind ? { sourceKind } : {}),
      },
      description:
        `${kindMeta.label}：${selectedTypes.map(t => DAMAGE_TYPES.find(d => d.key === t)?.label ?? t).join('、')}` +
        (sourceKind ? `（来源：${SOURCE_KINDS.find(s => s.key === sourceKind)?.label}）` : ''),
    };
    try {
      const playback = combatStore.get(recordId)?.mode === 'playback';
      const durationSpecified = durationRounds > 0 || untilNextTurn;
      globalStatusManager.applyEffect(
        combatant.id,
        GENERIC_AFFINITY_STATUS_ID,
        'combat',
        recordId,
        {
          instanceEffects: [effect],
          ...(durationRounds > 0 ? { durationRounds } : {}),
          ...(durationSpecified && playback
            ? {
                combatMode: 'playback' as const,
                startRound: getCombatRoundCtx(recordId).currentRound ?? 0,
                // 锚定目标自身：「持续到其下一回合」= 持续到该参战者下一次回合开始
                ...(untilNextTurn
                  ? { untilNextTurn: true, anchorCombatantId: combatant.id, turnCount: Math.max(1, Math.floor(turnCount) || 1) }
                  : {}),
              }
            : durationSpecified
              ? { combatMode: 'simulation' as const }
              : {}),
        },
      );
      setTick(t => t + 1);
    } catch (e) {
      setError(`附加伤害${kindMeta.label}失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /** 附加状态型检定奖惩（随状态过期/专注联动/手动解除） */
  const handleAttachModifier = () => {
    setError('');
    const dice = { count: Math.max(0, Math.floor(modDiceCount) || 0), sides: Math.max(0, Math.floor(modDiceSides) || 0), flatBonus: Number(modFlat) || 0 };
    if (dice.count <= 0 || dice.sides <= 0) {
      if (Math.abs(dice.flatBonus) === 0) {
        setError('请配置骰子或固定值');
        return;
      }
    }
    const effect: Effect = {
      id: `manual.check_modifier.${modMode}`,
      type: 'check_modifier',
      target: 'self',
      config: {
        mode: modMode,
        dice,
        scene: modScene,
        forced: modMode === 'penalty' ? true : modForced,
        label: modLabel.trim() || '检定奖惩',
      },
      description: `${modLabel.trim() || '检定奖惩'}：${modMode === 'penalty' ? '惩罚' : '奖励'} ${dice.count > 0 && dice.sides > 0 ? `${dice.count}d${dice.sides}` : ''}${dice.flatBonus ? `${dice.flatBonus > 0 ? '+' : ''}${dice.flatBonus}` : ''}`,
    };
    try {
      const playback = combatStore.get(recordId)?.mode === 'playback';
      globalStatusManager.applyEffect(combatant.id, 'check_modifier', 'combat', recordId, {
        instanceEffects: [effect],
        ...(modDurationRounds > 0 ? { durationRounds: modDurationRounds } : {}),
        ...(modDurationRounds > 0 && playback
          ? { combatMode: 'playback' as const, startRound: getCombatRoundCtx(recordId).currentRound ?? 0 }
          : modDurationRounds > 0
            ? { combatMode: 'simulation' as const }
            : {}),
      });
      setTick(t => t + 1);
    } catch (e) {
      setError(`附加检定奖惩失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /** 附加次数型检定奖惩（次数用完即消失，如激励） */
  const handleAttachModifierUses = () => {
    setError('');
    const dice = { count: Math.max(0, Math.floor(modDiceCount) || 0), sides: Math.max(0, Math.floor(modDiceSides) || 0), flatBonus: Number(modFlat) || 0 };
    if (dice.count <= 0 && Math.abs(dice.flatBonus) === 0) {
      setError('请配置骰子或固定值');
      return;
    }
    combatStore.addPendingCheckModifier(recordId, combatant.id, {
      fromName: combatant.name,
      reason: modLabel.trim() || '检定奖惩',
      mode: modMode,
      dice,
      scene: modScene,
      forced: modMode === 'penalty' ? true : modForced,
      uses: Math.max(1, Math.floor(modUses) || 1),
      createdRound: getCombatRoundCtx(recordId).currentRound ?? 0,
      expireRound: -1,
    });
    setTick(t => t + 1);
  };

  /** 附加状态型优劣势（随状态过期/专注联动/手动解除） */
  const handleAttachAdvantage = () => {
    setError('');
    const effect: Effect = {
      id: `manual.advantage.${advMode}.${advScene}${advAbility ? `.${advAbility}` : ''}`,
      type: 'advantage',
      target: 'self',
      config: {
        mode: advMode,
        scene: advScene,
        appliesTo: advAppliesTo,
        ...(advAbility ? { ability: advAbility } : {}),
        label: advLabel.trim() || '优劣势',
      } satisfies AdvantageEffectConfig,
      description: `${advLabel.trim() || '优劣势'}：${advMode === 'advantage' ? '优势' : '劣势'}`,
    };
    try {
      const playback = combatStore.get(recordId)?.mode === 'playback';
      globalStatusManager.applyEffect(combatant.id, GENERIC_ADVANTAGE_STATUS_ID, 'combat', recordId, {
        instanceEffects: [effect],
        ...(advDurationRounds > 0 ? { durationRounds: advDurationRounds } : {}),
        ...(advDurationRounds > 0 && playback
          ? { combatMode: 'playback' as const, startRound: getCombatRoundCtx(recordId).currentRound ?? 0 }
          : advDurationRounds > 0
            ? { combatMode: 'simulation' as const }
            : {}),
      });
      setTick(t => t + 1);
    } catch (e) {
      setError(`附加优劣势失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const remainingText = (instance: StatusInstance): string => {
    if (instance.expirePolicy === 'manual') {
      return instance.durationRounds ? `模拟模式·不限回合（配置 ${instance.durationRounds} 回合）` : '手动取消';
    }
    if (instance.expirePolicy === 'combatantTurn') {
      // 锚定参战者回合：轮到锚定者第 N 个回合时，查询层会判定过期
      const ctx = getCombatRoundCtx(recordId);
      const turnRound = ctx.turnRound ?? ctx.currentRound ?? 0;
      const n = instance.turnCount ?? 1;
      if (ctx.turnCombatantId != null && ctx.turnCombatantId === instance.anchorCombatantId && turnRound >= (instance.startRound ?? 0) + n) {
        return '本次行动后结束';
      }
      return n === 1 ? '到其下一回合' : `到其下 ${n} 个回合`;
    }
    if (instance.expirePolicy === 'rounds' && instance.expiresAtRound != null) {
      const ctx = getCombatRoundCtx(recordId);
      if (ctx.currentRound == null) return `持续 ${instance.durationRounds} 回合`;
      const left = instance.expiresAtRound - ctx.currentRound;
      return left <= 0 ? '本回合结束' : `剩 ${left} 回合`;
    }
    if (!instance.expiresAt) return '永久';
    const ms = instance.expiresAt - Date.now();
    if (ms <= 0) return '即将过期';
    if (ms < 60000) return `剩 ${Math.ceil(ms / 6000)} 回合`;
    return `剩 ${Math.ceil(ms / 60000)} 分钟`;
  };

  return (
    <div className="space-y-4">
      {error && (
        <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded p-2">
          {error}
        </div>
      )}

      {/* 当前生效清单 */}
      <div>
        <h4 className="text-xs font-semibold dark:text-text-dark light:text-text-light mb-2">
          当前生效（{activeInstances.length}）
        </h4>
        {activeInstances.length === 0 ? (
          <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">无激活状态</p>
        ) : (
          <div className="space-y-1.5">
            {activeInstances.map(instance => {
              const def = statusLibrary.get(instance.definitionId);
              const metaEffects = (instance.metadata?.effects ?? []) as Effect[];
              return (
                <div
                  key={instance.instanceId}
                  className="flex items-center justify-between text-xs rounded border border-gray-200 dark:border-gray-700 px-2 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="font-medium dark:text-text-dark light:text-text-light truncate">
                      {def?.name ?? instance.definitionId}
                      {instance.definitionId === 'exhaustion' && (
                        <span className="ml-1.5 text-[10px] font-semibold text-amber-500">
                          Lv.{getExhaustionLevel(combatant.id) || (instance.metadata?.level as number) || 1}
                        </span>
                      )}
                    </div>
                    <div className="dark:text-text-dark-muted light:text-text-light-muted truncate">
                      {remainingText(instance)}
                      {metaEffects.map(e => e.description).filter(Boolean).join('；') && ` · ${metaEffects.map(e => e.description).filter(Boolean).join('；')}`}
                    </div>
                  </div>
                  {instance.definitionId === 'prone' && (
                    <button
                      onClick={handleStandUp}
                      className="ml-2 shrink-0 p-1 rounded text-accent hover:bg-accent/10"
                      title="起身（消耗一半速度的移动力）"
                    >
                      <ArrowUp size={13} />
                    </button>
                  )}
                  <button
                    onClick={() => handleDetach(instance)}
                    className="ml-2 shrink-0 p-1 rounded text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30"
                    title="解除"
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 次数型奖惩清单（不进状态系统，单独展示） */}
      {(() => {
        const pendingMods = (combatant.pendingCheckModifiers ?? []).filter(m => m.remainingUses > 0);
        if (pendingMods.length === 0) return null;
        return (
          <div>
            <h4 className="text-xs font-semibold dark:text-text-dark light:text-text-light mb-2">
              次数型奖惩（{pendingMods.length}）
            </h4>
            <div className="space-y-1.5">
              {pendingMods.map(m => (
                <div
                  key={m.id}
                  className="flex items-center justify-between text-xs rounded border border-gray-200 dark:border-gray-700 px-2 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="font-medium dark:text-text-dark light:text-text-light truncate">
                      {m.reason}
                      <span className={`ml-1.5 text-[10px] ${m.mode === 'penalty' ? 'text-amber-400' : 'text-emerald-400'}`}>
                        {m.mode === 'penalty' ? '惩罚' : '奖励'}
                      </span>
                    </div>
                    <div className="dark:text-text-dark-muted light:text-text-light-muted truncate">
                      剩余 {m.remainingUses}/{m.totalUses} 次 · {m.dice.count > 0 ? `${m.dice.count}d${m.dice.sides}` : ''}
                      {m.dice.flatBonus ? `${m.dice.flatBonus > 0 ? '+' : ''}${m.dice.flatBonus}` : ''}
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      combatStore.removePendingCheckModifier(recordId, combatant.id, m.id);
                      setTick(t => t + 1);
                    }}
                    className="ml-2 shrink-0 p-1 rounded text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30"
                    title="移除"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* 通用伤害修饰 */}
      <div className="rounded border border-dashed border-gray-300 dark:border-gray-600 p-2.5 space-y-2">
        <h4 className="text-xs font-semibold dark:text-text-dark light:text-text-light flex items-center gap-1">
          <Zap size={12} /> 伤害修饰（抗性/免疫/易伤）
        </h4>
        <div className="flex gap-1">
          {AFFINITY_KINDS.map(k => (
            <button
              key={k.kind}
              onClick={() => setAffinityKind(k.kind as 'resistance' | 'immunity' | 'vulnerability')}
              className={`flex-1 text-xs py-1 rounded ${
                affinityKind === k.kind
                  ? 'bg-accent text-white'
                  : 'bg-gray-100 dark:bg-gray-800 dark:text-text-dark-muted light:text-text-light-muted'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          {DAMAGE_TYPES.map(d => (
            <button
              key={d.key}
              onClick={() =>
                setSelectedTypes(prev =>
                  prev.includes(d.key) ? prev.filter(t => t !== d.key) : [...prev, d.key],
                )
              }
              className={`text-[11px] px-1.5 py-0.5 rounded border ${
                selectedTypes.includes(d.key)
                  ? 'bg-accent/15 border-accent text-accent'
                  : 'border-gray-200 dark:border-gray-700 dark:text-text-dark-muted light:text-text-light-muted'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2 items-center text-xs">
          <select
            value={sourceKind}
            onChange={e => setSourceKind(e.target.value)}
            className="flex-1 rounded border border-gray-200 dark:border-gray-700 bg-transparent text-xs px-1 py-1 dark:text-text-dark light:text-text-light"
          >
            {SOURCE_KINDS.map(s => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
          <input
            type="checkbox"
            checked={untilNextTurn}
            onChange={e => setUntilNextTurn(e.target.checked)}
            title="持续到该参战者的第 N 个回合开始（如剑刃防护「直到你的下一回合」）"
          />
          <span className="dark:text-text-dark-muted light:text-text-light-muted shrink-0">到其第</span>
          <input
            type="number"
            min={1}
            value={turnCount}
            onChange={e => setTurnCount(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
            onBlur={() => setTurnCount(Math.max(1, Math.floor(Number(turnCount)) || 1))}
            disabled={!untilNextTurn}
            className="w-12 rounded border border-gray-200 dark:border-gray-700 bg-transparent text-xs px-1 py-1 disabled:opacity-50 dark:text-text-dark light:text-text-light"
            title="1 = 下一回合，2 = 下下回合…"
          />
          <span className="dark:text-text-dark-muted light:text-text-light-muted shrink-0">回合</span>
          <input
            type="number"
            min={0}
            value={durationRounds}
            onChange={e => setDurationRounds(Math.max(0, Math.floor(Number(e.target.value)) || 0))}
            onBlur={() => setDurationRounds(Math.max(0, Math.floor(Number(durationRounds)) || 0))}
            className="w-16 rounded border border-gray-200 dark:border-gray-700 bg-transparent text-xs px-1 py-1 dark:text-text-dark light:text-text-light"
            title="持续回合数，0 = 永久"
          />
          <span className="dark:text-text-dark-muted light:text-text-light-muted shrink-0">回合（0=永久）</span>
        </div>
        <button
          onClick={handleAttachAffinity}
          className="w-full text-xs py-1.5 rounded bg-accent text-white hover:opacity-90 flex items-center justify-center gap-1"
        >
          <Plus size={12} /> 附加伤害修饰
        </button>
      </div>

      {/* 检定奖惩（手动附加：状态型 / 次数型） */}
      <div className="rounded border border-dashed border-gray-300 dark:border-gray-600 p-2.5 space-y-2">
        <h4 className="text-xs font-semibold dark:text-text-dark light:text-text-light flex items-center gap-1">
          <Dices size={12} /> 检定奖惩（祝福术 / 激励）
        </h4>
        <div className="flex gap-1">
          {(['bonus', 'penalty'] as CheckModifierMode[]).map(m => (
            <button
              key={m}
              onClick={() => setModMode(m)}
              className={`flex-1 text-xs py-1 rounded ${
                modMode === m ? 'bg-accent text-white' : 'bg-gray-100 dark:bg-gray-800 dark:text-text-dark-muted light:text-text-light-muted'
              }`}
            >
              {m === 'bonus' ? '奖励（+）' : '惩罚（-）'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5 items-center text-xs">
          <input
            value={modLabel}
            onChange={e => setModLabel(e.target.value)}
            placeholder="来源名（如祝福术）"
            className="flex-1 min-w-24 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 dark:text-text-dark light:text-text-light"
          />
          <input
            type="number" min={0} value={modDiceCount}
            onChange={e => setModDiceCount(Math.max(0, Math.floor(Number(e.target.value)) || 0))}
            className="w-12 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 text-center dark:text-text-dark light:text-text-light"
            title="骰子个数"
          />
          <span className="dark:text-text-dark-muted light:text-text-light-muted">d</span>
          <input
            type="number" min={0} value={modDiceSides}
            onChange={e => setModDiceSides(Math.max(0, Math.floor(Number(e.target.value)) || 0))}
            className="w-12 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 text-center dark:text-text-dark light:text-text-light"
            title="骰面数"
          />
          <span className="dark:text-text-dark-muted light:text-text-light-muted">+</span>
          <input
            type="number" value={modFlat}
            onChange={e => setModFlat(Number(e.target.value) || 0)}
            className="w-12 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 text-center dark:text-text-dark light:text-text-light"
            title="固定加值"
          />
        </div>
        <div className="flex flex-wrap gap-1.5 items-center text-xs">
          <select
            value={modScene}
            onChange={e => setModScene(e.target.value as typeof modScene)}
            className="flex-1 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 dark:text-text-dark light:text-text-light"
          >
            {MODIFIER_SCENES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <label className="flex items-center gap-1 dark:text-text-dark-muted light:text-text-light-muted">
            <input
              type="checkbox"
              checked={modMode === 'penalty' ? true : modForced}
              disabled={modMode === 'penalty'}
              onChange={e => setModForced(e.target.checked)}
            />
            强制
          </label>
          <span className="dark:text-text-dark-muted light:text-text-light-muted">持续</span>
          <input
            type="number" min={0} value={modDurationRounds}
            onChange={e => setModDurationRounds(Math.max(0, Math.floor(Number(e.target.value)) || 0))}
            className="w-14 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 text-center dark:text-text-dark light:text-text-light"
            title="0 = 永续待手动取消"
          />
          <span className="dark:text-text-dark-muted light:text-text-light-muted">回合</span>
        </div>
        <button
          onClick={handleAttachModifier}
          className="w-full text-xs py-1.5 rounded bg-accent text-white hover:opacity-90 flex items-center justify-center gap-1"
        >
          <Plus size={12} /> 附加状态型奖惩
        </button>
        <div className="flex gap-1.5 items-center text-xs">
          <span className="dark:text-text-dark-muted light:text-text-light-muted">次数</span>
          <input
            type="number" min={1} value={modUses}
            onChange={e => setModUses(Math.max(1, Math.floor(Number(e.target.value)) || 1))}
            className="w-14 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 text-center dark:text-text-dark light:text-text-light"
          />
          <button
            onClick={handleAttachModifierUses}
            className="flex-1 text-xs py-1.5 rounded border border-accent text-accent hover:bg-accent/10"
          >
            附加次数型奖惩（用完消失）
          </button>
        </div>
      </div>

      {/* 优劣势（手动附加：状态型） */}
      <div className="rounded border border-dashed border-gray-300 dark:border-gray-600 p-2.5 space-y-2">
        <h4 className="text-xs font-semibold dark:text-text-dark light:text-text-light flex items-center gap-1">
          <TrendingUp size={12} /> 优劣势（妖火 / 克敌先机）
        </h4>
        <div className="flex gap-1">
          {(['advantage', 'disadvantage'] as const).map(m => (
            <button
              key={m}
              onClick={() => setAdvMode(m)}
              className={`flex-1 text-xs py-1 rounded ${
                advMode === m ? 'bg-accent text-white' : 'bg-gray-100 dark:bg-gray-800 dark:text-text-dark-muted light:text-text-light-muted'
              }`}
            >
              {m === 'advantage' ? '优势（取高）' : '劣势（取低）'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5 items-center text-xs">
          <input
            value={advLabel}
            onChange={e => setAdvLabel(e.target.value)}
            placeholder="来源名（如妖火）"
            className="flex-1 min-w-24 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 dark:text-text-dark light:text-text-light"
          />
          <select
            value={advScene}
            onChange={e => setAdvScene(e.target.value as typeof advScene)}
            className="flex-1 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 dark:text-text-dark light:text-text-light"
          >
            {ADVANTAGE_SCENES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5 items-center text-xs">
          <select
            value={advAbility}
            onChange={e => setAdvAbility(e.target.value as typeof advAbility)}
            className="flex-1 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 dark:text-text-dark light:text-text-light"
            title="仅对指定属性的豁免/检定生效"
          >
            <option value="">不限属性</option>
            {ADVANTAGE_ABILITIES.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
          </select>
          <select
            value={advAppliesTo}
            onChange={e => setAdvAppliesTo(e.target.value as 'self' | 'incoming')}
            className="flex-1 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 dark:text-text-dark light:text-text-light"
            title="作用方向"
          >
            <option value="self">影响其自身检定</option>
            <option value="incoming">影响针对其的检定</option>
          </select>
          <span className="dark:text-text-dark-muted light:text-text-light-muted">持续</span>
          <input
            type="number" min={0} value={advDurationRounds}
            onChange={e => setAdvDurationRounds(Math.max(0, Math.floor(Number(e.target.value)) || 0))}
            className="w-14 rounded border border-gray-200 dark:border-gray-700 bg-transparent px-1 py-1 text-center dark:text-text-dark light:text-text-light"
            title="0 = 永续待手动取消"
          />
          <span className="dark:text-text-dark-muted light:text-text-light-muted">回合</span>
        </div>
        <button
          onClick={handleAttachAdvantage}
          className="w-full text-xs py-1.5 rounded bg-accent text-white hover:opacity-90 flex items-center justify-center gap-1"
        >
          <Plus size={12} /> 附加优劣势
        </button>
      </div>

      {/* 标准条件库 */}
      <div>
        <h4 className="text-xs font-semibold dark:text-text-dark light:text-text-light mb-2">
          标准条件（{conditionDefinitions.length}）
        </h4>
        <div className="space-y-1.5 max-h-64 overflow-y-auto">
          {conditionDefinitions.map(def => (
            <div
              key={def.id}
              className="flex items-center justify-between text-xs rounded border border-gray-200 dark:border-gray-700 px-2 py-1.5"
            >
              <div className="min-w-0">
                <div className="font-medium dark:text-text-dark light:text-text-light truncate">
                  {def.name}
                  {activeDefIds.has(def.id) && (
                    <span className="ml-1.5 text-[10px] text-accent">已激活</span>
                  )}
                </div>
                <div className="dark:text-text-dark-muted light:text-text-light-muted truncate">
                  {def.shortDescription || def.description}
                </div>
              </div>
              <button
                onClick={() => handleAttach(def)}
                className="ml-2 shrink-0 p-1 rounded text-accent hover:bg-accent/10"
                title={def.id === 'exhaustion' ? '提升 1 级力竭' : activeDefIds.has(def.id) ? '重复附加将刷新（replace）' : '附加'}
              >
                <Plus size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 通用状态库 */}
      <div>
        <h4 className="text-xs font-semibold dark:text-text-dark light:text-text-light mb-2">
          通用状态（{effectDefinitions.length}）
        </h4>
        <div className="space-y-1.5 max-h-64 overflow-y-auto">
          {effectDefinitions.map(def => (
            <div
              key={def.id}
              className="flex items-center justify-between text-xs rounded border border-gray-200 dark:border-gray-700 px-2 py-1.5"
            >
              <div className="min-w-0">
                <div className="font-medium dark:text-text-dark light:text-text-light truncate">
                  {def.name}
                  {activeDefIds.has(def.id) && (
                    <span className="ml-1.5 text-[10px] text-accent">已激活</span>
                  )}
                </div>
                <div className="dark:text-text-dark-muted light:text-text-light-muted truncate">
                  {def.shortDescription || def.description}
                </div>
              </div>
              <button
                onClick={() => handleAttach(def)}
                className="ml-2 shrink-0 p-1 rounded text-accent hover:bg-accent/10"
                title={activeDefIds.has(def.id) ? '重复附加将刷新（replace）' : '附加'}
              >
                <Plus size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
