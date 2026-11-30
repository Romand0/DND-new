// 法术种子加载器：仓库内 public/spells-fallback.json 作为基础库唯一事实源。
// 与 seedLoader（三宝书分片）同语义：版本号幂等、localStorage 副本、订阅通知，
// 但法术种子是单文件（历史原因，尚未并入 /seed/ 索引分片）。

import type { Spell } from '@/types/spell';

const SEED_PATH = '/spells-fallback.json';
const MANIFEST_PATH = '/spells-seed-manifest.json';
const VERSION_KEY = 'seed:spells:version';
const DATA_KEY = 'seed:spells:data';

interface SeedManifest {
  version?: string | number;
  hash?: string;
  count?: number;
}

let memory: Spell[] | null = null;
let inflight: Promise<Spell[]> | null = null;
const listeners: (() => void)[] = [];

function notify(): void {
  listeners.forEach((fn) => fn());
}

function dedupeSpells(items: Spell[]): Spell[] {
  const seen = new Set<string>();
  const out: Spell[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || !item.id) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

function readCache(): Spell[] | null {
  if (memory) return memory;
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memory = dedupeSpells(parsed);
        return memory;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function writeCache(items: Spell[], tag: string | null): void {
  memory = items;
  try {
    localStorage.setItem(DATA_KEY, JSON.stringify(items));
    if (tag) localStorage.setItem(VERSION_KEY, tag);
  } catch (e) {
    console.warn('[spellSeed] 种子写入 localStorage 失败:', e);
  }
}

async function readVersionTag(): Promise<string | null> {
  try {
    const res = await fetch(MANIFEST_PATH, { cache: 'no-cache' });
    if (!res.ok) return null;
    const m = (await res.json()) as SeedManifest;
    if (m.version === undefined) return null;
    return `${m.version}:${m.hash ?? ''}`;
  } catch {
    return null;
  }
}

/**
 * 加载法术种子。版本一致且有缓存时不发网络请求；版本变化强制回源。
 * 拉取失败时返回已有缓存（无缓存返回空数组）。
 */
export async function loadSpellSeed(): Promise<Spell[]> {
  const cached = readCache();
  const tag = await readVersionTag();

  let cachedTag: string | null = null;
  try {
    cachedTag = localStorage.getItem(VERSION_KEY);
  } catch {
    // ignore
  }

  if (cached && cached.length > 0 && tag !== null && cachedTag === tag) return cached;
  if (cached && cached.length > 0 && tag === null) return cached;

  if (inflight) return inflight;

  const url = tag ? `${SEED_PATH}?v=${encodeURIComponent(tag)}` : SEED_PATH;
  inflight = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<Spell[]>;
    })
    .then((data) => {
      const items = dedupeSpells(Array.isArray(data) ? data : []);
      if (items.length > 0) writeCache(items, tag);
      notify();
      return items.length > 0 ? items : (cached ?? []);
    })
    .catch((err) => {
      console.warn('[spellSeed] 种子加载失败:', err);
      return cached ?? [];
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

/** 同步读取已缓存副本（未加载完成返回 null） */
export function getCachedSpellSeed(): Spell[] | null {
  return readCache();
}

export function subscribeSpellSeed(fn: () => void): () => void {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

/** 预热（App 启动时调用，不阻塞首帧） */
export function warmSpellSeed(): void {
  void loadSpellSeed();
}
