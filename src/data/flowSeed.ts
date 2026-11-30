// 流程种子加载器：仓库内 src/data/flows/**/*.flow.json 经构建期校验编译后
// 产出 public/flows-seed.json。语义对齐 spellSeed：manifest 版本幂等、
// localStorage 副本、订阅通知。种子流程以 publishedVersion = manifest.version
// 呈现为已发布，从而无需 spell_flow_bindings 行即可按 spellId 自绑定。

import type { FlowDefinition } from '@/types/flow';

const SEED_PATH = '/flows-seed.json';
const MANIFEST_PATH = '/flows-seed-manifest.json';
const VERSION_KEY = 'seed:flows:version';
const DATA_KEY = 'seed:flows:data';

interface SeedManifest {
  version?: string | number;
  hash?: string;
  count?: number;
}

let memory: FlowDefinition[] | null = null;
let inflight: Promise<FlowDefinition[]> | null = null;
let status: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
const listeners: (() => void)[] = [];

function notify(): void {
  listeners.forEach((fn) => fn());
}

function normalizeFlows(items: FlowDefinition[], version: number): FlowDefinition[] {
  const seen = new Set<string>();
  const out: FlowDefinition[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || !item.id) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({
      ...item,
      status: 'published',
      version: version || item.version || 0,
      publishedVersion: version || item.publishedVersion || 0,
    });
  }
  return out;
}

function readCache(): FlowDefinition[] | null {
  if (memory) return memory;
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memory = normalizeFlows(parsed, 0);
        return memory;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function writeCache(items: FlowDefinition[], tag: string | null): void {
  memory = items;
  try {
    localStorage.setItem(DATA_KEY, JSON.stringify(items));
    if (tag) localStorage.setItem(VERSION_KEY, tag);
  } catch (e) {
    console.warn('[flowSeed] 种子写入 localStorage 失败:', e);
  }
}

async function fetchManifest(): Promise<{ tag: string; version: number } | null> {
  try {
    const res = await fetch(MANIFEST_PATH, { cache: 'no-cache' });
    if (!res.ok) return null;
    const m = (await res.json()) as SeedManifest;
    if (m.version === undefined) return null;
    const version = typeof m.version === 'number' ? m.version : Number(m.version) || 0;
    return { tag: `${m.version}:${m.hash ?? ''}`, version };
  } catch {
    return null;
  }
}

/** 加载流程种子。版本一致且有副本时不发数据请求；失败返回已有副本。 */
export async function loadFlowSeed(): Promise<FlowDefinition[]> {
  const cached = readCache();
  const manifest = await fetchManifest();

  let cachedTag: string | null = null;
  try {
    cachedTag = localStorage.getItem(VERSION_KEY);
  } catch {
    // ignore
  }

  if (cached && cached.length > 0 && manifest && cachedTag === manifest.tag) {
    status = 'ready';
    return cached;
  }
  if (cached && cached.length > 0 && !manifest) {
    status = 'ready';
    return cached;
  }

  if (inflight) return inflight;

  status = 'loading';
  const url = manifest ? `${SEED_PATH}?v=${encodeURIComponent(manifest.tag)}` : SEED_PATH;
  inflight = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<FlowDefinition[]>;
    })
    .then((data) => {
      const items = normalizeFlows(Array.isArray(data) ? data : [], manifest?.version ?? 0);
      if (items.length > 0) writeCache(items, manifest?.tag ?? null);
      status = 'ready';
      notify();
      return items.length > 0 ? items : (cached ?? []);
    })
    .catch((err) => {
      console.warn('[flowSeed] 种子加载失败:', err);
      status = 'error';
      return cached ?? [];
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

/** 同步读取已加载的种子流程（未加载返回空数组） */
export function getSeedFlows(): FlowDefinition[] {
  return readCache() ?? [];
}

export function getSeedFlow(id: string): FlowDefinition | null {
  return getSeedFlows().find(f => f.id === id) ?? null;
}

export function getSeedFlowBySpellId(spellId: string): FlowDefinition | null {
  if (!spellId) return null;
  return (
    getSeedFlows().find(f => f.spellId === spellId) ??
    getSeedFlows().find(f => f.id === `spell:${spellId}`) ??
    null
  );
}

export function getFlowSeedStatus(): typeof status {
  return status;
}

export function subscribeFlowSeed(fn: () => void): () => void {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

/** 预热（App 启动时调用，不阻塞首帧） */
export function warmFlowSeed(): void {
  void loadFlowSeed();
}
