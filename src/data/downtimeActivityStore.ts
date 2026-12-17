// 休整活动库：独立于剧情场景的活动定义列表（本地优先 + 云端制品 downtime-activity）
import type { DowntimeActivityKind, DowntimeActivity, StoryDowntimeActivity } from '@/types/story';
import { scopedKey } from '@/data/campaignScope';
import { syncListDiff, pullArtifactsOnce, mergeByIdentity } from '@/data/artifactSync';

const storageKey = () => scopedKey('dnd-downtime-activities');
type Listener = () => void;

const KINDS: DowntimeActivityKind[] = ['crafting', 'profession', 'recuperation', 'training', 'scrollScribing'];

let listeners: Listener[] = [];
let cache: DowntimeActivity[] | null = null;

function notify(): void {
  listeners.forEach(l => l());
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function normalize(raw: any): DowntimeActivity {
  const ts = num(raw?.updatedAt, Date.now());
  const dc = raw?.dc;
  const dailyCostGp = raw?.dailyCostGp;
  return {
    id: String(raw?.id ?? ''),
    label: typeof raw?.label === 'string' ? raw.label : '',
    kind: KINDS.includes(raw?.kind) ? raw.kind : 'crafting',
    ...(typeof raw?.targetText === 'string' && raw.targetText ? { targetText: raw.targetText } : {}),
    ...(typeof raw?.targetItemId === 'string' && raw.targetItemId ? { targetItemId: raw.targetItemId } : {}),
    ...(typeof raw?.targetProficiencyName === 'string' && raw.targetProficiencyName ? { targetProficiencyName: raw.targetProficiencyName } : {}),
    ...(raw?.targetProficiencyKind === 'tools' || raw?.targetProficiencyKind === 'languages'
      ? { targetProficiencyKind: raw.targetProficiencyKind }
      : {}),
    ...(typeof dailyCostGp === 'number' && Number.isFinite(dailyCostGp) && dailyCostGp > 0
      ? { dailyCostGp: Math.round(dailyCostGp) }
      : {}),
    assigneeCharacterIds: Array.isArray(raw?.assigneeCharacterIds)
      ? raw.assigneeCharacterIds.filter((v: unknown): v is string => typeof v === 'string')
      : [],
    costDays: Math.max(0, Math.round(num(raw?.costDays, 1))),
    ...(typeof raw?.checkKind === 'string' && raw.checkKind ? { checkKind: raw.checkKind } : {}),
    ...(typeof dc === 'number' && Number.isFinite(dc) ? { dc: Math.round(dc) } : {}),
    ...(typeof raw?.rewardNote === 'string' && raw.rewardNote ? { rewardNote: raw.rewardNote } : {}),
    createdAt: num(raw?.createdAt, ts),
    updatedAt: ts,
  };
}

function load(): DowntimeActivity[] {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return (cache = []);
    const list = JSON.parse(raw);
    cache = (Array.isArray(list) ? list : []).map(normalize).filter(a => a.id);
    return cache;
  } catch {
    return (cache = []);
  }
}

function save(list: DowntimeActivity[]): void {
  const prev = cache;
  cache = list;
  try {
    localStorage.setItem(storageKey(), JSON.stringify(list));
    notify();
  } catch (e) {
    console.error('休整活动库保存失败:', e);
  }
  syncListDiff('downtime-activity', prev, list, a => a.id);
}

async function syncFromBackend(): Promise<void> {
  await pullArtifactsOnce<DowntimeActivity[]>('downtime-activity', list => {
    const merged = mergeByIdentity(load(), list.map(normalize), a => a.id, a => a.updatedAt);
    cache = merged;
    try {
      localStorage.setItem(storageKey(), JSON.stringify(merged));
    } catch { /* 存储满时保留内存态 */ }
    notify();
  });
}

const downtimeActivityStore = {
  getAll(): DowntimeActivity[] {
    void syncFromBackend();
    return [...load()].sort((a, b) => b.updatedAt - a.updatedAt);
  },

  get(id: string): DowntimeActivity | null {
    return load().find(a => a.id === id) ?? null;
  },

  create(init: Partial<DowntimeActivity> = {}): DowntimeActivity {
    const ts = Date.now();
    const item: DowntimeActivity = normalize({
      id: crypto.randomUUID(),
      label: '',
      kind: 'crafting',
      costDays: 1,
      assigneeCharacterIds: [],
      ...init,
      createdAt: ts,
      updatedAt: ts,
    });
    save([...load(), item]);
    return item;
  },

  update(id: string, patch: Partial<Omit<DowntimeActivity, 'id' | 'createdAt'>>): void {
    const list = load();
    const idx = list.findIndex(a => a.id === id);
    if (idx === -1) return;
    list[idx] = normalize({ ...list[idx], ...patch, id, createdAt: list[idx].createdAt, updatedAt: Date.now() });
    save(list);
  },

  delete(id: string): void {
    save(load().filter(a => a.id !== id));
  },

  /** 旧场景活动迁移：按 id 合并，已存在不覆盖；返回是否产生写入 */
  importLegacy(legacy: StoryDowntimeActivity[]): boolean {
    const existing = load();
    const have = new Set(existing.map(a => a.id));
    const incoming: DowntimeActivity[] = [];
    for (const raw of legacy ?? []) {
      if (!raw?.id || have.has(raw.id)) continue;
      have.add(raw.id);
      incoming.push(normalize({
        ...raw,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }));
    }
    if (incoming.length === 0) return false;
    save([...existing, ...incoming]);
    return true;
  },

  subscribe(listener: Listener): () => void {
    listeners.push(listener);
    return () => { listeners = listeners.filter(l => l !== listener); };
  },
};

export default downtimeActivityStore;
