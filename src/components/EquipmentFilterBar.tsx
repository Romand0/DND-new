// 装备库三层分类筛选条（EquipmentPicker / ShopItemPicker 共用）
// 受控组件：不持有筛选状态，只渲染搜索 + 分类/子分类/稀有度/交易 pill 并回传新筛选对象。
// 选项一律从传入条目动态派生，与装备库页同一口径，避免各处硬编码分类漂移。
import { Search } from 'lucide-react';
import type { EquipmentItem } from '@/types/equipment';
import {
  type EquipmentFilters,
  MAGIC_KIND_OPTIONS,
  TRADE_OPTIONS,
  SUBCATEGORY_MAP,
  magicCategoryOptions,
  rarityOptions,
  functionCategoryOptions,
} from '@/data/equipmentTaxonomy';

interface Props {
  filters: EquipmentFilters;
  onChange: (next: EquipmentFilters) => void;
  equipments: EquipmentItem[];
}

export default function EquipmentFilterBar({ filters, onChange, equipments }: Props) {
  const patch = (partial: Partial<EquipmentFilters>) => onChange({ ...filters, ...partial });

  const toggleTag = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const magicCatOptions = magicCategoryOptions(equipments);
  const rarityOpts = rarityOptions(equipments);
  const funcOptions = functionCategoryOptions(equipments);

  const showMagicFilters = filters.magicKinds.length === 0 || filters.magicKinds.includes('魔法物品');
  const showNonMagicFilters = filters.magicKinds.length === 0 || filters.magicKinds.includes('非魔法物品');

  const pill = (active: boolean) =>
    `px-3 py-1 text-sm rounded-full transition-colors ${
      active
        ? 'bg-primary text-white'
        : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-white/10 light:hover:bg-bg-light-3'
    }`;

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 dark:text-text-dark-muted light:text-text-light-muted" />
        <input
          type="text"
          value={filters.search}
          onChange={(e) => patch({ search: e.target.value })}
          placeholder="搜索名称或描述..."
          className="w-full pl-10 pr-4 py-2 rounded-lg border bg-transparent outline-none dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
        />
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted w-8 shrink-0">类别</span>
        <button onClick={() => patch({ magicKinds: [] })} className={pill(filters.magicKinds.length === 0)}>全部</button>
        {MAGIC_KIND_OPTIONS.map((m) => (
          <button key={m} onClick={() => patch({ magicKinds: toggleTag(filters.magicKinds, m) })}
            className={pill(filters.magicKinds.includes(m))}>{m}</button>
        ))}
      </div>

      {showMagicFilters && (
        <>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted w-8 shrink-0">品类</span>
            <button onClick={() => patch({ magicCategory: '全部' })} className={pill(filters.magicCategory === '全部')}>全部</button>
            {magicCatOptions.map((c) => (
              <button key={c} onClick={() => patch({ magicCategory: filters.magicCategory === c ? '全部' : c })}
                className={pill(filters.magicCategory === c)}>{c}</button>
            ))}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted w-8 shrink-0">稀有</span>
            {rarityOpts.map((r) => (
              <button key={r} onClick={() => patch({ rarity: toggleTag(filters.rarity, r) })}
                className={pill(filters.rarity.includes(r))}>{r}</button>
            ))}
          </div>
        </>
      )}

      {showNonMagicFilters && (
        <>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted w-8 shrink-0">功能</span>
            <button onClick={() => patch({ functionCategory: '全部' })} className={pill(filters.functionCategory === '全部')}>全部</button>
            {funcOptions.map((c) => (
              <button key={c} onClick={() => {
                const next = filters.functionCategory === c ? '全部' : c;
                patch({ functionCategory: next, subcategories: [] });
              }}
                className={pill(filters.functionCategory === c)}>{c}</button>
            ))}
          </div>
          {filters.functionCategory !== '全部' && SUBCATEGORY_MAP[filters.functionCategory] && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted w-8 shrink-0">子类</span>
              {SUBCATEGORY_MAP[filters.functionCategory].map((s) => (
                <button key={s} onClick={() => patch({ subcategories: toggleTag(filters.subcategories, s) })}
                  className={pill(filters.subcategories.includes(s))}>{s}</button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted w-8 shrink-0">交易</span>
            {TRADE_OPTIONS.map((t) => (
              <button key={t} onClick={() => patch({ trade: toggleTag(filters.trade, t) })}
                className={pill(filters.trade.includes(t))}>{t}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
