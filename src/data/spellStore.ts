// Spell Store - 种子基线 + 后端 API（云端只存覆盖/墓碑/自建行）
// getAll = filterByCampaignScope(种子 ∪ 云端)；getById/getByName 读合并全量（角色卡引用完整性）
import type { Spell } from '@/types/spell';
import initialSpells from '@/data/spells.json';
import * as api from '@/lib/api';
import { scopedKey, getCampaignId } from '@/data/campaignScope';
import { filterByCampaignScope, subscribeLibraryScope } from '@/data/libraryScope';
import { mergeBaseline } from '@/data/libraryMerge';
import { getCachedSpellSeed, loadSpellSeed, subscribeSpellSeed } from '@/data/spellSeed';

const STORAGE_KEY = 'DND-spells';
let listeners: (() => void)[] = [];

let cloudCache: Spell[] | null = null;
let cloudCacheCampaign: string | null = null;
// 仅内存的临时补丁（如 bindingsCount）：命中种子但无云端行时不应落覆盖行
const transientPatch = new Map<string, Partial<Spell>>();
let mergedCache: {
  seedsRef: unknown[];
  cloudRef: Spell[];
  items: Spell[];
  byId: Map<string, Spell>;
  byName: Map<string, Spell>;
} | null = null;

function invalidateMerged(): void {
  mergedCache = null;
}

subscribeLibraryScope(() => {
  cloudCache = null;
  invalidateMerged();
  notifyListeners();
});
subscribeSpellSeed(() => notifyListeners());

// localStorage 缓存 = 云端行（覆盖/墓碑/自建），不含种子
function loadCloud(): Spell[] {
  const campaign = getCampaignId();
  if (cloudCache && cloudCacheCampaign === campaign) return cloudCache;
  try {
    const stored = localStorage.getItem(scopedKey(STORAGE_KEY));
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        cloudCache = parsed;
        cloudCacheCampaign = campaign;
        return cloudCache;
      }
    }
  } catch {
    // ignore
  }
  cloudCache = [];
  cloudCacheCampaign = campaign;
  return cloudCache;
}

function saveCloud(spells: Spell[]): void {
  // 防御：过滤缺 name 的畸形条目（墓碑行保留 name）
  const valid = (Array.isArray(spells) ? spells : []).filter((s) => s && typeof s === 'object' && !!s.name);
  cloudCache = valid;
  cloudCacheCampaign = getCampaignId();
  try {
    localStorage.setItem(scopedKey(STORAGE_KEY), JSON.stringify(valid));
  } catch (e) {
    console.error('[spellStore] 写入本地缓存失败:', e);
  }
  invalidateMerged();
  notifyListeners();
}

function notifyListeners(): void {
  listeners.forEach((fn) => fn());
}

function seeds(): Spell[] {
  return getCachedSpellSeed() ?? (initialSpells as Spell[]);
}

async function ensureSeed(): Promise<void> {
  if (!getCachedSpellSeed()) await loadSpellSeed();
}

// 种子 ∪ 云端合并全量（未加载完成时用内置最小种子兜底），结果 memo 化并携带 id/name 索引
function merged(): Spell[] {
  const base = seeds();
  const cloud = loadCloud();
  if (mergedCache && mergedCache.seedsRef === base && mergedCache.cloudRef === cloud) {
    return mergedCache.items;
  }
  const mergedItems = mergeBaseline<Spell>(base, cloud).items;
  const items = transientPatch.size === 0
    ? mergedItems
    : mergedItems.map((it) => {
        const patch = transientPatch.get(it.id);
        return patch ? { ...it, ...patch } : it;
      });
  const byId = new Map<string, Spell>();
  const byName = new Map<string, Spell>();
  for (const it of items) {
    byId.set(it.id, it);
    if (!byName.has(it.name)) byName.set(it.name, it);
  }
  mergedCache = { seedsRef: base, cloudRef: cloud, items, byId, byName };
  return items;
}

function overlayId(seedId: string): string {
  return `ovl-${getCampaignId()}-${seedId}`;
}

