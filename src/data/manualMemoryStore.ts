// 手动操作记忆库：把一次「声明会话」的可复现参数存档，供下次走同一技能时询问是否预填。
// 一次声明可含多步（攻击/伤害/状态/范围/区域…），整体作为一个最小单位记录；
// 回放时逐步复用同一手动弹窗（每步套用对应模板 UI）。按团组隔离（scopedKey 分桶）。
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

/** 声明中的一步（一个模板的声明参数）。 */
export interface ManualMemoryStep {
  templateType: ManualRecordType;
  fields: ManualMemoryFields;
}

export interface ManualMemory {
  /** 唯一键：归一化特征名（同一技能/方式一条，内含全部步骤）。 */
  id: string;
  /** 归一化的技能/方式名（用于「走这条技能时」匹配）。 */
  featureKey: string;
  /** 展示名（技能名或方式名，可重命名）。 */
  label: string;
  /** 声明步骤序列（顺序即回放顺序）。 */
  steps: ManualMemoryStep[];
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

function normalizeFields(f: any): ManualMemoryFields {
  return {
    attackMethod: f?.attackMethod ?? '',
    damage: f?.damage ?? '',
    isKill: !!f?.isKill,
    attackBonus: f?.attackBonus ?? '0',
    actionCost: f?.actionCost ?? 'action',
    attackCount: f?.attackCount ?? '1',
    damageType: f?.damageType ?? '',
    attackSource: f?.attackSource ?? 'weapon',
    weaponTraits: f?.weaponTraits ?? { magical: null, silvered: null, adamantine: null },
    healMethod: f?.healMethod ?? '',
    healAmount: f?.healAmount ?? '',
    saveAbility: f?.saveAbility ?? 'dexterity',
    saveDc: f?.saveDc ?? '',
    saveBonusOverride: f?.saveBonusOverride ?? '',
    halfOnSave: f?.halfOnSave ?? true,
    zoneShape: f?.zoneShape ?? 'sphere',
    zoneSizeFt: f?.zoneSizeFt ?? '20',
    zoneDirection: f?.zoneDirection ?? 'E',
    zoneType: f?.zoneType ?? 'custom',
    zoneDurationRounds: f?.zoneDurationRounds ?? '0',
    zoneMovable: !!f?.zoneMovable,
    zoneMagical: f?.zoneMagical ?? true,
    statusMode: f?.statusMode ?? 'apply',
    statusKey: f?.statusKey ?? '',
    statusDurationRounds: f?.statusDurationRounds ?? '0',
    gateEnabled: !!f?.gateEnabled,
  };
}

/** 兼容旧版单步格式（top-level templateType + fields）→ steps 数组。 */
function normalizeSteps(m: any): ManualMemoryStep[] {
  if (Array.isArray(m?.steps)) {
    return m.steps
      .filter((s: any) => s && s.templateType)
      .map((s: any) => ({ templateType: s.templateType, fields: normalizeFields(s.fields) }));
  }
  if (m?.templateType) return [{ templateType: m.templateType, fields: normalizeFields(m.fields) }];
  return [];
}

function load(): ManualMemory[] {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(scopedKey(BASE_KEY));
    if (!raw) return (cache = []);
    const list: unknown[] = JSON.parse(raw);
    cache = list.map((m: any): ManualMemory => {
      const featureKey = m.featureKey || normalizeKey(m.label || '手动操作');
      return {
        id: m.id || featureKey,
        featureKey,
        label: m.label || '未命名操作',
        steps: normalizeSteps(m),
        createdAt: m.createdAt ?? Date.now(),
        updatedAt: m.updatedAt ?? Date.now(),
        useCount: typeof m.useCount === 'number' ? m.useCount : 0,
      };
    }).filter(m => m.steps.length > 0 || m.label);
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

  /** 按技能/方式名匹配记忆（最近更新优先）。 */
  findByFeature(featureKey: string): ManualMemory[] {
    const k = normalizeKey(featureKey);
    return load()
      .filter(m => m.featureKey === k)
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  },

  /** 记录一次完整声明（覆盖同技能旧记忆，保留首次创建时间与累计调用次数）。 */
  upsert(input: { featureKey: string; label: string; steps: ManualMemoryStep[] }): ManualMemory {
    if (input.steps.length === 0) throw new Error('空声明不可记录');
    const featureKey = normalizeKey(input.featureKey);
    const list = load();
    const now = nextStamp();
    const idx = list.findIndex(m => m.featureKey === featureKey);
    if (idx >= 0) {
      const merged: ManualMemory = {
        ...list[idx],
        label: input.label || list[idx].label,
        steps: input.steps.map(s => ({ templateType: s.templateType, fields: { ...s.fields } })),
        updatedAt: now,
      };
      const next = list.slice();
      next[idx] = merged;
      save(next);
      return merged;
    }
    const created: ManualMemory = {
      id: featureKey,
      featureKey,
      label: input.label || '未命名操作',
      steps: input.steps.map(s => ({ templateType: s.templateType, fields: { ...s.fields } })),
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
