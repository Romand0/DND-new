// 出版物元数据与分类：种子条目存储团组无关（campaignId 恒空），团组仅持规则书集筛选配置。
// 出版物带结构化属性（分类 / 规则系统 / 是否已开发），UI 依此分「基础 / 拓展 / 模组」分区渲染。

import { equipmentStore } from '@/data/equipmentStore';
import { spellStore } from '@/data/spellStore';
import { optionStore } from '@/data/optionStore';
import npcTemplateStore from '@/data/npcTemplateStore';
import { normalizeSource } from '@/data/libraryScope';

export type PublicationCategory = 'base' | 'expansion' | 'module';
export type GameSystem = '5e' | '5r';

export interface Publication {
  /** 与四库 source 对应的规范化书名，也是写入 rulebooks 的值 */
  source: string;
  /** 展示名 */
  name: string;
  category: PublicationCategory;
  /** 所属规则系统（基础书有意义；拓展/模组归当前 5e） */
  system: GameSystem;
  /** 是否已开发（5R 暂未开发，不可选） */
  developed: boolean;
}

/** 5E 基础三宝书：基础系统「5E」展开为这三本，写入 rulebooks 持久化 */
export const BASE_5E_BOOKS = ['玩家手册 2014', '城主指南 2014', '怪物图鉴 2014'];

export interface BaseSystem {
  system: GameSystem;
  name: string;
  books: string[];
  developed: boolean;
}

/** 基础规则系统：只能在 5E / 5R 间二选一，默认 5E；5R 未开发 */
export const BASE_SYSTEMS: BaseSystem[] = [
  { system: '5e', name: 'D&D 5E', books: BASE_5E_BOOKS, developed: true },
  { system: '5r', name: 'D&D 5R', books: [], developed: false },
];

/** 已知出版物目录（结构化属性）。接入扩展书时在此加 expansion 条目。 */
export const PUBLICATION_CATALOG: Publication[] = [
  ...BASE_5E_BOOKS.map((b) => ({
    source: b,
    name: b,
    category: 'base' as const,
    system: '5e' as const,
    developed: true,
  })),
  { source: '塔莎的万事坩埚', name: '塔莎的万事坩埚', category: 'expansion', system: '5e', developed: true },
  { source: '凡达林的失落矿坑', name: '凡达林的失落矿坑', category: 'module', system: '5e', developed: true },
  { source: '盐沼幽魂', name: '盐沼幽魂', category: 'module', system: '5e', developed: true },
];

const CATALOG_BY_SOURCE = new Map(PUBLICATION_CATALOG.map((p) => [normalizeSource(p.source), p]));

/** 单个 source 的结构化属性；目录未收录的来源归为模组（当前动态新增来源只有模组）。 */
export function resolvePublication(source: string): Publication {
  const norm = normalizeSource(source);
  return (
    CATALOG_BY_SOURCE.get(norm) ?? {
      source: norm,
      name: norm,
      category: 'module',
      system: '5e',
      developed: true,
    }
  );
}

/** 系统已知出版物 = 目录 ∪ 四库 source，去重并带结构化分类（新模组来源自动归入模组）。 */
export function listPublicationCatalog(): Publication[] {
  const bySource = new Map<string, Publication>();
  for (const p of PUBLICATION_CATALOG) bySource.set(normalizeSource(p.source), p);
  const add = (source?: string) => {
    if (!source) return;
    const norm = normalizeSource(source);
    if (!norm || bySource.has(norm)) return;
    bySource.set(norm, resolvePublication(norm));
  };
  for (const it of equipmentStore.getAllRaw()) add(it.source);
  for (const it of spellStore.getAllRaw()) add(it.source);
  for (const it of optionStore.getAllRaw()) add(it.source);
  for (const it of npcTemplateStore.getAllRaw()) add(it.source);
  return [...bySource.values()];
}

/** 按结构化分类分组：基础为系统二选一，拓展/模组为出版物列表。 */
export function listPublicationsByCategory(): {
  base: BaseSystem[];
  expansion: Publication[];
  module: Publication[];
} {
  const all = listPublicationCatalog();
  return {
    base: BASE_SYSTEMS,
    expansion: all.filter((p) => p.category === 'expansion'),
    module: all.filter((p) => p.category === 'module'),
  };
}
