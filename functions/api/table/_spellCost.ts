// 战斗外施法成本引擎（服务端权威版本）。
// 与 src/lib/outOfCombatCast.ts + src/data/spellMaterials.ts 保持同口径；
// functions 不跨目录导入 src 业务模块，故此处保留独立实现，由探针对照关键样例。

export type SpellCastMethod = 'slot' | 'ritual' | 'scroll';

export interface SpellLike {
  id: string;
  name: string;
  level: number;
  castingTime?: string;
  range?: string;
  duration?: string;
  components?: { verbal?: boolean; somatic?: boolean; material?: boolean };
  materialInfo?: string;
  materials?: { id?: string; name: string; description?: string; consumed?: boolean; costGp?: number }[];
  ritual?: boolean;
  concentration?: boolean;
}

export interface EquipmentLike {
  id?: string;
  childId?: string;
  name: string;
  quantity: number;
  category?: string;
  subtype?: string;
  materialKey?: string;
  materialName?: string;
  materialCostGp?: number;
  materialConsumed?: boolean;
  scrollSpellId?: string;
  scrollSpellName?: string;
  scrollSpellLevel?: number;
  price?: { amount?: number; unit?: string };
}

export interface CharacterLike {
  id?: string;
  name?: string;
  level?: number;
  profession?: { class?: string; subclass?: string };
  class?: string;
  spells?: {
    cantrips?: string[];
    custom?: string[];
    spellSlots?: Record<string, { max: number; used: number }>;
  };
  equipment?: EquipmentLike[];
}

export interface SpellCastMaterialStatus {
  name: string;
  key: string;
  status: 'have' | 'pouch' | 'focus' | 'missing';
  consumed: boolean;
  costGp?: number;
}

export interface SpellCastCost {
  method: SpellCastMethod;
  slotLevel?: number;
  slotUsedBefore?: number;
  slotUsedAfter?: number;
  slotMax?: number;
  scrollChildId?: string;
  scrollName?: string;
  scrollLevel?: number;
  materials: SpellCastMaterialStatus[];
  consumption: { childId: string; name: string; quantity: number }[];
  satisfied: boolean;
  warnings: string[];
}

export interface SpellCastSpellMeta {
  castingTime: string;
  range: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  componentsText: string;
}

export type SpellCastQuoteResult =
  | { ok: true; cost: SpellCastCost }
  | { ok: false; code: number; error: string };

interface MaterialRequirement {
  key: string;
  name: string;
  description?: string;
  consumed?: boolean;
  costGp?: number;
}

const CN_NUM = '一二三四五六七八九十两数几些若干';
const POUCH_SUBTYPE = '材料袋';
const MATERIAL_CATEGORY = '法术材料';
const SCROLL_CATEGORY = '卷轴';
const FOCUS_CATEGORY = '法器';
const TOOL_CATEGORY = '工具';
const INSTRUMENT_SUBTYPE = '乐器';

type FocusKind = 'arcane' | 'druidic' | 'holy' | 'instrument';

const SUBTYPE_TO_KIND: Record<string, FocusKind> = {
  '奥术法器': 'arcane',
  '德鲁伊法器': 'druidic',
  '圣徽': 'holy',
  [INSTRUMENT_SUBTYPE]: 'instrument',
};

const CLASS_FOCUS_KINDS: Record<string, FocusKind[]> = {
  '法师': ['arcane'],
  '术士': ['arcane'],
  '魔契师': ['arcane'],
  '邪术师': ['arcane'],
  '吟游诗人': ['instrument'],
  '牧师': ['holy'],
  '圣武士': ['holy'],
  '德鲁伊': ['druidic'],
  '游侠': ['druidic'],
  Wizard: ['arcane'],
  Sorcerer: ['arcane'],
  Warlock: ['arcane'],
  Bard: ['instrument'],
  Cleric: ['holy'],
  Paladin: ['holy'],
  Druid: ['druidic'],
  Ranger: ['druidic'],
};

const SUBCLASS_FOCUS_KINDS: Record<string, FocusKind[]> = {
  '战士:eldritch_knight': ['arcane'],
  '游荡者:arcane_trickster': ['arcane'],
  '战士:奥法骑士': ['arcane'],
  '游荡者:诡术师': ['arcane'],
};

