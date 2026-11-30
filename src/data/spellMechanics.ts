import type { Spell, SpellMechanics, SpellSaveAbility, SpellCheckKind } from '@/types/spell';
import { parseDice } from '@/utils/diceExpr';

/**
 * 直伤机械表种子：按法术名索引，覆盖已校验的标准直伤法术。
 * 仅供手动施法管线预填，不参与流程/结算的权威判定（DM 仍可改）。
 */
export const SPELL_MECHANICS_SEED: Record<string, SpellMechanics> = {
  火焰箭: {
    check: 'attack',
    damageType: 'fire',
    scaling: {
      kind: 'cantrip',
      tiers: [
        { casterLevel: 1, dice: '1d10' },
        { casterLevel: 5, dice: '2d10' },
        { casterLevel: 11, dice: '3d10' },
        { casterLevel: 17, dice: '4d10' },
      ],
    },
  },
  冷冻射线: {
    check: 'attack',
    damageType: 'cold',
    scaling: {
      kind: 'cantrip',
      tiers: [
        { casterLevel: 1, dice: '1d8' },
        { casterLevel: 5, dice: '2d8' },
        { casterLevel: 11, dice: '3d8' },
        { casterLevel: 17, dice: '4d8' },
      ],
    },
  },
  毒气喷涌: {
    check: 'save',
    saveAbility: 'constitution',
    damageType: 'poison',
    scaling: {
      kind: 'cantrip',
      tiers: [
        { casterLevel: 1, dice: '1d12' },
        { casterLevel: 5, dice: '2d12' },
        { casterLevel: 11, dice: '3d12' },
        { casterLevel: 17, dice: '4d12' },
      ],
    },
  },
  魔法飞弹: {
    check: 'none',
    damageType: 'force',
    scaling: { kind: 'slot', baseLevel: 1, baseDice: '3d4+3', perSlotDice: '1d4+1' },
  },
  燃烧之手: {
    check: 'save',
    saveAbility: 'dexterity',
    damageType: 'fire',
    halfOnSave: true,
    scaling: { kind: 'slot', baseLevel: 1, baseDice: '3d6', perSlotDice: '1d6' },
  },
  雷鸣波: {
    check: 'save',
    saveAbility: 'constitution',
    damageType: 'thunder',
    halfOnSave: true,
    scaling: { kind: 'slot', baseLevel: 1, baseDice: '2d8', perSlotDice: '1d8' },
  },
  火球术: {
    check: 'save',
    saveAbility: 'dexterity',
    damageType: 'fire',
    halfOnSave: true,
    scaling: { kind: 'slot', baseLevel: 3, baseDice: '8d6', perSlotDice: '1d6' },
  },
  闪电束: {
    check: 'save',
    saveAbility: 'dexterity',
    damageType: 'lightning',
    halfOnSave: true,
    scaling: { kind: 'slot', baseLevel: 3, baseDice: '8d6', perSlotDice: '1d6' },
  },
  灼热射线: {
    check: 'attack',
    damageType: 'fire',
    rays: 3,
    scaling: { kind: 'slot', baseLevel: 2, baseDice: '6d6', perSlotDice: '2d6' },
  },
  致病射线: {
    check: 'attack',
    damageType: 'poison',
    scaling: { kind: 'slot', baseLevel: 1, baseDice: '2d8', perSlotDice: '1d8' },
  },
};

export interface ResolvedSpellMechanics {
  check: SpellCheckKind;
  saveAbility?: SpellSaveAbility;
  damageType?: string;
  halfOnSave: boolean;
  rays: number;
  damageExpr: string;
}

export interface ResolveSpellMechanicsInput {
  casterLevel?: number;
  castSlotLevel?: number;
}

/** 合并基准骰式与每级增量：同骰面合并计数，固定加值逐级累加 */
function mergeScaledDice(baseDice: string, perSlotDice: string | undefined, extra: number): string {
  if (extra <= 0 || !perSlotDice) return baseDice;
  const base = parseDice(baseDice);
  const per = parseDice(perSlotDice);
  if (base.sides > 0 && per.sides > 0 && base.sides !== per.sides) return baseDice;
  const sides = base.sides > 0 ? base.sides : per.sides;
  const count = (base.sides > 0 ? base.count : 0) + (per.sides > 0 ? per.count * extra : 0);
  const bonus = base.bonus + per.bonus * extra;
  if (sides <= 0 || count <= 0) return `${bonus}`;
  return `${count}d${sides}${bonus > 0 ? `+${bonus}` : ''}`;
}

/** 取机械参数：法术自带优先，其次种子表（按名字） */
export function getSpellMechanics(spell: Pick<Spell, 'name' | 'mechanics'>): SpellMechanics | null {
  return spell.mechanics ?? SPELL_MECHANICS_SEED[spell.name] ?? null;
}

/**
 * 解析为可直接预填的伤害骰/检定/类型。
 * 戏法按施法者等级取档（未知等级回落最低档）；环位法术按实际消耗环位叠每环增量。
 */
export function resolveSpellMechanics(
  mechanics: SpellMechanics,
  input: ResolveSpellMechanicsInput = {},
): ResolvedSpellMechanics {
  const baseRays = mechanics.rays ?? 1;
  const scaling = mechanics.scaling;

  if (scaling.kind === 'cantrip') {
    const casterLevel = input.casterLevel ?? 0;
    const sorted = [...scaling.tiers].sort((a, b) => a.casterLevel - b.casterLevel);
    const hit = [...sorted].reverse().find(t => casterLevel >= t.casterLevel) ?? sorted[0];
    return {
      check: mechanics.check,
      saveAbility: mechanics.saveAbility,
      damageType: mechanics.damageType,
      halfOnSave: mechanics.halfOnSave === true,
      rays: baseRays,
      damageExpr: hit?.dice ?? '',
    };
  }

  const castSlotLevel = input.castSlotLevel ?? scaling.baseLevel;
  const extra = Math.max(0, Math.floor(castSlotLevel) - scaling.baseLevel);
  return {
    check: mechanics.check,
    saveAbility: mechanics.saveAbility,
    damageType: mechanics.damageType,
    halfOnSave: mechanics.halfOnSave === true,
    rays: baseRays > 1 ? baseRays + extra : baseRays,
    damageExpr: mergeScaledDice(scaling.baseDice, scaling.perSlotDice, extra),
  };
}
