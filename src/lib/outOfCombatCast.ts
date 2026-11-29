import type { Character, Equipment } from '@/types/character';
import type { Spell } from '@/types/spell';
import type { SpellCastCost, SpellCastMethod, SpellCastQuoteInput, SpellCastQuoteResult, SpellCastSpellMeta } from '@/types/spellCast';
import { evaluateSpellMaterials, isScrollItem } from '@/data/spellMaterials';

function normalizeName(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

export function isSpellKnownToCharacter(character: Character | null | undefined, spell: Spell | null | undefined): boolean {
  if (!character || !spell) return false;
  const name = normalizeName(spell.name);
  return [...(character.spells?.cantrips ?? []), ...(character.spells?.custom ?? [])].some((entry) => normalizeName(entry) === name);
}

export function findScrollForSpell(
  character: Character | null | undefined,
  spell: Spell | null | undefined,
  scrollChildId?: string,
): Equipment | undefined {
  if (!character || !spell) return undefined;
  const matches = (character.equipment ?? []).filter((item) => {
    if (!isScrollItem(item)) return false;
    if (item.scrollSpellId === spell.id) return true;
    if (item.scrollSpellName && normalizeName(item.scrollSpellName) === normalizeName(spell.name)) return true;
    return !item.scrollSpellId && !!item.name && item.name.includes(spell.name);
  });
  if (!scrollChildId) return matches[0];
  return matches.find((item) => (item.childId || item.id) === scrollChildId);
}

export function describeSpellComponents(spell: Spell): string {
  const parts: string[] = [];
  if (spell.components?.verbal) parts.push('言语');
  if (spell.components?.somatic) parts.push('姿势');
  if (spell.components?.material) {
    const materials = Array.isArray(spell.materials) && spell.materials.length > 0
      ? spell.materials.map((m) => m.name).join('、')
      : (spell.materialInfo || '材料');
    parts.push(`材料：${materials}`);
  }
  return parts.join('、') || '无';
}

export function buildSpellCastMeta(spell: Spell): SpellCastSpellMeta {
  return {
    castingTime: spell.castingTime || '未知',
    range: spell.range || '未知',
    duration: spell.duration || '未知',
    concentration: spell.concentration === true,
    ritual: spell.ritual === true,
    componentsText: describeSpellComponents(spell),
  };
}

export function quoteOutOfCombatCast(input: SpellCastQuoteInput): SpellCastQuoteResult {
  const { character, spell } = input;
  const method = input.method as SpellCastMethod;
  if (method !== 'slot' && method !== 'ritual' && method !== 'scroll') {
    return { ok: false, code: 422, error: '施法方式无效' };
  }

  const known = isSpellKnownToCharacter(character, spell);
  const scroll = findScrollForSpell(character, spell, input.scrollChildId);

  if (method === 'scroll') {
    if (!scroll) return { ok: false, code: 422, error: '背包中没有与本法术匹配的卷轴' };
    const scrollLevel = typeof scroll.scrollSpellLevel === 'number' ? scroll.scrollSpellLevel : spell.level;
    const cost: SpellCastCost = {
      method,
      scrollChildId: scroll.childId || scroll.id || '',
      scrollName: scroll.name,
      scrollLevel,
      materials: [],
      consumption: [{ childId: scroll.childId || scroll.id || '', name: scroll.name, quantity: 1 }],
      satisfied: true,
      warnings: spell.concentration ? ['本法术需要专注，战斗外维持由 DM 裁定'] : [],
    };
    return { ok: true, cost };
  }

  if (!known) return { ok: false, code: 422, error: '法术不在角色已知列表，且没有选择卷轴施法' };
  if (method === 'ritual' && spell.ritual !== true) {
    return { ok: false, code: 422, error: '该法术没有仪式标记，不能以仪式方式施法' };
  }

  let slotLevel: number | undefined;
  let slotUsedBefore: number | undefined;
  let slotUsedAfter: number | undefined;
  let slotMax: number | undefined;

  if (method === 'slot' && spell.level > 0) {
    const requested = Number(input.slotLevel);
    if (!Number.isInteger(requested) || requested < 1 || requested > 9) {
      return { ok: false, code: 422, error: '请选择有效的法术位环级' };
    }
    if (requested < spell.level) {
      return { ok: false, code: 422, error: `所选环级不能低于法术环级 ${spell.level}` };
    }
    const slot = character.spells?.spellSlots?.[`level${requested}` as keyof Character['spells']['spellSlots']];
    if (!slot || slot.max <= 0) {
      return { ok: false, code: 422, error: `${requested} 环没有可用法术位` };
    }
    if (slot.used >= slot.max) {
      return { ok: false, code: 422, error: `${requested} 环法术位已耗尽` };
    }
    slotLevel = requested;
    slotUsedBefore = slot.used;
    slotUsedAfter = slot.used + 1;
    slotMax = slot.max;
  }

  const evaluation = evaluateSpellMaterials(spell, character.equipment, {
    character,
    heldIds: null,
    ignoreScroll: true,
  });
  const materials = evaluation.statuses.map(({ requirement, status }) => ({
    name: requirement.name,
    key: requirement.key,
    status,
    consumed: requirement.consumed === true,
    costGp: requirement.costGp,
  }));
  const warnings: string[] = [];
  if (method === 'ritual') warnings.push('仪式施法时间按原施法时间加 10 分钟展示，职业仪式能力由 DM 确认');
  if (evaluation.missing.length > 0) warnings.push(`缺少 ${evaluation.missing.length} 项施法材料`);
  if (spell.concentration) warnings.push('本法术需要专注，战斗外维持由 DM 裁定');

  const cost: SpellCastCost = {
    method,
    slotLevel,
    slotUsedBefore,
    slotUsedAfter,
    slotMax,
    materials,
    consumption: evaluation.satisfied ? evaluation.consumption : [],
    satisfied: evaluation.satisfied,
    warnings,
  };
  return { ok: true, cost };
}
