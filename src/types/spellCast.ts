import type { Character } from './character';
import type { Spell } from './spell';

export type SpellCastMethod = 'slot' | 'ritual' | 'scroll';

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

export interface SpellCastRoll {
  expression: string;
  dice: number[];
  bonus: number;
  total: number;
  label?: string;
}

export interface SpellCastRequestInput {
  characterId: string;
  spellId: string;
  method: SpellCastMethod;
  slotLevel?: number;
  scrollChildId?: string;
  targetText?: string;
  effectText?: string;
  roll?: SpellCastRoll;
  sceneId?: string;
  locationText?: string;
  gameTimeLabel?: string;
  note?: string;
}

export interface SpellCastSpellMeta {
  castingTime: string;
  range: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  componentsText: string;
}

export interface SpellCastRequestPayload extends SpellCastRequestInput {
  characterName: string;
  spellName: string;
  spellLevel: number;
  spellMeta: SpellCastSpellMeta;
  cost: SpellCastCost;
  baseUpdatedAt: number;
  declaredAt: number;
  requestedByDm?: boolean;
}

export interface SpellCastApplied {
  slotLevel?: number;
  slotUsedBefore?: number;
  slotUsedAfter?: number;
  consumed: { childId: string; name: string; quantity: number }[];
  waivedMaterials?: boolean;
  logId: string;
  characterUpdatedAt: number;
}

export interface SpellCastDecisionInput {
  replyTo: string;
  approved: boolean;
  reason?: string;
  waiveMaterials?: boolean;
}

export interface SpellCastDecisionPayload {
  replyTo: string;
  approved: boolean;
  reason?: string;
  decidedAt: number;
  applied?: SpellCastApplied;
}

export type SpellCastQuoteResult =
  | { ok: true; cost: SpellCastCost }
  | { ok: false; code: number; error: string };

export interface SpellCastQuoteInput {
  character: Character;
  spell: Spell;
  method: SpellCastMethod;
  slotLevel?: number;
  scrollChildId?: string;
}
