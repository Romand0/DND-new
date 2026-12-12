// 手动操作记忆库：把一次手动声明的「可复现参数」存档，供下次走同一技能时询问是否预填。
// 以一次模板步骤为最小单位（同一技能 + 同一模板覆盖为一条），按团组隔离（scopedKey 分桶）。
// 只存声明参数，骰值 / 目标 / 优劣势 / 范围选目标属现场情况，不入库。
import { scopedKey } from '@/data/campaignScope';
import type { AbilityKey } from '@/types/character';
import type { ManualActionCost, ManualRecordType, ManualStatusMode } from '@/types/combat';
import type { ManualWeaponTraits } from '@/data/manualDamage';
import type { AoeShape } from '@/data/aoeShapes';
import type { Bearing } from '@/data/battleGeometry';
import type { ZoneType } from '@/types/battleground';

/** 一次声明的可复现字段（不含骰值/目标/优劣势等现场量）。 */
export interface ManualMemoryFields {
  attackMethod: string;
  damage: string;
  isKill: boolean;
  attackBonus: string;
  actionCost: ManualActionCost;
  attackCount: string;
  damageType: string;
  attackSource: 'weapon' | 'spell' | 'effect';
  weaponTraits: ManualWeaponTraits;
  healMethod: string;
  healAmount: string;
  saveAbility: AbilityKey;
  saveDc: string;
  saveBonusOverride: string;
  halfOnSave: boolean;
  zoneShape: AoeShape;
  zoneSizeFt: string;
  zoneDirection: Bearing;
  zoneType: ZoneType;
  zoneDurationRounds: string;
  zoneMovable: boolean;
  zoneMagical: boolean;
  statusMode: ManualStatusMode;
  statusKey: string;
  statusDurationRounds: string;
  gateEnabled: boolean;
}

export interface ManualMemory {
  /** 唯一键：`${featureKey}::${templateType}`（同一技能同模板覆盖为一条）。 */
  id: string;
  /** 归一化的技能/方式名（用于「走这条技能时」匹配）。 */
  featureKey: string;
  /** 展示名（技能名或方式名，可重命名）。 */
  label: string;
  templateType: ManualRecordType;
  fields: ManualMemoryFields;
  createdAt: number;
  updatedAt: number;
  /** 被调用次数（每次「调用记忆」+1，用于排序与管理展示）。 */
  useCount: number;
}

type Listener = () => void;

const BASE_KEY = 'dnd-manual-memories';

let listeners: Listener[] = [];
let cache: ManualMemory[] | null = null;
// 单调时间戳：同一毫秒内的多次写入也能保证「最近更新优先」的稳定排序
let lastStamp = 0;

function nextStamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

function notify(): void {
  listeners.forEach(l => l());
}

function normalizeKey(key: string): string {
  return key.trim().toLowerCase();
}

function memoryId(featureKey: string, type: ManualRecordType): string {
  return `${normalizeKey(featureKey)}::${type}`;
}

