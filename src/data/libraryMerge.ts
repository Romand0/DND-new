// 种子 ∪ 云端 合并层（纯函数，无副作用）。
// 合并规则（D&D 图鉴三库通用）：
//   1. 以种子为底（索引键 id）
//   2. cloud 行按 seedId ?? id 匹配种子：覆盖行替换字段，墓碑行（deleted）剔除种子
//   3. 自建条目（seedId 空且 id 不在种子集）直接并入
// 与团组/网络解耦，便于单测与复用。

export interface Mergeable {
  id: string;
  /** 种子稳定业务键：怪物图鉴种子 id 是随机 uuid，模板 slug 存在 templateId */
  templateId?: string | null;
  seedId?: string | null;
  deleted?: boolean;
  campaignId?: string | null;
}

export interface MergeResult<T> {
  items: T[];
  /** 纯种子 id 集合（无云端覆盖行）——UI 据此隐藏编辑删除入口 */
  seedIdSet: Set<string>;
  /** 被云端覆盖行命中的种子 id 集合——UI 据此恢复可编辑（编辑的是覆盖行） */
  cloudSeedIds: Set<string>;
}

/**
 * @param seeds 静态种子（基线，按 id 索引）
 * @param cloud 云端私有/覆盖/墓碑/自建行
 */
export function mergeBaseline<T extends Mergeable>(seeds: T[], cloud: T[]): MergeResult<T> {
  const seedIndex = new Map<string, T>();
  for (const s of seeds) seedIndex.set(s.id, s);

  // 云端行按「它指回的种子 id」分组：seedId 优先，自建行用自己的 id
  const overlayBySeed = new Map<string, T>();
  const tombstoned = new Set<string>();
  const extra: T[] = [];
  const extraKeys = new Set<string>();

  for (const row of cloud) {
    // 匹配键：覆盖行 seedId 指回种子；怪物种子的 id 已对齐为 templateId，云端旧快照行
    // 只带原始 uuid id + templateId slug，必须用 templateId 才能命中（否则会当自建行重复并入，
    // 表现为图鉴条数翻倍，如 421 → 842）；其余库缺 templateId 时退化为自身 id
    const target = row.seedId ?? row.templateId ?? row.id;
    const hitsSeed = seedIndex.has(target);
    if (row.deleted === true) {
      if (hitsSeed) tombstoned.add(target);
      // 自建条目的墓碑行：无种子可删，直接忽略
      continue;
    }
    if (row.seedId && hitsSeed) {
      // 显式覆盖行（seedId 指回种子，图鉴编辑种子时 saveItem 生成）：云端赢
      overlayBySeed.set(target, row);
    } else if (!row.seedId && hitsSeed) {
      // 旧出版物整库回流行（无 seedId、id/templateId 命中种子）：种子赢。
      // 仓库种子是唯一事实源（带 level/system/role 标注 + 清洗文本），这类行是早期
      // 导入快照残留（旧描述/无标注/脏文本），展示与刷新一律以种子为准；
      // 用户对种子的合法修改只会以带 seedId 的覆盖行形式存在
    } else if (row.campaignId) {
      // 自建条目：团组私有（campaignId 非空）。真源自建行一定有归属团组。
      // 按 id/templateId 去重：旧快照残留可能让同一模板出现多行
      const dedupeKey = row.templateId ?? row.id;
      if (!extraKeys.has(dedupeKey)) {
        extraKeys.add(dedupeKey);
        extra.push(row);
      }
    }
    // 无 seedId + campaignId 空 + id 不命中种子 = 旧出版物残留行（种子已不收录，如已修复的
    // 脏数据）。丢弃，避免旧行回流覆盖新种子或产生幽灵条目。
  }

  const items: T[] = [];
  const seedIdSet = new Set<string>();
  const cloudSeedIds = new Set<string>();

  for (const s of seeds) {
    if (tombstoned.has(s.id)) continue;
    const overlay = overlayBySeed.get(s.id);
    if (overlay) {
      // 覆盖行的字段优先，但保留种子 id 与展示顺序（覆盖行 id 是 overlay id）
      items.push({ ...s, ...overlay, id: s.id });
      cloudSeedIds.add(s.id);
    } else {
      items.push(s);
      seedIdSet.add(s.id);
    }
  }

  // 自建条目并入（id 必不在种子集，走 extra 的行不会有种子冲突）
  for (const row of extra) {
    items.push(row);
  }

  return { items, seedIdSet, cloudSeedIds };
}

/** 纯种子（无覆盖行）不可编辑；有覆盖行的种子与自建条目可编辑 */
export function isSeedEditable(
  id: string,
  seedIdSet: Set<string>,
  cloudSeedIds: Set<string>
): boolean {
  if (!seedIdSet.has(id)) return true;
  return cloudSeedIds.has(id);
}

/** 内容身份键：规范化英文名（退化中文名），用于跨书重印去重。 */
export function contentIdentity(item: { nameEn?: string | null; name?: string | null }): string {
  const raw = (item.nameEn && String(item.nameEn).trim()) || item.name || '';
  return raw
    .toString()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，、]/g, ',');
}

// 重印折叠时优先保留核心规则书措辞（三宝书在前，模组书重印在后）
const CORE_SOURCES = new Set(['玩家手册 2014', '城主指南 2014', '怪物图鉴 2014']);

/**
 * 展示层内容去重：同一内容身份（nameEn）跨书折叠为一条，优先核心规则书。
 * 仅用于列表/选取视图——getById 仍读未去重全量，保证角色卡引用完整。
 */
export function dedupeByContentIdentity<T extends { name?: string | null; nameEn?: string | null; source?: string | null }>(
  items: T[]
): T[] {
  const keys = items.map((it, i) => contentIdentity(it) || `\u0000${i}`);
  const rank = (it: T) => (CORE_SOURCES.has(String(it.source ?? '')) ? 0 : 1);
  const best = new Map<string, number>();
  items.forEach((it, i) => {
    const key = keys[i];
    const prev = best.get(key);
    if (prev === undefined) { best.set(key, i); return; }
    if (rank(it) < rank(items[prev])) best.set(key, i);
  });
  return items.filter((_, i) => best.get(keys[i]) === i);
}
