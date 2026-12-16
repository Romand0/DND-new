// 伤害弹窗 —— 攻击命中后展示，解析伤害骰、输入各骰结果、计算伤害、影响 HP
import { useState, useMemo, useEffect, Fragment } from 'react';
import { X, Swords, Dices, Calculator, Zap } from 'lucide-react';
import { rollDice } from '@/data/diceService';
import type { Combatant, NpcAttack, AdvantageReason } from '@/types/combat';
import type { Attack, SpellSlotLevel } from '@/types/character';
import type { DamageResolution } from '@/types/damage';
import { createUntypedResolution, formatDamageBreakdown, inferWeaponDamageSource, normalizeDamageType, resolveDamage } from '@/data/damageRules';
import { getCombatantAffinities } from '@/data/combatAffinities';
import type { AttackRiderOption, AttackRiderSelection } from '@/data/attackRiders';

interface Props {
  attacker: Combatant;
  target: Combatant;
  attack: Attack | NpcAttack;
  /** 是否处于检定劣势（投掷武器处于最大射程段）—— 暂作展示提示 */
  disadvantage?: boolean;
  /** 检定模式（优先于 disadvantage prop） */
  rollMode?: 'none' | 'advantage' | 'disadvantage';
  /** 优劣势来源列表（展示用） */
  reasons?: AdvantageReason[];
  /** 应用伤害：由 main 调用 combatStore.update 写入新 HP；致命伤害（HP 归零）时附带状态决定，
   * 同时返回完整信息用于 main 写入先攻表格 */
  /** 命中触发类 rider（至圣斩/震慑拳）：勾选后追加骰 / 豁免判定，资源由 main 落地扣减 */
  riders?: AttackRiderOption[];
  /** 横扫攻击：距原目标 5 尺内的可选副目标（由 main 按沙盘位置计算） */
  sweepCandidates?: { id: string; name: string }[];
  onApplyDamage: (payload: {
    damage: number;
    /** 抗性前原始伤害（重击加骰后） */
    baseDamage: number;
    newHp: number;
    status?: 'unconscious' | 'dead';
    diceValues: number[];   // 实际输入/摇出的各骰子值
    damageBonus: number;    // 伤害加值
    isCritical: boolean;    // 是否重击（由主方传入）
    /** 抗性结算明细（未声明伤害类型时为 untyped 结果） */
    resolution: DamageResolution;
    /** 勾选的命中触发 rider（至圣斩环级 / 震慑拳豁免结果），main 据此扣资源与挂状态 */
    riders?: AttackRiderSelection[];
  }) => boolean | void;
  onClose: () => void;
  /** 由攻击检定阶段带入，决定是否为重击 */
  isCritical?: boolean;
  /** 多用武器：是否双手握持（由攻击检定阶段带入，可在伤害阶段切换） */
  isTwoHandedWield?: boolean;
  /** 遮罩层级（反应弹窗叠加时降到 z-40，保证反应窗口在上层） */
  zIndexClass?: string;
  /** 武器增益：武器基础伤害骰替换（如橡棍术 1d8 / 火焰刀 3d6）；缺省沿用武器骰 */
  weaponDiceOverride?: string;
  /** 武器增益：武器伤害类型覆盖（如火焰刀/闪电箭矢）；缺省沿用武器类型 */
  weaponDamageTypeOverride?: string;
}

/** 解析伤害骰字符串，如 "1d6+2"、"2d8 + 3"、"d4"、"1d6" */
function parseDamage(damage: string): { count: number; sides: number; bonus: number } {
  const result = { count: 1, sides: 0, bonus: 0 };
  if (!damage) return result;

  // 先按加号分割：加号前为伤害骰，加号后为加值
  const plusIdx = damage.indexOf('+');
  let dicePart = damage;
  let bonusPart = '';
  if (plusIdx !== -1) {
    dicePart = damage.substring(0, plusIdx).trim();
    bonusPart = damage.substring(plusIdx + 1).trim();
  } else {
    dicePart = damage.trim();
  }

  // 解析加值
  if (bonusPart) {
    const b = parseInt(bonusPart, 10);
    if (!isNaN(b)) result.bonus = b;
  }

  // 解析骰子：找到 d（大小写均可），前为数目，后为面数
  const dIdx = dicePart.toLowerCase().indexOf('d');
  if (dIdx === -1) {
    // 无 d，可能是纯数字（固定伤害），退化为 count=1, sides=0
    const flat = parseInt(dicePart, 10);
    if (!isNaN(flat)) {
      result.bonus += flat;
      result.count = 0; // 无骰子需要掷
    }
    return result;
  }

  const countStr = dicePart.substring(0, dIdx).trim();
  const sidesStr = dicePart.substring(dIdx + 1).trim();

  if (countStr) {
    const c = parseInt(countStr, 10);
    if (!isNaN(c) && c > 0) result.count = c;
  }
  if (sidesStr) {
    const s = parseInt(sidesStr, 10);
    if (!isNaN(s) && s > 0) result.sides = s;
  }
  return result;
}

