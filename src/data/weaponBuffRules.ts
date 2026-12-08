// 武器增益只读派生引擎：从参战者身上的 weapon_buff 状态实例汇总攻击加值 / 附加伤害分量。
// 生命周期（专注联动 / 回合过期 / 手动解除）完全交给状态系统，本模块只读、无副作用。
//
// 载体：流程 apply_effect(effectType='weapon_buff') 经编译器产出待落地记录，
//      由 CombatSession.onFlowResolved 调 globalStatusManager.applyEffect，
//      config 写入实例 metadata.effects[].config（WeaponBuffEffectConfig）。
// 消费方：
//   - 攻击检定弹窗 getAttackBonus 追加 getWeaponAttackBonus（命中加值）
//   - 伤害弹窗复用 rider 管线：buildWeaponBuffRiderOptions 合成 autoApply 选项
import statusLibrary from '@/data/statusLibrary';
import { globalStatusManager } from '@/data/statusManager';
import type { Effect, StatusRoundCtx } from '@/types/status';
import type { WeaponBuffEffectConfig } from '@/types/combat';
import type { AttackRiderOption } from '@/data/attackRiders';

export type WeaponBuffAttackType = 'melee' | 'ranged';

/** 汇总参战者身上全部 weapon_buff 状态实例的效果参数（定义级 + 实例级，实例级优先累加） */
function collectConfigs(targetId: string, roundCtx?: StatusRoundCtx): WeaponBuffEffectConfig[] {
  const out: WeaponBuffEffectConfig[] = [];
  for (const inst of globalStatusManager.getActiveStatuses(targetId, 'combat', roundCtx)) {
    const instEffects = Array.isArray(inst.metadata?.effects)
      ? (inst.metadata!.effects as Effect[])
      : [];
    const def = statusLibrary.get(inst.definitionId);
    const all = [...instEffects, ...(def?.effects ?? [])];
    for (const e of all) {
      if (e.type !== 'weapon_buff') continue;
      out.push((e.config ?? {}) as WeaponBuffEffectConfig);
    }
  }
  return out;
}

/** 攻击方式匹配（缺省 both） */
function attackTypeMatches(cfg: WeaponBuffEffectConfig, attackType: WeaponBuffAttackType): boolean {
  const appliesTo = cfg.appliesTo ?? 'both';
  return appliesTo === 'both' || appliesTo === attackType;
}

/** 命中检定加值：攻击方式匹配即计入（目标标记类的命中加值对全部攻击生效） */
export function getWeaponAttackBonus(attackerId: string, attackType: WeaponBuffAttackType, roundCtx?: StatusRoundCtx): number {
  let bonus = 0;
  for (const cfg of collectConfigs(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    const value = Number(cfg.attackBonus ?? 0);
    if (Number.isFinite(value)) bonus += value;
  }
  return bonus;
}

/** 伤害类型覆盖（多个覆盖取最后一个非空值） */
export function getWeaponDamageTypeOverride(
  attackerId: string,
  attackType: WeaponBuffAttackType,
  roundCtx?: StatusRoundCtx,
): string | undefined {
  let override: string | undefined;
  for (const cfg of collectConfigs(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    if (cfg.damageTypeOverride) override = cfg.damageTypeOverride;
  }
  return override;
}

/** 武器基础伤害骰替换（多个覆盖取最后一个非空值；如橡棍术 1d8 / 火焰刀 3d6） */
export function getWeaponDiceOverride(
  attackerId: string,
  attackType: WeaponBuffAttackType,
  roundCtx?: StatusRoundCtx,
): string | undefined {
  let override: string | undefined;
  for (const cfg of collectConfigs(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    if (cfg.weaponDiceOverride) override = cfg.weaponDiceOverride;
  }
  return override;
}

/**
 * 命中附加伤害分量（已按攻击方式与目标标记过滤）。
 * extraDice.damageType 为空表示沿用武器伤害类型，消费方按武器类型结算。
 */
export function getWeaponDamageBuffs(
  attackerId: string,
  targetId: string | undefined,
  attackType: WeaponBuffAttackType,
  roundCtx?: StatusRoundCtx,
): { extraParts: { dice: string; damageType: string }[]; flatDamage: number } {
  const extraParts: { dice: string; damageType: string }[] = [];
  let flatDamage = 0;
  for (const cfg of collectConfigs(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    if (cfg.targetId && cfg.targetId !== targetId) continue;
    const flat = Number(cfg.flatDamage ?? 0);
    if (Number.isFinite(flat)) flatDamage += flat;
    if (cfg.extraDice?.dice) {
      extraParts.push({ dice: cfg.extraDice.dice, damageType: cfg.extraDice.damageType ?? '' });
    }
  }
  return { extraParts, flatDamage };
}

/**
 * 合成被动伤害 rider 选项（供 CombatDamageModal 复用既有 rider 法骰/分型/抗性管线）。
 * autoApply=true：默认勾选、无需资源、无需手动声明；纯伤害已在弹窗内合并，
 * 落地时 applyAttackRiders 按 featureName 命不中特性契约自动跳过。
 */
export function buildWeaponBuffRiderOptions(
  attackerId: string,
  targetId: string | undefined,
  attackType: WeaponBuffAttackType,
  roundCtx?: StatusRoundCtx,
): AttackRiderOption[] {
  const options: AttackRiderOption[] = [];
  let index = 0;
  for (const cfg of collectConfigs(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    if (cfg.targetId && cfg.targetId !== targetId) continue;
    const hasDice = !!cfg.extraDice?.dice;
    const flat = Number(cfg.flatDamage ?? 0);
    const hasFlat = Number.isFinite(flat) && flat !== 0;
    if (!hasDice && !hasFlat) continue;
    const label = cfg.spellName ? `武器增益·${cfg.spellName}` : '武器增益';
    const detail = [
      hasDice ? `${cfg.extraDice!.dice}${cfg.extraDice!.damageType ? ` ${cfg.extraDice!.damageType}` : ''}` : '',
      hasFlat ? `${flat >= 0 ? '+' : ''}${flat}` : '',
    ].filter(Boolean).join(' ');
    options.push({
      featureName: `${label}${detail ? `（${detail}）` : ''}#${index++}`,
      hint: '被动武器增益，命中自动计入',
      kind: 'free',
      autoApply: true,
      damage: hasDice ? { dice: cfg.extraDice!.dice, damageType: cfg.extraDice!.damageType ?? '' } : undefined,
      flatDamage: hasFlat ? flat : undefined,
    });
  }
  return options;
}
