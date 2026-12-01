import { equipmentStore } from '@/data/equipmentStore';
import { spellStore } from '@/data/spellStore';
import { optionStore } from '@/data/optionStore';
import npcTemplateStore from '@/data/npcTemplateStore';
import type { SearchContext, SearchDoc, SearchProvider, SearchProviderId } from './types';
import equipmentProvider from './providers/equipmentProvider';
import spellProvider from './providers/spellProvider';
import optionProvider from './providers/optionProvider';
import npcProvider from './providers/npcProvider';

const CACHE_TTL = 5 * 60 * 1000;

const providers: SearchProvider[] = [equipmentProvider, spellProvider, optionProvider, npcProvider];

interface ProviderCacheEntry {
  key: string;
  docs: SearchDoc[];
  fetchedAt: number;
  promise?: Promise<SearchDoc[]>;
  error?: Error;
}

export interface SearchProviderResult {
  provider: SearchProvider;
  docs?: SearchDoc[];
  error?: Error;
}

const cache = new Map<string, ProviderCacheEntry>();

function cacheKey(providerId: SearchProviderId, ctx: SearchContext): string {
  return [providerId, ctx.role, ctx.campaignId ?? '', ctx.accountId ?? ''].join('|');
}

function roleAllows(provider: SearchProvider, role: SearchContext['role']): boolean {
  return provider.roles.includes(role);
}

function dedupeDocs(docs: SearchDoc[], providerId: SearchProviderId): SearchDoc[] {
  const map = new Map<string, SearchDoc>();
  for (const doc of docs) {
    if (!doc?.id || !doc.title) {
      if (import.meta.env.DEV) console.warn(`[search] 丢弃无效文档：${providerId}`, doc);
      continue;
    }
    const existing = map.get(doc.id);
    if (existing && import.meta.env.DEV && (doc.updatedAt ?? 0) < (existing.updatedAt ?? 0)) {
      console.warn(`[search] 重复 id，保留较新条目：${providerId}`, doc.id);
    }
    if (!existing || (doc.updatedAt ?? 0) >= (existing.updatedAt ?? 0)) {
      map.set(doc.id, doc);
    }
  }
  return Array.from(map.values());
}

async function loadProviderDocs(provider: SearchProvider, ctx: SearchContext): Promise<SearchDoc[]> {
  const key = cacheKey(provider.id, ctx);
  const entry = cache.get(key);
  const now = Date.now();

  if (entry?.docs && entry.docs.length > 0 && now - entry.fetchedAt < CACHE_TTL) return entry.docs;
  if (entry?.promise) return entry.promise;

  const promise = (async () => {
    try {
      const docs = dedupeDocs(await provider.load(ctx), provider.id);
      cache.set(key, { key, docs, fetchedAt: Date.now() });
      return docs;
    } catch (error) {
      const normalized = error instanceof Error ? error : new Error(String(error));
      if (entry?.docs?.length) {
        cache.set(key, { ...entry, error: normalized });
        return entry.docs;
      }
      cache.set(key, { key, docs: [], fetchedAt: Date.now(), error: normalized });
      throw normalized;
    }
  })();

  cache.set(key, { key, docs: [], fetchedAt: now, promise });
  return promise;
}

export async function loadSearchProviderResults(ctx: SearchContext): Promise<SearchProviderResult[]> {
  const visible = providers.filter((provider) => roleAllows(provider, ctx.role));
  const settled = await Promise.allSettled(
    visible.map(async (provider) => ({ provider, docs: await loadProviderDocs(provider, ctx) })),
  );

  return settled.map((result, index) => {
    const provider = visible[index];
    if (result.status === 'fulfilled') return result.value;
    return { provider, error: result.reason instanceof Error ? result.reason : new Error(String(result.reason)) };
  });
}

export function invalidateSearchProvider(providerId: SearchProviderId): void {
  const prefix = `${providerId}|`;
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

export function clearSearchCache(): void {
  cache.clear();
}

let invalidationInstalled = false;

export function installSearchInvalidation(): void {
  if (invalidationInstalled) return;
  invalidationInstalled = true;
  equipmentStore.subscribe(() => invalidateSearchProvider('equipment'));
  spellStore.subscribe(() => invalidateSearchProvider('spells'));
  optionStore.subscribe(() => invalidateSearchProvider('options'));
  npcTemplateStore.subscribe(() => invalidateSearchProvider('npc'));
}