function normalizeName(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

function stripMeasureWord(text: string): string {
  return text
    .replace(new RegExp(`^[\\s${CN_NUM}]+`), '')
    .replace(/^[小大]?[块撮颗片把根条张只个堆团瓶包袋份粒枚滴束卷]+/, '')
    .replace(/^[\s的]+/, '')
    .trim();
}

function stripCostClause(text: string): string {
  return text
    .replace(/价值\s*(?:至少|不低于)?\s*\d+\s*(?:gp|GP|金币)/g, '')
    .replace(/作为耗材/g, '')
    .replace(/^\s*[，,、]\s*/, '')
    .trim();
}

function extractMaterialName(text: string): string {
  return stripMeasureWord(stripCostClause(stripMeasureWord(text)))
    .replace(/作为耗材/g, '')
    .replace(/[\s的，,、]+$/, '')
    .trim();
}

export function normalizeMaterialKey(name: string): string {
  return extractMaterialName(name)
    .toLowerCase()
    .replace(/[\s，,。.、；;：:！!？?（）()「」【】"'“”‘’]/g, '')
    .replace(/^的+/, '')
    .trim();
}

function parseCostAndConsumed(text: string): { costGp?: number; consumed?: boolean } {
  const costMatch = text.match(/价值\s*(?:至少|不低于)?\s*(\d+)\s*(?:gp|GP|金币)/);
  const costGp = costMatch ? Number(costMatch[1]) : undefined;
  const consumed = /作为耗材|耗材/.test(text);
  return { costGp: costGp && costGp > 0 ? costGp : undefined, consumed: consumed || undefined };
}

function makeRequirement(raw: string): MaterialRequirement {
  const description = raw.trim();
  const pure = extractMaterialName(description);
  const key = normalizeMaterialKey(description);
  const { costGp, consumed } = parseCostAndConsumed(description);
  return { key: key || normalizeMaterialKey(pure) || 'material', name: pure || description, description, consumed, costGp };
}

export function resolveMaterialRequirements(spell: SpellLike): { items: MaterialRequirement[]; mode: 'any' | 'all' } {
  if (!spell.components?.material) return { items: [], mode: 'any' };
  if (Array.isArray(spell.materials) && spell.materials.length > 0) {
    return {
      items: spell.materials.map((m) => ({
        key: m.id || normalizeMaterialKey(m.name),
        name: m.name,
        description: m.description,
        consumed: m.consumed || parseCostAndConsumed(m.name).consumed,
        costGp: (m.costGp && m.costGp > 0 ? m.costGp : parseCostAndConsumed(m.name).costGp),
      })),
      mode: 'all',
    };
  }
  const text = (spell.materialInfo || '').trim();
  if (!text) return { items: [], mode: 'any' };
  const hasAnd = /和|以及|与|及/.test(text);
  const hasOr = /或|、|，|,/.test(text);
  const mode: 'any' | 'all' = hasAnd && !hasOr ? 'all' : 'any';
  const parts = mode === 'all' ? text.split(/以及|和|与|及/) : text.split(/[、，,或]/);
  const seen = new Set<string>();
  const items: MaterialRequirement[] = [];
  for (const part of parts) {
    const req = makeRequirement(part);
    if (!req.key || seen.has(req.key)) continue;
    seen.add(req.key);
    items.push(req);
  }
  return { items, mode };
}

function isScrollItem(item: EquipmentLike): boolean {
  return item.category === SCROLL_CATEGORY || item.subtype === '法术卷轴' || !!item.scrollSpellId;
}

function isPouch(item: EquipmentLike): boolean {
  return item.category === FOCUS_CATEGORY && (item.subtype === POUCH_SUBTYPE || /材料[包袋]/.test(item.name || ''));
}

function itemKey(item: EquipmentLike): string {
  return item.materialKey || normalizeMaterialKey(item.materialName || item.name || '');
}

function focusKindsOfItem(item: EquipmentLike): FocusKind[] {
  const subtype = item.subtype || '';
  if (subtype === POUCH_SUBTYPE) return [];
  if (item.category === FOCUS_CATEGORY) {
    const kind = SUBTYPE_TO_KIND[subtype];
    return kind && kind !== 'instrument' ? [kind] : [];
  }
  if (item.category === TOOL_CATEGORY && subtype === INSTRUMENT_SUBTYPE) return ['instrument'];
  return [];
}

function allowedFocusKinds(character: CharacterLike | null | undefined): FocusKind[] {
  if (!character) return [];
  const className = character.profession?.class || character.class || '';
  const subclass = character.profession?.subclass || '';
  const kinds = new Set<FocusKind>(CLASS_FOCUS_KINDS[className] || []);
  for (const kind of SUBCLASS_FOCUS_KINDS[`${className}:${subclass}`] || []) kinds.add(kind);
  return [...kinds];
}

function isUsableFocus(item: EquipmentLike, character: CharacterLike | null | undefined): boolean {
  const kinds = focusKindsOfItem(item);
  if (kinds.length === 0) return false;
  const allowed = allowedFocusKinds(character);
  return kinds.some((kind) => allowed.includes(kind));
}

function isPouchSubstitutable(req: MaterialRequirement): boolean {
  return !(req.costGp && req.costGp > 0) && !req.consumed;
}

export function evaluateSpellMaterials(
  spell: SpellLike,
  inventory: EquipmentLike[] | null | undefined,
  character: CharacterLike | null | undefined,
  options?: { ignoreScroll?: boolean },
) {
  const requirements = resolveMaterialRequirements(spell);
  const list = options?.ignoreScroll ? (inventory || []).filter((item) => !isScrollItem(item)) : (inventory || []);
  const state = { satisfied: true, statuses: [] as { requirement: MaterialRequirement; status: SpellCastMaterialStatus['status'] }[], consumption: [] as SpellCastCost['consumption'], missing: [] as MaterialRequirement[] };
  if (requirements.items.length === 0) return state;

  const scroll = list.find((item) => {
    if (!isScrollItem(item)) return false;
    if (item.scrollSpellId === spell.id) return true;
    if (item.scrollSpellName && normalizeName(item.scrollSpellName) === normalizeName(spell.name)) return true;
    return !item.scrollSpellId && !!item.name && item.name.includes(spell.name);
  });
  if (scroll) {
    state.statuses = requirements.items.map((requirement) => ({ requirement, status: 'have' as const }));
    state.consumption = [{ childId: scroll.childId || scroll.id || '', name: scroll.name, quantity: 1 }];
    return state;
  }

  const hasPouch = list.some(isPouch);
  const focus = list.find((item) => !isPouch(item) && !isScrollItem(item) && isUsableFocus(item, character));

  for (const requirement of requirements.items) {
    const matched = list.find((item) => {
      if (isScrollItem(item) || isPouch(item)) return false;
      if (itemKey(item) !== requirement.key) return false;
      if (requirement.costGp && requirement.costGp > 0) {
        const value = item.materialCostGp ?? item.price?.amount ?? 0;
        if (value < requirement.costGp) return false;
      }
      return true;
    });
    if (matched) {
      state.statuses.push({ requirement, status: 'have' });
      if (requirement.consumed || matched.materialConsumed) {
        const childId = matched.childId || matched.id || '';
        if (childId) state.consumption.push({ childId, name: matched.name, quantity: 1 });
      }
    } else if (hasPouch && isPouchSubstitutable(requirement)) {
      state.statuses.push({ requirement, status: 'pouch' });
    } else if (focus && isPouchSubstitutable(requirement)) {
      state.statuses.push({ requirement, status: 'focus' });
    } else {
      state.statuses.push({ requirement, status: 'missing' });
      state.missing.push(requirement);
    }
  }
  state.satisfied = requirements.mode === 'any'
    ? state.statuses.some((entry) => entry.status !== 'missing')
    : state.statuses.every((entry) => entry.status !== 'missing');
  if (!state.satisfied) state.consumption = [];
  return state;
}

export function describeSpellComponents(spell: SpellLike): string {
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

export function buildSpellCastMeta(spell: SpellLike): SpellCastSpellMeta {
  return {
    castingTime: spell.castingTime || '未知',
    range: spell.range || '未知',
    duration: spell.duration || '未知',
    concentration: spell.concentration === true,
    ritual: spell.ritual === true,
    componentsText: describeSpellComponents(spell),
  };
}

function findScroll(character: CharacterLike, spell: SpellLike, scrollChildId?: string): EquipmentLike | undefined {
  const matches = (character.equipment || []).filter((item) => {
    if (!isScrollItem(item)) return false;
    if (item.scrollSpellId === spell.id) return true;
    if (item.scrollSpellName && normalizeName(item.scrollSpellName) === normalizeName(spell.name)) return true;
    return !item.scrollSpellId && !!item.name && item.name.includes(spell.name);
  });
  if (!scrollChildId) return matches[0];
  return matches.find((item) => (item.childId || item.id) === scrollChildId);
}

export function isSpellKnownToCharacter(character: CharacterLike | null | undefined, spell: SpellLike | null | undefined): boolean {
  if (!character || !spell) return false;
  const name = normalizeName(spell.name);
  return [...(character.spells?.cantrips || []), ...(character.spells?.custom || [])].some((entry) => normalizeName(entry) === name);
}

export function quoteSpellCast(input: {
  character: CharacterLike;
  spell: SpellLike;
  method: SpellCastMethod;
  slotLevel?: number;
  scrollChildId?: string;
}): SpellCastQuoteResult {
  const { character, spell, method } = input;
  if (method !== 'slot' && method !== 'ritual' && method !== 'scroll') {
    return { ok: false, code: 422, error: '施法方式无效' };
  }
  const known = isSpellKnownToCharacter(character, spell);
  const scroll = findScroll(character, spell, input.scrollChildId);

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
    const slot = character.spells?.spellSlots?.[`level${requested}`];
    if (!slot || slot.max <= 0) return { ok: false, code: 422, error: `${requested} 环没有可用法术位` };
    if (slot.used >= slot.max) return { ok: false, code: 422, error: `${requested} 环法术位已耗尽` };
    slotLevel = requested;
    slotUsedBefore = slot.used;
    slotUsedAfter = slot.used + 1;
    slotMax = slot.max;
  }

  const evaluation = evaluateSpellMaterials(spell, character.equipment, character, { ignoreScroll: true });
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

  return {
    ok: true,
    cost: {
      method,
      slotLevel,
      slotUsedBefore,
      slotUsedAfter,
      slotMax,
      materials,
      consumption: evaluation.satisfied ? evaluation.consumption : [],
      satisfied: evaluation.satisfied,
      warnings,
    },
  };
}