export default function CombatDamageModal({
  attacker,
  target,
  attack,
  disadvantage,
  rollMode,
  reasons,
  riders,
  sweepCandidates,
  onApplyDamage,
  onClose,
  isCritical = false,
  isTwoHandedWield = false,
  zIndexClass = 'z-50',
  weaponDiceOverride,
  weaponDamageTypeOverride,
}: Props) {
  // 优先使用 rollMode，回退到 disadvantage prop（向后兼容）
  const effectiveMode: 'none' | 'advantage' | 'disadvantage' =
    rollMode ?? (disadvantage ? 'disadvantage' : 'none');
  // 多用武器：是否有 twoHandedDamage
  const hasTwoHandedDamage = !!attack.twoHandedDamage;

  // 根据手持状态选择伤害骰字符串（左右手为同一武器时用双手伤害骰）
  const damageStr = useMemo(() => {
    if (hasTwoHandedDamage && isTwoHandedWield) return attack.twoHandedDamage!;
    return attack.damage || '';
  }, [attack.damage, attack.twoHandedDamage, hasTwoHandedDamage, isTwoHandedWield]);

  const baseParsed = useMemo(() => parseDamage(damageStr), [damageStr]);

  // 武器增益的「武器骰变更」：替换基础武器骰，保留武器固定加值（能力调整值等）。
  // 仅骰数/骰面来自覆盖串，bonus 仍取自武器本身，避免丢失 +X 加值。
  const parsed = useMemo(() => {
    if (!weaponDiceOverride) return baseParsed;
    const o = parseDamage(weaponDiceOverride);
    if (o.count === 0 || o.sides === 0) return baseParsed;
    return { count: o.count, sides: o.sides, bonus: baseParsed.bonus };
  }, [baseParsed, weaponDiceOverride]);

  // n 个骰子输入框，默认空字符串
  const [diceValues, setDiceValues] = useState<string[]>(() =>
    Array.from({ length: parsed.count }).map(() => '')
  );
  // 骰数变化（双手切换 / 武器骰覆盖）时重置输入框，避免残留旧骰值
  useEffect(() => {
    setDiceValues((prev) =>
      prev.length === parsed.count ? prev : Array.from({ length: parsed.count }).map(() => '')
    );
  }, [parsed.count]);
  const [calculated, setCalculated] = useState<number | null>(null);
  // NPC 致命伤害时的状态决定：昏迷 / 死亡
  // 有再生的怪物默认选「昏迷」：0 HP 未毁，待其回合开始按再生是否生效决定复活或死亡
  const [downedStatus, setDownedStatus] = useState<'unconscious' | 'dead' | null>(target.regenAmount ? 'unconscious' : null);
  // 命中触发 rider（至圣斩/震慑拳）：勾选状态、选环、rider 骰输入与豁免结果
  const [riderChecks, setRiderChecks] = useState<Record<string, boolean>>({});
  const [riderSlotLevel, setRiderSlotLevel] = useState<Record<string, SpellSlotLevel | undefined>>({});
  const [riderDice, setRiderDice] = useState<Record<string, string[]>>({});
  const [riderSaveRoll, setRiderSaveRoll] = useState<Record<string, string>>({});
  // 多选一 rider（散打技巧）：featureName → 选定的 choice key（豁免输入复用 riderSaveRoll）
  const [riderChoiceKey, setRiderChoiceKey] = useState<Record<string, string>>({});
  // 需选盟友的 rider（灵动攻击）：featureName → 盟友 combatantId
  const [riderAllyTarget, setRiderAllyTarget] = useState<Record<string, string>>({});
  // 横扫攻击：featureName → 副目标 combatantId / 是否命中 / 卓越骰骰值
  const [riderSweepTarget, setRiderSweepTarget] = useState<Record<string, string>>({});
  const [riderSweepHit, setRiderSweepHit] = useState<Record<string, boolean>>({});
  const [riderSweepDie, setRiderSweepDie] = useState<Record<string, string>>({});

  /** rider 的骰子数：基础 + 环级升级 + 目标种类加骰（不死/邪眷） */
  const riderDiceCount = (option: AttackRiderOption, slotLevel?: SpellSlotLevel): number => {
    let count = parseDamage(option.damage?.dice ?? '').count;
    if (option.perSlotDice && slotLevel) {
      const extra = Math.max(0, (parseInt(slotLevel.replace('level', ''), 10) || 1) - 1);
      count += extra * parseDamage(option.perSlotDice.dice).count;
    }
    if (option.bonusDice && target.creatureType && option.bonusDice.vs.includes(target.creatureType)) {
      count += parseDamage(option.bonusDice.dice).count;
    }
    return count;
  };
  const riderDiceSides = (option: AttackRiderOption): number =>
    parseDamage(option.damage?.dice ?? option.perSlotDice?.dice ?? '').sides;

  const updateRiderDice = (name: string, len: number, idx: number, val: string) => {
    setRiderDice((prev) => {
      const arr = [...(prev[name] ?? Array.from({ length: len }).map(() => ''))];
      arr[idx] = val;
      return { ...prev, [name]: arr };
    });
    setCalculated(null);
    setDownedStatus(null);
  };

  const rollRiderDice = (name: string, count: number, sides: number) => {
    if (count === 0 || sides === 0) return;
    const result = rollDice({ sides: sides as 4 | 6 | 8 | 10 | 12 | 20, count, mode: 'independent' });
    setRiderDice((prev) => ({ ...prev, [name]: result.values.map(String) }));
    setCalculated(null);
    setDownedStatus(null);
  };

  const checkedRiders = (riders ?? []).filter(o => o.autoApply || riderChecks[o.featureName]);

  // 计算总伤害：重击只翻倍伤害骰，不翻倍固定加值；rider 骰随重击一起翻倍（5e 至圣斩重击语义）
  const computeTotal = (): number => {
    let diceSum = 0;
    for (const v of diceValues) {
      const n = parseInt(v, 10);
      if (!isNaN(n)) diceSum += n;
    }
    let total = parsed.bonus + (isCritical ? diceSum * 2 : diceSum);
    for (const option of checkedRiders) {
      const len = riderDiceCount(option, riderSlotLevel[option.featureName]);
      const arr = riderDice[option.featureName] ?? [];
      let riderSum = 0;
      for (const v of arr.slice(0, len)) {
        const n = parseInt(v, 10);
        if (!isNaN(n)) riderSum += n;
      }
      total += isCritical ? riderSum * 2 : riderSum;
      const flat = Number(option.flatDamage ?? 0);
      if (Number.isFinite(flat)) total += flat;
    }
    return total;
  };

  const handleCalc = () => {
    setCalculated(computeTotal());
    setDownedStatus(null);
  };

  // 摇骰：一键摇全部骰子
  const handleRollAll = () => {
    if (parsed.count === 0 || parsed.sides === 0) return;
    const result = rollDice({
      sides: parsed.sides as 4 | 6 | 8 | 10 | 12 | 20,
      count: parsed.count,
      mode: 'independent',
    });
    setDiceValues(result.values.map(String));
    setCalculated(null);
    setDownedStatus(null);
  };

  const updateDie = (idx: number, val: string) => {
    setDiceValues((prev) => {
      const next = [...prev];
      next[idx] = val;
      return next;
    });
    setCalculated(null);
    setDownedStatus(null);
  };

  const damageType = useMemo(
    () => normalizeDamageType(weaponDamageTypeOverride ?? attack.damageType),
    [attack.damageType, weaponDamageTypeOverride],
  );
  const resolution = useMemo<DamageResolution | null>(() => {
    if (calculated === null) return null;
    // 武器分量（含固定加值与重击翻倍）
    let weaponDiceSum = 0;
    for (const v of diceValues) {
      const n = parseInt(v, 10);
      if (!isNaN(n)) weaponDiceSum += n;
    }
    let weaponAmount = parsed.bonus + (isCritical ? weaponDiceSum * 2 : weaponDiceSum);
    // rider 分量：光耀等独立类型分组件走抗性/易伤（rider 骰随重击一起翻倍，固定加值不翻倍）。
    // 未声明独立类型的附加骰（猎人印记「与武器同类型」等）并入武器分量，沿用武器类型语义。
    const riderParts: { type: NonNullable<ReturnType<typeof normalizeDamageType>>; amount: number }[] = [];
    for (const option of checkedRiders) {
      const len = riderDiceCount(option, riderSlotLevel[option.featureName]);
      const arr = riderDice[option.featureName] ?? [];
      let riderSum = 0;
      for (const v of arr.slice(0, len)) {
        const n = parseInt(v, 10);
        if (!isNaN(n)) riderSum += n;
      }
      const critAmount = isCritical ? riderSum * 2 : riderSum;
      const flat = Number(option.flatDamage ?? 0);
      const flatAmount = Number.isFinite(flat) ? flat : 0;
      const riderType = normalizeDamageType(option.damage?.damageType ?? option.bonusDice?.damageType ?? '');
      if (!riderType) {
        weaponAmount += critAmount + flatAmount;
        continue;
      }
      const amount = critAmount + flatAmount;
      if (amount !== 0) riderParts.push({ type: riderType, amount });
    }
    // 武器未声明类型：绕过抗性（历史语义），rider 分量独立结算后手工合并
    if (!damageType) {
      const weaponRes = createUntypedResolution(weaponAmount);
      if (riderParts.length === 0) return weaponRes;
      const riderRes = resolveDamage(riderParts, getCombatantAffinities(target), inferWeaponDamageSource(attack));
      return {
        base: weaponRes.base + riderRes.base,
        final: weaponRes.final + riderRes.final,
        components: [...weaponRes.components, ...riderRes.components],
        notes: [...weaponRes.notes, ...riderRes.notes],
        anyResisted: riderRes.anyResisted,
        anyImmune: riderRes.anyImmune,
        anyVulnerable: riderRes.anyVulnerable,
      };
    }
    return resolveDamage(
      [{ type: damageType, amount: weaponAmount }, ...riderParts],
      getCombatantAffinities(target),
      inferWeaponDamageSource(attack),
    );
  }, [calculated, damageType, target, attack, checkedRiders, riderDice, riderSlotLevel, isCritical, parsed.bonus, diceValues]);

  // HP 计算
  const maxHp = target.maxHp ?? 0;
  const currentHp = target.currentHp ?? 0;
  const baseDamage = calculated ?? 0;
  const damage = resolution?.final ?? baseDamage;
  // 临时 HP 先于当前 HP 吸收伤害（与 handleApplyDamage 落地算法一致）
  const tempHp = Math.max(0, target.tempHp ?? 0);
  const tempAbsorbed = Math.min(tempHp, damage);
  const hpDamage = damage - tempAbsorbed;
  const newHp = Math.max(0, currentHp - hpDamage);
  const actuallyLost = currentHp - newHp; // 实际扣血（不会超过当前血量）
  // 致命伤害：穿透临时 HP 后的伤害 ≥ 当前剩余 HP（即新 HP 归零）
  const isLethal = calculated !== null && hpDamage >= currentHp && currentHp > 0;
  // 仅 NPC 需要决定昏迷/死亡（角色机制暂不考虑）
  const needDownedDecision = isLethal && !target.isPc;

  // HP 条颜色：依据剩余血量百分比
  const newHpPercent = maxHp > 0 ? (newHp / maxHp) * 100 : 0;
  const getHpColor = (): string => {
    if (newHp <= 0) return 'bg-red-500';
    if (newHpPercent > 50) return 'bg-green-500';
    if (newHpPercent > 25) return 'bg-yellow-500';
    return 'bg-red-500';
  };
  // 扣除量颜色：扣至 0 时显示红色，否则与剩余血条同色（半透明）
  const getDeductColor = (): string => {
    if (newHp <= 0) return 'bg-red-500';
    return getHpColor();
  };

  const handleConfirm = () => {
    // NPC 致命伤害必须先做状态决定；PC 致命伤害不附带状态（角色机制暂不考虑）
    if (needDownedDecision && !downedStatus) return;
    // 带 save 的 rider（震慑拳）勾选后必须填写豁免结果
    for (const option of checkedRiders) {
      if (option.save && !(riderSaveRoll[option.featureName] ?? '').trim()) return;
      // 需选盟友的 rider（灵动攻击）：必须选定一名盟友
      if (option.requiresAllyTarget && !riderAllyTarget[option.featureName]) return;
      // 多选一 rider：必须选定一项；选定项带豁免时必填结果
      if (option.choice) {
        const picked = option.choice.find(o => o.key === riderChoiceKey[option.featureName]);
        if (!picked) return;
        if (picked.abilityLabel && picked.dc != null && !(riderSaveRoll[option.featureName] ?? '').trim()) return;
      }
    }
    const diceNums = diceValues.map(v => parseInt(v, 10)).filter(n => !isNaN(n));
    const riderSelections: AttackRiderSelection[] = checkedRiders.map(option => {
      const picked = option.choice?.find(o => o.key === riderChoiceKey[option.featureName]);
      const choiceHasSave = picked?.abilityLabel != null && picked?.dc != null;
      return {
        featureName: option.featureName,
        ...(option.kind === 'spellSlot' ? { slotLevel: riderSlotLevel[option.featureName] ?? option.slotLevels?.[0]?.level } : {}),
        ...(option.save
          ? {
              saveResult: (parseInt(riderSaveRoll[option.featureName], 10) || 0) < option.save.dc
                ? ('fail' as const)
                : ('success' as const),
            }
          : {}),
        ...(picked
          ? {
              choiceKey: picked.key,
              ...(choiceHasSave
                ? {
                    choiceSaveResult: (parseInt(riderSaveRoll[option.featureName], 10) || 0) < picked.dc
                      ? ('fail' as const)
                      : ('success' as const),
                  }
                : {}),
            }
          : {}),
        ...(option.requiresAllyTarget && riderAllyTarget[option.featureName]
          ? { allyTargetId: riderAllyTarget[option.featureName] }
          : {}),
        ...(option.sweep && riderSweepTarget[option.featureName]
          ? {
              secondaryTargetId: riderSweepTarget[option.featureName],
              ...(riderSweepHit[option.featureName]
                ? {
                    secondaryDamage: parseInt(riderSweepDie[option.featureName] ?? '', 10) || 0,
                    secondaryDamageType: option.sweep.damageType,
                  }
                : {}),
            }
          : {}),
        ...(option.weaponBuffInstanceId ? { weaponBuffInstanceId: option.weaponBuffInstanceId } : {}),
      };
    });
    // 返回 true = main 挂起了本次结算（damage_taken 反应窗口），弹窗保持打开等待队列清空后二次确认
    const suspended = onApplyDamage({
      damage,
      baseDamage,
      newHp,
      status: needDownedDecision ? downedStatus! : undefined,
      diceValues: diceNums,
      damageBonus: parsed.bonus,
      isCritical,
      resolution: resolution ?? createUntypedResolution(baseDamage),
      ...(riderSelections.length > 0 ? { riders: riderSelections } : {}),
    });
    if (suspended !== true) onClose();
  };

  return (
    <div className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-black/50`} onClick={onClose}>
      <div
        className="dark:bg-card-dark light:bg-card-light rounded-xl shadow-2xl w-[90vw] max-w-md max-h-[85vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题栏 */}
        <div className="flex items-center justify-between px-4 py-3 border-b dark:border-border-dark light:border-border-light shrink-0">
          <div className="flex items-center gap-2">
            <Swords className="w-5 h-5 text-danger" />
            <span className="font-bold dark:text-text-dark light:text-text-light">伤害结算</span>
            {effectiveMode === 'advantage' && (
              <span className="text-xs px-1.5 py-0.5 rounded bg-green-500/10 text-green-400">检定优势</span>
            )}
            {effectiveMode === 'disadvantage' && (
              <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400">检定劣势</span>
            )}
            {isCritical && (
              <span className="text-xs px-1.5 py-0.5 rounded bg-yellow-500/15 text-yellow-500">重击</span>
            )}
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-white/10 light:hover:bg-bg-light-3">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 内容区 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 优劣势来源列表 */}
          {reasons && reasons.length > 0 && (
            <div className={`rounded-lg p-2 text-xs flex items-start gap-2 ${
              effectiveMode === 'advantage' ? 'bg-green-500/10 text-green-400' : 'bg-amber-500/10 text-amber-400'
            }`}>
              <span className="font-medium shrink-0">{effectiveMode === 'advantage' ? '优势来源' : '劣势来源'}</span>
              <span>{reasons.map(r => r.label).join('；')}</span>
            </div>
          )}
          {/* 攻击者/目标信息 */}
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <span className="dark:text-text-dark-muted light:text-text-light-muted">攻击者</span>
              <span className="font-medium dark:text-text-dark light:text-text-light">{attacker.name}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="dark:text-text-dark-muted light:text-text-light-muted">目标</span>
              <span className="font-medium dark:text-text-dark light:text-text-light">{target.name}</span>
            </div>
          </div>

          {/* 伤害骰信息 */}
          <div className="rounded-lg border border-danger/30 bg-danger/5 p-3">
            <div className="font-medium text-sm dark:text-text-dark light:text-text-light">{attack.name}</div>
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted mt-1 flex flex-wrap gap-x-3">
              <span>伤害骰 {damageStr}</span>
              {damageType && <span>{damageType}</span>}
              {hasTwoHandedDamage && (
                <span className="text-blue-500">
                  {isTwoHandedWield ? '双手握持' : '单手握持'}
                </span>
              )}
            </div>
          </div>

          {/* 解析结果提示 */}
          {parsed.count > 0 && (
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted text-center">
              解析为：{parsed.count}d{parsed.sides}{parsed.bonus !== 0 && ` + ${parsed.bonus}`}
            </div>
          )}

          {/* 骰子输入：每行 3 个，加号连接 */}
          {parsed.count > 0 ? (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium dark:text-text-dark light:text-text-light">
                  输入各 d{parsed.sides} 结果
                </label>
                <button
                  onDoubleClick={handleRollAll}
                  className="px-2.5 py-1 rounded-lg bg-primary text-white flex items-center gap-1 hover:bg-primary/90 active:scale-90 active:bg-primary/80 transition-all text-xs shrink-0 select-none"
                  title="双击摇骰"
                >
                  <Dices className="w-3.5 h-3.5" />
                  <span>摇骰</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {diceValues.map((v, i) => (
                  <Fragment key={i}>
                    <input
                      type="number"
                      min={1}
                      max={parsed.sides}
                      value={v}
                      onChange={(e) => updateDie(i, e.target.value)}
                      placeholder={`d${parsed.sides}`}
                      className="w-16 px-2 py-1.5 text-center rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                    />
                    {/* 加号连接：最后一个骰子后若还有加值则继续显示加号 */}
                    {i < diceValues.length - 1 && (
                      <span className="dark:text-text-dark-muted light:text-text-light-muted">+</span>
                    )}
                  </Fragment>
                ))}
                {/* 末尾的伤害加值 */}
                {parsed.bonus !== 0 && (
                  <>
                    {parsed.count > 0 && (
                      <span className="dark:text-text-dark-muted light:text-text-light-muted">+</span>
                    )}
                    <span className="px-2 py-1.5 text-sm font-medium text-primary rounded-lg bg-primary/10">
                      {parsed.bonus}
                    </span>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted text-center py-2">
              该攻击方式无伤害骰，仅有固定加值 {parsed.bonus}
            </div>
          )}

          {/* 命中触发 rider（至圣斩/震慑拳）：勾选追加骰 / 豁免判定，资源由确认时扣减 */}
          {riders && riders.length > 0 && (
            <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/5 p-3 space-y-2">
              <div className="text-sm font-medium text-yellow-500 flex items-center gap-1.5">
                <Zap className="w-4 h-4" />
                命中触发
              </div>
              {riders.map(option => {
                const checked = option.autoApply === true || riderChecks[option.featureName] === true;
                const slotLevel = riderSlotLevel[option.featureName];
                const diceLen = checked ? riderDiceCount(option, slotLevel) : 0;
                const diceSides = riderDiceSides(option);
                return (
                  <div key={option.featureName} className="space-y-2">
                    <label className="flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={option.autoApply}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setRiderChecks(prev => ({ ...prev, [option.featureName]: next }));
                          if (next) {
                            // 默认选最低有余量的环级；初始化 rider 骰输入行
                            if (option.kind === 'spellSlot' && option.slotLevels?.length) {
                              setRiderSlotLevel(prev => ({ ...prev, [option.featureName]: prev[option.featureName] ?? option.slotLevels![0].level }));
                            }
                            const len = riderDiceCount(option, option.kind === 'spellSlot' ? (riderSlotLevel[option.featureName] ?? option.slotLevels?.[0]?.level) : undefined);
                            setRiderDice(prev => ({ ...prev, [option.featureName]: prev[option.featureName] ?? Array.from({ length: len }).map(() => '') }));
                          }
                          setCalculated(null);
                          setDownedStatus(null);
                        }}
                        className="accent-yellow-500"
                      />
                      <span className="font-medium">{option.featureName}</span>
                      {option.autoApply && (
                        <span className="text-[10px] px-1 py-0.5 rounded bg-orange-500/20 text-orange-400">增益·自动</span>
                      )}
                      <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                        {option.kind === 'pool'
                          ? `消耗 ${option.poolCost} 点${option.poolAvailable != null ? `（余 ${option.poolAvailable}）` : ''}`
                          : option.kind === 'spellSlot'
                            ? '消耗法术位（选环升级）'
                            : '无资源消耗'}
                      </span>
                    </label>
                    <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted leading-relaxed">{option.hint}</div>
                    {checked && option.requiresAllyTarget && option.allyTargets && option.allyTargets.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">选择获得反应移动的盟友</div>
                        <div className="flex flex-wrap gap-1">
                          {option.allyTargets.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => setRiderAllyTarget(prev => ({ ...prev, [option.featureName]: a.id }))}
                              className={`px-2 py-0.5 rounded text-xs border transition-all ${
                                riderAllyTarget[option.featureName] === a.id
                                  ? 'bg-yellow-500 text-white border-yellow-500'
                                  : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light border-transparent hover:border-yellow-500/40'
                              }`}
                            >
                              {a.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {checked && option.sweep && (
                      <div className="space-y-2 rounded-lg border dark:border-border-dark light:border-border-light p-2">
                        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                          横扫副目标（距原目标 {option.sweep.rangeFeet} 尺内，按原攻击总值判定命中）
                        </div>
                        {(sweepCandidates ?? []).length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {(sweepCandidates ?? []).map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => { setRiderSweepTarget(prev => ({ ...prev, [option.featureName]: c.id })); setCalculated(null); }}
                                className={`px-2 py-0.5 rounded text-xs border transition-all ${
                                  riderSweepTarget[option.featureName] === c.id
                                    ? 'bg-sky-500 text-white border-sky-500'
                                    : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light border-transparent hover:border-sky-500/40'
                                }`}
                              >
                                {c.name}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-amber-500">附近没有可选副目标</div>
                        )}
                        {riderSweepTarget[option.featureName] && (
                          <div className="flex items-center gap-2 text-xs">
                            <label className="flex items-center gap-1 cursor-pointer dark:text-text-dark light:text-text-light">
                              <input
                                type="checkbox"
                                checked={riderSweepHit[option.featureName] === true}
                                onChange={(e) => setRiderSweepHit(prev => ({ ...prev, [option.featureName]: e.target.checked }))}
                                className="accent-sky-500"
                              />
                              命中副目标
                            </label>
                            {riderSweepHit[option.featureName] && (
                              <input
                                type="number"
                                min={1}
                                value={riderSweepDie[option.featureName] ?? ''}
                                onChange={(e) => setRiderSweepDie(prev => ({ ...prev, [option.featureName]: e.target.value }))}
                                placeholder={option.sweep.dice}
                                className="w-16 px-2 py-1 text-center rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-sky-500"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {checked && option.kind === 'spellSlot' && option.slotLevels && option.slotLevels.length > 0 && (
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="dark:text-text-dark-muted light:text-text-light-muted">消耗环级</span>
                        {option.slotLevels.map(s => (
                          <button
                            key={s.level}
                            onClick={() => {
                              setRiderSlotLevel(prev => ({ ...prev, [option.featureName]: s.level }));
                              const len = riderDiceCount(option, s.level);
                              setRiderDice(prev => ({ ...prev, [option.featureName]: Array.from({ length: len }).map(() => '') }));
                              setCalculated(null);
                            }}
                            className={`px-2 py-0.5 rounded text-xs transition-all ${
                              slotLevel === s.level
                                ? 'bg-yellow-500 text-white'
                                : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-yellow-500/10'
                            }`}
                          >
                            {s.level.replace('level', '环')}（余{s.remaining}）
                          </button>
                        ))}
                      </div>
                    )}
                    {checked && diceLen > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">
                          {option.featureName}骰（{diceLen}d{diceSides}）
                        </span>
                        {Array.from({ length: diceLen }).map((_, i) => (
                          <Fragment key={i}>
                            {i > 0 && <span className="dark:text-text-dark-muted light:text-text-light-muted">+</span>}
                            <input
                              type="number"
                              min={1}
                              max={diceSides}
                              value={riderDice[option.featureName]?.[i] ?? ''}
                              onChange={(e) => updateRiderDice(option.featureName, diceLen, i, e.target.value)}
                              placeholder={`d${diceSides}`}
                              className="w-14 px-2 py-1 text-center rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                            />
                          </Fragment>
                        ))}
                        <button
                          onDoubleClick={() => rollRiderDice(option.featureName, diceLen, diceSides)}
                          className="px-2 py-1 rounded-lg bg-yellow-500 text-white flex items-center gap-1 hover:bg-yellow-600 active:scale-90 transition-all text-xs shrink-0 select-none"
                          title="双击摇骰"
                        >
                          <Dices className="w-3 h-3" />
                          摇骰
                        </button>
                      </div>
                    )}
                    {checked && option.save && (
                      <div className="text-xs space-y-1">
                        <div className="dark:text-text-dark-muted light:text-text-light-muted">
                          目标{option.save.abilityLabel}豁免，DC {option.save.dc}（填写豁免总结果，含加值）
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={riderSaveRoll[option.featureName] ?? ''}
                            onChange={(e) => {
                              setRiderSaveRoll(prev => ({ ...prev, [option.featureName]: e.target.value }));
                              setCalculated(null);
                            }}
                            placeholder="豁免总值"
                            className="w-20 px-2 py-1 text-center rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                          />
                          {(riderSaveRoll[option.featureName] ?? '').trim() !== '' && (
                            <span className={parseInt(riderSaveRoll[option.featureName], 10) >= option.save.dc ? 'text-green-400' : 'text-red-400 font-medium'}>
                              {parseInt(riderSaveRoll[option.featureName], 10) >= option.save.dc ? '豁免成功' : `豁免失败 → ${option.save.failLabel}`}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                    {checked && option.choice && (
                      <div className="text-xs space-y-1.5">
                        <div className="dark:text-text-dark-muted light:text-text-light-muted">三选一（点击选定效应）</div>
                        {option.choice.map(o => {
                          const picked = riderChoiceKey[option.featureName] === o.key;
                          return (
                            <div key={o.key} className="space-y-1">
                              <button
                                onClick={() => {
                                  setRiderChoiceKey(prev => ({ ...prev, [option.featureName]: o.key }));
                                  setCalculated(null);
                                }}
                                className={`w-full text-left px-2 py-1 rounded transition-all ${
                                  picked
                                    ? 'bg-yellow-500/20 border border-yellow-500 text-yellow-500'
                                    : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light border border-transparent hover:border-yellow-500/40'
                                }`}
                              >
                                {o.label}
                                {o.abilityLabel && o.dc != null && ` — 目标${o.abilityLabel}豁免 DC ${o.dc}`}
                                {o.pushLabel && ` — ${o.pushLabel}`}
                                {o.directHint}
                              </button>
                              {picked && o.abilityLabel && o.dc != null && (
                                <div className="flex items-center gap-2 pl-2">
                                  <input
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={riderSaveRoll[option.featureName] ?? ''}
                                    onChange={(e) => {
                                      setRiderSaveRoll(prev => ({ ...prev, [option.featureName]: e.target.value }));
                                      setCalculated(null);
                                    }}
                                    placeholder="豁免总值"
                                    className="w-20 px-2 py-1 text-center rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                                  />
                                  {(riderSaveRoll[option.featureName] ?? '').trim() !== '' && (
                                    <span className={parseInt(riderSaveRoll[option.featureName], 10) >= o.dc ? 'text-green-400' : 'text-red-400 font-medium'}>
                                      {parseInt(riderSaveRoll[option.featureName], 10) >= o.dc ? '豁免成功' : `豁免失败 → ${o.failLabel}`}
                                    </span>
                                  )}
                                </div>
                              )}
                              {picked && o.directHint && (
                                <div className="pl-2 dark:text-text-dark-muted light:text-text-light-muted">{o.directHint}</div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 计算按钮 */}
          <button
            onClick={handleCalc}
            className="w-full py-2.5 rounded-lg bg-danger text-white font-medium hover:bg-danger/90 transition-colors flex items-center justify-center gap-1.5"
          >
            <Calculator className="w-4 h-4" />
            计算
          </button>

          {/* 伤害结果 */}
          {calculated !== null && (
            <div className="space-y-3 pt-2 border-t dark:border-border-dark light:border-border-light animate-in fade-in slide-in-from-bottom duration-200">
              {/* 伤害数值 */}
              <div className="text-center pt-2">
                <div className="text-lg font-bold text-danger">{damage}</div>
                <div className="text-sm dark:text-text-dark light:text-text-light mt-1">
                  <span className="font-medium">{attacker.name}</span>
                  <span className="dark:text-text-dark-muted light:text-text-light-muted"> 对 </span>
                  <span className="font-medium">{target.name}</span>
                  <span className="dark:text-text-dark-muted light:text-text-light-muted"> 造成了 </span>
                  <span className="font-bold text-danger">{damage}</span>
                  <span className="dark:text-text-dark-muted light:text-text-light-muted"> 点伤害</span>
                </div>
                {resolution && (resolution.anyResisted || resolution.anyImmune || resolution.anyVulnerable) && (
                  <div className="mt-1.5 text-xs text-amber-500">
                    {formatDamageBreakdown(resolution)}
                  </div>
                )}
                {resolution && resolution.notes.length > 0 && (
                  <div className="mt-1 text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                    {resolution.notes.join('；')}
                  </div>
                )}
              </div>

              {/* HP 影响 */}
              <div className="rounded-lg dark:bg-bg-dark light:bg-bg-light-2 p-3">
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="dark:text-text-dark-muted light:text-text-light-muted">
                    {target.name} HP
                  </span>
                  <span className="font-medium dark:text-text-dark light:text-text-light">
                    {currentHp} → {newHp}
                    {actuallyLost > 0 && (
                      <span className="text-danger ml-1">-{actuallyLost}</span>
                    )}
                  </span>
                </div>
                {/* HP 条：剩余（实色） + 扣除（半透明） */}
                {maxHp > 0 && (
                  <div className="h-3 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden flex">
                    {/* 剩余血条 */}
                    <div
                      className={`h-full ${getHpColor()} transition-all`}
                      style={{ width: `${(newHp / maxHp) * 100}%` }}
                    />
                    {/* 扣除量：半透明 */}
                    <div
                      className={`h-full ${getDeductColor()} opacity-40 transition-all`}
                      style={{ width: `${(actuallyLost / maxHp) * 100}%` }}
                    />
                  </div>
                )}
                <div className="flex justify-between text-xs mt-1">
                  <span className="dark:text-text-dark-muted light:text-text-light-muted">
                    最大 {maxHp}
                  </span>
                  {newHp <= 0 && (
                    <span className="text-red-500 font-medium">已倒下</span>
                  )}
                </div>
                {tempAbsorbed > 0 && (
                  <div className="text-[11px] text-sky-500 mt-1">
                    临时生命值吸收 {tempAbsorbed} 点（剩余 {tempHp - tempAbsorbed}）
                  </div>
                )}
              </div>

              {/* NPC 致命伤害：昏迷 / 死亡 决定 */}
              {needDownedDecision && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2 animate-in fade-in slide-in-from-bottom duration-200">
                  <div className="text-sm font-medium text-amber-400">该 NPC 已倒下，请决定其状态</div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setDownedStatus('unconscious')}
                      className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
                        downedStatus === 'unconscious'
                          ? 'bg-amber-500 text-white ring-2 ring-amber-400'
                          : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-amber-500/10'
                      }`}
                    >
                      昏迷
                    </button>
                    <button
                      onClick={() => setDownedStatus('dead')}
                      className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
                        downedStatus === 'dead'
                          ? 'bg-red-500 text-white ring-2 ring-red-400'
                          : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-red-500/10'
                      }`}
                    >
                      死亡
                    </button>
                  </div>
                  {target.regenAmount && (
                    <div className="text-xs text-green-400">
                      该生物具有再生：0 HP 建议选「昏迷」——其回合开始时按再生是否生效决定回复或死亡
                    </div>
                  )}
                  {downedStatus === 'unconscious' && (
                    <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      昏迷：先攻表格表头黯淡，棋子变灰，留在原地
                    </div>
                  )}
                  {downedStatus === 'dead' && (
                    <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      死亡：表头黯淡并在数字标记上打红叉，棋子变灰并打红叉，留在原地
                    </div>
                  )}
                </div>
              )}

              {/* 确认按钮：NPC 致命伤害未决定 / rider 豁免未填写时禁用 */}
              <button
                onClick={handleConfirm}
                disabled={(needDownedDecision && !downedStatus) || checkedRiders.some(o => o.save && !(riderSaveRoll[o.featureName] ?? '').trim())}
                className={`w-full py-2.5 rounded-lg font-medium transition-colors ${
                  (needDownedDecision && !downedStatus) || checkedRiders.some(o => o.save && !(riderSaveRoll[o.featureName] ?? '').trim())
                    ? 'bg-gray-400/60 text-white/70 cursor-not-allowed'
                    : 'bg-primary text-white hover:bg-primary/90'
                }`}
              >
                {needDownedDecision && !downedStatus
                  ? '请先决定状态'
                  : checkedRiders.some(o => o.save && !(riderSaveRoll[o.featureName] ?? '').trim())
                    ? '请先填写 rider 豁免结果'
                    : '确认伤害'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
