// 战斗大师共享规则：卓越骰骰面、战技豁免 DC、命中战技失败效果。
// 单一事实源——注册表与探针都从这里读取，避免 16 条战技各自复制等级/属性口径。
import type { AbilityKey, Character } from '@/types/character';
import { getEffectiveLevel } from '@/lib/experience';

/** 卓越骰骰面：L10 起 d10，L18 起 d12，其余 d8（精通卓越战技） */
export type SuperiorityDieSides = 8 | 10 | 12;

export function superiorityDieSides(character: Pick<Character, 'experience'>): SuperiorityDieSides {
  const level = getEffectiveLevel(character);
  if (level >= 18) return 12;
  if (level >= 10) return 10;
  return 8;
}

export function superiorityDie(character: Pick<Character, 'experience'>): {
  sides: SuperiorityDieSides;
  dice: string;
  label: string;
} {
  const sides = superiorityDieSides(character);
  return { sides, dice: `1d${sides}`, label: `d${sides}` };
}

/** 战技骰并入武器伤害：damageType 空串 = 同武器类型 */
export function superiorityDamage(character: Pick<Character, 'experience'>): { dice: string; damageType: string } {
  return { dice: superiorityDie(character).dice, damageType: '' };
}

/** 战技豁免 DC：8 + 熟练 + 力敏较高者（规则允许力/敏自选，工具取高） */
export function battleMasterDc(attacker: Character): number {
  const level = getEffectiveLevel(attacker);
  const prof = attacker.proficiencyBonus ?? 2 + Math.floor((level - 1) / 4);
  const str = attacker.abilities?.strength?.modifier ?? 0;
  const dex = attacker.abilities?.dexterity?.modifier ?? 0;
  return 8 + prof + Math.max(str, dex);
}

/** 格挡减伤加值：卓越骰 + 敏捷调整值（P2 反应） */
export function parryAbilityBonus(attacker: Character): number {
  return attacker.abilities?.dexterity?.modifier ?? 0;
}

/** 精准攻击加值：卓越骰结果直接加在攻击检定上 */
export function precisionAttackBonus(attacker: Pick<Character, 'experience'>, dieRoll: number): number {
  void superiorityDie(attacker);
  return dieRoll;
}

export interface ManeuverRule {
  saveAbility?: AbilityKey;
  failStatus?: 'prone' | 'frightened' | 'goaded' | 'disarmed';
  pushFeet?: number;
}

/** 命中后战技的规则口径（PHB2014）；纯位移战技只用 pushFeet，不挂占位状态 */
export const MANEUVER_RULES = {
  摔绊攻击: { saveAbility: 'strength', failStatus: 'prone' },
  恐吓攻击: { saveAbility: 'wisdom', failStatus: 'frightened' },
  挑衅攻击: { saveAbility: 'wisdom', failStatus: 'goaded' },
  推撞攻击: { saveAbility: 'strength', pushFeet: 15 },
  缴械攻击: { saveAbility: 'strength', failStatus: 'disarmed' },
} as const satisfies Record<string, ManeuverRule>;
