import { scopedKey } from '@/data/campaignScope';
import * as api from '@/lib/workshopApi';
import type {
  WorkshopAbility,
  WorkshopDraftInput,
  WorkshopDraftPatch,
  WorkshopFilters,
  WorkshopReviewAction,
  WorkshopSubmission,
} from '@/types/workshop';

const SUBMISSIONS_KEY = 'dnd-workshop-submissions';
const ABILITIES_KEY = 'dnd-workshop-abilities';

let listeners: (() => void)[] = [];
let submissionsCache: WorkshopSubmission[] | null = null;
let abilitiesCache: WorkshopAbility[] | null = null;

function notify(): void {
  listeners.forEach((fn) => fn());
}

function sortSubmissions(items: WorkshopSubmission[]): WorkshopSubmission[] {
  return [...items].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

function load(): WorkshopSubmission[] {
  if (submissionsCache) return submissionsCache;
  try {
    const stored = localStorage.getItem(scopedKey(SUBMISSIONS_KEY));
    const parsed = stored ? JSON.parse(stored) : [];
    submissionsCache = Array.isArray(parsed)
      ? parsed.filter((it) => it && typeof it === 'object' && it.id)
      : [];
  } catch {
    submissionsCache = [];
  }
  return submissionsCache;
}

function save(list: WorkshopSubmission[]): void {
  submissionsCache = sortSubmissions(Array.isArray(list) ? list : []);
  try {
    localStorage.setItem(scopedKey(SUBMISSIONS_KEY), JSON.stringify(submissionsCache));
  } catch (e) {
    console.error('[workshopStore] 写入本地缓存失败:', e);
  }
  notify();
}

function loadAbilities(): WorkshopAbility[] {
  if (abilitiesCache) return abilitiesCache;
  try {
    const stored = localStorage.getItem(scopedKey(ABILITIES_KEY));
    const parsed = stored ? JSON.parse(stored) : [];
    abilitiesCache = Array.isArray(parsed)
      ? parsed.filter((it) => it && typeof it === 'object' && it.id)
      : [];
  } catch {
    abilitiesCache = [];
  }
  return abilitiesCache;
}

function saveAbilities(list: WorkshopAbility[]): void {
  abilitiesCache = Array.isArray(list) ? [...list] : [];
  try {
    localStorage.setItem(scopedKey(ABILITIES_KEY), JSON.stringify(abilitiesCache));
  } catch (e) {
    console.error('[workshopStore] 写入技能模板缓存失败:', e);
  }
  notify();
}

function upsert(list: WorkshopSubmission[], submission: WorkshopSubmission): WorkshopSubmission[] {
  const index = list.findIndex((it) => it.id === submission.id);
  if (index >= 0) {
    const next = [...list];
    next[index] = submission;
    return next;
  }
  return [...list, submission];
}

function matchesFilters(item: WorkshopSubmission, filters?: WorkshopFilters): boolean {
  if (!filters) return true;
  if (filters.kind && item.kind !== filters.kind) return false;
  if (filters.status && item.status !== filters.status) return false;
  return true;
}

export const workshopStore = {
  getAll(filters?: WorkshopFilters): WorkshopSubmission[] {
    return sortSubmissions(load().filter((it) => matchesFilters(it, filters)));
  },

  get(id: string): WorkshopSubmission | null {
    return load().find((it) => it.id === id) ?? null;
  },

  create(submission: WorkshopSubmission): WorkshopSubmission {
    save(upsert(load(), submission));
    return submission;
  },

  update(id: string, patch: Partial<WorkshopSubmission>): void {
    const list = load();
    const index = list.findIndex((it) => it.id === id);
    if (index < 0) return;
    const next = [...list];
    next[index] = { ...next[index], ...patch, updatedAt: patch.updatedAt ?? Date.now() };
    save(next);
  },

  delete(id: string): void {
    save(load().filter((it) => it.id !== id));
  },

  subscribe(fn: () => void): () => void {
    listeners.push(fn);
    return () => {
      listeners = listeners.filter((l) => l !== fn);
    };
  },

  async fetchAll(): Promise<WorkshopSubmission[]> {
    const data = await api.fetchWorkshopSubmissions();
    save(Array.isArray(data) ? data : []);
    return this.getAll();
  },

  async fetchDetail(id: string): Promise<WorkshopSubmission | null> {
    const data = await api.fetchWorkshopSubmission(id);
    if (data?.id) save(upsert(load(), data));
    return data ?? null;
  },

  async createDraft(input: WorkshopDraftInput): Promise<WorkshopSubmission> {
    const data = await api.createWorkshopDraft(input);
    save(upsert(load(), data));
    return data;
  },

  async saveDraft(id: string, patch: WorkshopDraftPatch): Promise<WorkshopSubmission> {
    const data = await api.saveWorkshopDraft(id, patch);
    save(upsert(load(), data));
    return data;
  },

  async submit(id: string): Promise<WorkshopSubmission> {
    const data = await api.submitWorkshopDraft(id);
    save(upsert(load(), data));
    return data;
  },

  async withdraw(id: string): Promise<WorkshopSubmission> {
    const data = await api.withdrawWorkshopDraft(id);
    save(upsert(load(), data));
    return data;
  },

  async publish(id: string): Promise<WorkshopSubmission> {
    const data = await api.publishWorkshopDraft(id);
    save(upsert(load(), data));
    return data;
  },

  async review(
    id: string,
    action: WorkshopReviewAction,
    note?: string,
  ): Promise<WorkshopSubmission> {
    const data = await api.reviewWorkshopSubmission(id, action, note);
    save(upsert(load(), data));
    return data;
  },

  async resetSeed(kind: 'equipment' | 'spell', seedId: string): Promise<number> {
    const result = await api.resetWorkshopSeed(kind, seedId);
    return result.deleted ?? 0;
  },

  async archiveItem(kind: 'equipment' | 'spell' | 'ability', id: string): Promise<void> {
    await api.archiveWorkshopItem(kind, id);
  },

  async unarchiveItem(kind: 'equipment' | 'spell' | 'ability', id: string): Promise<void> {
    await api.unarchiveWorkshopItem(kind, id);
  },

  async deleteItem(kind: 'equipment' | 'spell' | 'ability', id: string): Promise<void> {
    await api.deleteWorkshopItem(kind, id);
  },

  getAbilities(includeArchived = false): WorkshopAbility[] {
    return loadAbilities().filter((it) => (includeArchived ? true : it.archived !== true));
  },

  async fetchAbilities(includeArchived = false): Promise<WorkshopAbility[]> {
    const data = await api.fetchWorkshopAbilities(includeArchived);
    if (!includeArchived) {
      saveAbilities(Array.isArray(data) ? data : []);
    }
    return Array.isArray(data) ? data : [];
  },
};

export default workshopStore;