function load(): ManualMemory[] {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(scopedKey(BASE_KEY));
    if (!raw) return (cache = []);
    const list: unknown[] = JSON.parse(raw);
    cache = list.map((m: any): ManualMemory => ({
      id: m.id || memoryId(m.featureKey || m.label || '手动操作', m.templateType || 'damage'),
      featureKey: m.featureKey || normalizeKey(m.label || '手动操作'),
      label: m.label || '未命名操作',
      templateType: m.templateType || 'damage',
      fields: {
        attackMethod: m.fields?.attackMethod ?? '',
        damage: m.fields?.damage ?? '',
        isKill: !!m.fields?.isKill,
        attackBonus: m.fields?.attackBonus ?? '0',
        actionCost: m.fields?.actionCost ?? 'action',
        attackCount: m.fields?.attackCount ?? '1',
        damageType: m.fields?.damageType ?? '',
        attackSource: m.fields?.attackSource ?? 'weapon',
        weaponTraits: m.fields?.weaponTraits ?? { magical: null, silvered: null, adamantine: null },
        healMethod: m.fields?.healMethod ?? '',
        healAmount: m.fields?.healAmount ?? '',
        saveAbility: m.fields?.saveAbility ?? 'dexterity',
        saveDc: m.fields?.saveDc ?? '',
        saveBonusOverride: m.fields?.saveBonusOverride ?? '',
        halfOnSave: m.fields?.halfOnSave ?? true,
        zoneShape: m.fields?.zoneShape ?? 'sphere',
        zoneSizeFt: m.fields?.zoneSizeFt ?? '20',
        zoneDirection: m.fields?.zoneDirection ?? 'E',
        zoneType: m.fields?.zoneType ?? 'custom',
        zoneDurationRounds: m.fields?.zoneDurationRounds ?? '0',
        zoneMovable: !!m.fields?.zoneMovable,
        zoneMagical: m.fields?.zoneMagical ?? true,
        statusMode: m.fields?.statusMode ?? 'apply',
        statusKey: m.fields?.statusKey ?? '',
        statusDurationRounds: m.fields?.statusDurationRounds ?? '0',
        gateEnabled: !!m.fields?.gateEnabled,
      },
      createdAt: m.createdAt ?? Date.now(),
      updatedAt: m.updatedAt ?? Date.now(),
      useCount: typeof m.useCount === 'number' ? m.useCount : 0,
    }));
    lastStamp = cache.reduce((mx, m) => Math.max(mx, m.updatedAt || 0, m.createdAt || 0), lastStamp);
    return cache;
  } catch {
    return (cache = []);
  }
}

function save(list: ManualMemory[]): void {
  cache = list;
  try {
    localStorage.setItem(scopedKey(BASE_KEY), JSON.stringify(list));
    notify();
  } catch (e) {
    console.error('手动操作记忆保存失败:', e);
  }
}

const manualMemoryStore = {
  /** 全部记忆（最近使用/更新优先）。 */
  getAll(): ManualMemory[] {
    return load()
      .slice()
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  },

  get(id: string): ManualMemory | null {
    return load().find(m => m.id === id) ?? null;
  },

  /** 按技能/方式名匹配记忆（同名跨模板），最近更新优先。 */
  findByFeature(featureKey: string): ManualMemory[] {
    const k = normalizeKey(featureKey);
    return load()
      .filter(m => m.featureKey === k)
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  },

  /** 记录一次声明：同技能同模板覆盖为一条（保留首次创建时间与累计调用次数）。 */
  upsert(input: {
    featureKey: string;
    label: string;
    templateType: ManualRecordType;
    fields: ManualMemoryFields;
  }): ManualMemory {
    const id = memoryId(input.featureKey, input.templateType);
    const list = load();
    const now = nextStamp();
    const idx = list.findIndex(m => m.id === id);
    if (idx >= 0) {
      const merged: ManualMemory = {
        ...list[idx],
        featureKey: normalizeKey(input.featureKey),
        label: input.label || list[idx].label,
        fields: { ...input.fields },
        updatedAt: now,
      };
      const next = list.slice();
      next[idx] = merged;
      save(next);
      return merged;
    }
    const created: ManualMemory = {
      id,
      featureKey: normalizeKey(input.featureKey),
      label: input.label || '未命名操作',
      templateType: input.templateType,
      fields: { ...input.fields },
      createdAt: now,
      updatedAt: now,
      useCount: 0,
    };
    save([...list, created]);
    return created;
  },

  /** 调用记忆时累加使用次数（同时刷新 updatedAt 以便排序）。 */
  touch(id: string): void {
    const list = load();
    const idx = list.findIndex(m => m.id === id);
    if (idx < 0) return;
    const next = list.slice();
    next[idx] = { ...next[idx], useCount: next[idx].useCount + 1, updatedAt: nextStamp() };
    save(next);
  },

  rename(id: string, label: string): void {
    const trimmed = label.trim();
    if (!trimmed) return;
    const list = load();
    const idx = list.findIndex(m => m.id === id);
    if (idx < 0) return;
    const next = list.slice();
    next[idx] = { ...next[idx], label: trimmed, updatedAt: nextStamp() };
    save(next);
  },

  remove(id: string): void {
    save(load().filter(m => m.id !== id));
  },

  clear(): void {
    save([]);
  },

  subscribe(listener: Listener): () => void {
    listeners.push(listener);
    return () => {
      listeners = listeners.filter(l => l !== listener);
    };
  },
};

export default manualMemoryStore;
