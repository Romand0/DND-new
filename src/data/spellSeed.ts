// 法术种子加载器：并入 /seed/ 索引分片（public/seed/玩家手册2014/法术/<环阶>.json）。
// 复用 seedLoader 的索引版本幂等、localStorage 副本、分片并发拉取与订阅通知；
// 旧的 public/spells-fallback.json 仅作历史快照保留，运行时不再读取。

import type { Spell } from '@/types/spell';
import {
  getCachedSeed,
  loadSeed,
  subscribeSeed,
  warmSeed,
} from '@/data/seedLoader';

const KIND = 'spells' as const;

/** 加载法术种子；索引缺失或分片失败时返回已有缓存（无缓存返回空数组，store 回落内置最小集）。 */
export async function loadSpellSeed(): Promise<Spell[]> {
  return loadSeed<Spell>(KIND);
}

/** 同步读取已缓存副本（未加载完成返回 null） */
export function getCachedSpellSeed(): Spell[] | null {
  return getCachedSeed<Spell>(KIND);
}

export function subscribeSpellSeed(fn: () => void): () => void {
  return subscribeSeed(fn);
}

/** 预热（App 启动时调用，不阻塞首帧） */
export function warmSpellSeed(): void {
  warmSeed(KIND);
}