export const spellStore = {
  // 合并视图（种子 ∪ 云端），按团组过滤；默认隐藏工坊归档条目
  getAll(includeArchived = false): Spell[] {
    const list = filterByCampaignScope(merged());
    return includeArchived ? list : list.filter((it) => (it as any).workshop?.archived !== true);
  },

  // 全库视角（图鉴管理页）：种子 ∪ 云端全量
  getAllRaw(): Spell[] {
    return merged();
  },

  // 全量读：角色卡引用的条目即使在当前规则书集外也保持可用（引用完整性）
  getById(id: string): Spell | undefined {
    merged();
    return mergedCache?.byId.get(id);
  },

  getByName(name: string): Spell | undefined {
    merged();
    return mergedCache?.byName.get(name);
  },

  // 是否为纯种子条目（UI 可据此提示「编辑种子会生成团组覆盖」）
  isSeedItem(id: string): boolean {
    return seeds().some((s) => s.id === id);
  },

  // 保存合并后全量（服务端只应收到覆盖/墓碑/自建行——由 saveItem 派生保证）
  save(spells: Spell[]): void {
    saveCloud(spells);
  },

  subscribe(fn: () => void): () => void {
    listeners.push(fn);
    return () => {
      listeners = listeners.filter((l) => l !== fn);
    };
  },

  // 异步：预热种子 + 从后端加载云端行（覆盖/墓碑/自建）
  async fetchAll(includeArchived = false): Promise<Spell[]> {
    await loadSpellSeed();
    try {
      const data = await api.fetchAllSpells<Spell[]>();
      if (Array.isArray(data)) saveCloud(data);
      return this.getAll(includeArchived);
    } catch (err) {
      console.error('[spellStore] 从后端加载失败:', err);
      return this.getAll(includeArchived);
    }
  },

  /**
   * 保存单个法术。种子条目编辑 → 派生覆盖行（独立 id + seedId，团组私有）；
   * 自建/覆盖行按原 id 更新；不存在则新建私有条目。
   */
  async saveItem(spell: Spell): Promise<Spell> {
    await ensureSeed();
    const cloud = loadCloud();
    const seed = seeds().find((s) => s.id === spell.id);
    let result: Spell;

    if (seed) {
      const oid = overlayId(seed.id);
      const index = cloud.findIndex((s) => s.id === oid);
      result = {
        ...seed,
        ...spell,
        id: oid,
        seedId: seed.id,
        campaignId: getCampaignId(),
      };
      if (index >= 0) cloud[index] = result;
      else cloud.push(result);
    } else {
      const index = cloud.findIndex((s) => s.id === spell.id);
      if (index >= 0) {
        result = { ...cloud[index], ...spell, campaignId: spell.campaignId ?? cloud[index].campaignId };
        cloud[index] = result;
      } else {
        result = { ...spell, campaignId: spell.campaignId ?? getCampaignId() };
        cloud.push(result);
      }
    }
    saveCloud(cloud);

    try {
      await api.updateSpell(result.id, result);
    } catch {
      try {
        await api.createSpell(result);
      } catch (e) {
        console.error('[spellStore] 同步到后端失败:', e);
        throw e;
      }
    }
    return result;
  },

  /**
   * 删除单个法术。种子条目 → 写墓碑行（deleted）立即从合并视图剔除；
   * 自建/覆盖行 → 直接从云端移除。
   */
  async deleteItem(id: string): Promise<void> {
    await ensureSeed();
    const cloud = loadCloud();
    const seed = seeds().find((s) => s.id === id);

    if (seed) {
      const tombstone: Spell = {
        ...seed,
        id: `del-${getCampaignId()}-${seed.id}`,
        seedId: seed.id,
        deleted: true,
        campaignId: getCampaignId(),
      };
      const withoutOverlay = cloud.filter((s) => s.seedId !== seed.id);
      withoutOverlay.push(tombstone);
      saveCloud(withoutOverlay);
      try {
        await api.deleteSpell(overlayId(seed.id)).catch(() => {});
        await api.createSpell(tombstone);
      } catch (e) {
        console.error('[spellStore] 写入墓碑失败:', e);
        throw e;
      }
      return;
    }

    const rest = cloud.filter((s) => s.id !== id);
    saveCloud(rest);
    try {
      await api.deleteSpell(id);
    } catch (e) {
      console.error('[spellStore] 从后端删除失败:', e);
      throw e;
    }
  },

  updateById(id: string, patch: Partial<Spell>): void {
    const cloud = loadCloud();
    const idx = cloud.findIndex((s) => s.id === id);
    if (idx >= 0) {
      cloud[idx] = { ...cloud[idx], ...patch };
      saveCloud(cloud);
      return;
    }
    // 命中种子但云端尚无行：只做内存临时补丁，不派生持久覆盖行
    if (seeds().some((s) => s.id === id)) {
      transientPatch.set(id, { ...transientPatch.get(id), ...patch });
      invalidateMerged();
      notifyListeners();
    }
  },
};

export default spellStore;
