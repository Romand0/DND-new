// 怪物模板 → 参战者 的纯映射工厂。
// 从 NpcCreator 的模板解析逻辑抽取，供召唤引擎等无 UI 场景复用，保证模板字段
// （攻击/吐息/魔法抗性/传奇抗性/抗性快照/感官）在手动创造与召唤创造两条路径一致。
import type {
  Combatant,
  CreatureSize,
  CreatureType,
  NpcAttack,
  NpcTemplate,
} from '@/types/combat';
import { parseSenses } from '@/data/visionRules';
import { buildCombatantAffinities } from '@/data/combatAffinities';

function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export interface BuildCombatantOpts {
  /** 新参战者唯一 id（调用方生成） */
  id: string;
  /** 先攻值（调用方已投骰 + 敏捷调整） */
  initiative: number;
  /** 名称后缀（批量召唤第 N 只时拼接，如「林地妖精2」） */
  nameSuffix?: string;
}

/** 从 npc 模板实例化一个完整参战者；字段解析口径与 NpcCreator 保持一致 */
export function buildCombatantFromTemplate(
  template: NpcTemplate,
  opts: BuildCombatantOpts,
): Combatant {
  const traits = template.traits ?? [];
  const hasMagicResistance = traits.some(t => /^魔法抗性/.test(t.name));
  const hasLegendaryResistance = traits.some(t => /^传奇抗性/.test(t.name));
  const hasMagicalWeapon = traits.some(t => /^魔法武器/.test(t.name));
  const crNum = parseFloat(template.cr ?? '');
  const legendaryTotal = hasLegendaryResistance
    ? Math.max(1, Number.isFinite(crNum) ? Math.ceil(crNum / 3) : 3)
    : 0;

  // 吐息武器结构化 → 追加为攻击条目（与 NpcCreator 同口径；豁免流程由攻击弹窗按 note 提示）
  const attacks: NpcAttack[] = [
    ...(template.breathWeapon ?? []).map(b => ({
      name: b.name,
      attackBonus: '0',
      damage: b.damageDice ?? b.damage ?? '',
      damageType: b.damageType ?? '',
      range: b.shape ?? '',
      properties: [] as string[],
      note: [b.recharge, b.shape, b.dc ? `DC${b.dc}${b.ability ?? ''}豁免` : '', b.halfOnSave ? '豁免成功则伤害减半' : '']
        .filter(Boolean).join('，'),
    })),
    ...(hasMagicalWeapon
      ? template.attacks.map(a => ({ ...a, magical: true }))
      : template.attacks.map(a => ({ ...a }))),
  ];

  const senses = parseSenses(template.senses);

  return {
    id: opts.id,
    name: opts.nameSuffix ? `${template.name}${opts.nameSuffix}` : template.name,
    initiative: opts.initiative,
    ac: template.ac,
    maxHp: template.maxHp,
    currentHp: template.maxHp,
    isDead: false,
    isPc: false,
    speed: template.speed,
    note: '',
    templateId: template.templateId,
    childId: `${template.templateId}-${crypto.randomUUID().slice(0, 8)}`,
    attacks,
    strength: template.strength,
    dexterity: template.dexterity,
    constitution: template.constitution,
    intelligence: template.intelligence,
    wisdom: template.wisdom,
    charisma: template.charisma,
    ...(template.creatureSize ? { creatureSize: template.creatureSize as CreatureSize } : {}),
    ...(template.creatureType ? { creatureType: template.creatureType as CreatureType } : {}),
    proficientSaves: template.savingThrows ?? [],
    proficiencyBonus: template.proficiencyBonus ?? 2,
    magicResistance: hasMagicResistance,
    legendaryResistanceTotal: legendaryTotal,
    legendaryResistanceLeft: legendaryTotal,
    multiattack: template.multiattack,
    breathWeapon: template.breathWeapon,
    spellcasting: template.spellcasting,
    regenAmount: template.regeneration?.amount,
    regenNegate: template.regeneration?.negate,
    damageAffinities: buildCombatantAffinities(template),
    conditionImmunities: [...(template.conditionImmunities ?? [])],
    ...(senses && Object.keys(senses).length > 0 ? { senses } : {}),
  };
}

/** 从内联 statblock（无图鉴模板时）合成一个最小 NpcTemplate，供工厂统一实例化 */
export function synthesizeTemplateFromStatBlock(
  statBlock: Record<string, unknown>,
  templateId = 'summon',
): NpcTemplate {
  const num = (v: unknown, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
  const now = Date.now();
  const hp = num(statBlock.maxHp ?? statBlock.hp, 1);
  return {
    id: templateId,
    templateId,
    name: str(statBlock.name) ?? '召唤物',
    cr: str(statBlock.cr),
    strength: num(statBlock.strength, 10),
    dexterity: num(statBlock.dexterity, 10),
    constitution: num(statBlock.constitution, 10),
    intelligence: num(statBlock.intelligence, 10),
    wisdom: num(statBlock.wisdom, 10),
    charisma: num(statBlock.charisma, 10),
    maxHp: hp,
    speed: num(statBlock.speed, 30),
    ac: num(statBlock.ac, 10),
    attacks: Array.isArray(statBlock.attacks) ? (statBlock.attacks as NpcAttack[]) : [],
    creatureSize: str(statBlock.creatureSize) as unknown as CreatureSize | undefined,
    creatureType: str(statBlock.creatureType) as unknown as CreatureType | undefined,
    savingThrows: Array.isArray(statBlock.savingThrows) ? (statBlock.savingThrows as NpcTemplate['savingThrows']) : undefined,
    proficiencyBonus: statBlock.proficiencyBonus !== undefined ? num(statBlock.proficiencyBonus, 2) : undefined,
    traits: Array.isArray(statBlock.traits) ? (statBlock.traits as NpcTemplate['traits']) : undefined,
    senses: str(statBlock.senses),
    multiattack: Array.isArray(statBlock.multiattack) ? (statBlock.multiattack as NpcTemplate['multiattack']) : undefined,
    breathWeapon: Array.isArray(statBlock.breathWeapon) ? (statBlock.breathWeapon as NpcTemplate['breathWeapon']) : undefined,
    damageResistances: Array.isArray(statBlock.damageResistances) ? (statBlock.damageResistances as string[]) : undefined,
    damageImmunities: Array.isArray(statBlock.damageImmunities) ? (statBlock.damageImmunities as string[]) : undefined,
    damageVulnerabilities: Array.isArray(statBlock.damageVulnerabilities) ? (statBlock.damageVulnerabilities as string[]) : undefined,
    conditionImmunities: Array.isArray(statBlock.conditionImmunities) ? (statBlock.conditionImmunities as string[]) : undefined,
    createdAt: now,
    updatedAt: now,
  };
}

export { abilityModifier };
