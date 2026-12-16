// 商店商品选择器（多选）：复用 EquipmentFilterBar 的三层筛选，支持「全选当前筛选结果」
// 按分类/子分类批量加入（如选中全部冒险物品，或武器+护甲组成铁匠铺），也可单条点选。
// 仅提供装备库实条目（排除法术卷轴泛条目/生成器等无法用 equipmentId 落库的虚拟条目）。
import { useEffect, useMemo, useState } from 'react';
import { X, Package, CheckSquare, Square, Check } from 'lucide-react';
import type { EquipmentItem } from '@/types/equipment';
import { equipmentStore } from '@/data/equipmentStore';
import {
  type EquipmentFilters,
  emptyEquipmentFilters,
  matchesEquipmentFilters,
  isMagicItem,
  magicCategoryLabel,
  functionCategoryLabel,
  TAXONOMY_CATEGORY_ORDER,
} from '@/data/equipmentTaxonomy';
import { isScrollEquipmentItem, isSpellScrollTemplate } from '@/data/spellScrolls';
import { isMagicGenerator } from '@/data/magicGenerators';
import EquipmentFilterBar from '@/components/EquipmentFilterBar';

interface Props {
  /** 已在商店草稿中的 equipmentId，避免重复加入 */
  excludeIds: string[];
  onConfirm: (items: EquipmentItem[]) => void;
  onClose: () => void;
}

/** 过滤掉无法用 equipmentId 在服务端载入的虚拟条目（卷轴泛条目、卷轴、生成器） */
function isShopSelectable(item: EquipmentItem): boolean {
  if (isMagicGenerator(item)) return false;
  if (isSpellScrollTemplate(item)) return false;
  if (isScrollEquipmentItem(item)) return false;
  return true;
}

export default function ShopItemPicker({ excludeIds, onConfirm, onClose }: Props) {
  const [filters, setFilters] = useState<EquipmentFilters>(() => emptyEquipmentFilters());
  const [equipments, setEquipments] = useState<EquipmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const exclude = useMemo(() => new Set(excludeIds), [excludeIds]);

  useEffect(() => {
    let cancelled = false;
    equipmentStore
      .fetchAll()
      .then((list) => { if (!cancelled) setEquipments([...list]); })
      .catch(() => { if (!cancelled) setEquipments([...equipmentStore.getAll()]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const pool = useMemo(() => equipments.filter(isShopSelectable), [equipments]);

  const filtered = useMemo(() => {
    const result = pool.filter((item) => matchesEquipmentFilters(item, filters));
    result.sort((a, b) => {
      const aLabel = isMagicItem(a) ? magicCategoryLabel(a) : functionCategoryLabel(a);
      const bLabel = isMagicItem(b) ? magicCategoryLabel(b) : functionCategoryLabel(b);
      const ai = TAXONOMY_CATEGORY_ORDER.indexOf(aLabel);
      const bi = TAXONOMY_CATEGORY_ORDER.indexOf(bLabel);
      const ar = ai < 0 ? TAXONOMY_CATEGORY_ORDER.length : ai;
      const br = bi < 0 ? TAXONOMY_CATEGORY_ORDER.length : bi;
      if (ar !== br) return ar - br;
      return a.name.localeCompare(b.name, 'zh-Hans-CN');
    });
    return result;
  }, [pool, filters]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const addAllFiltered = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const it of filtered) if (!exclude.has(it.id)) next.add(it.id);
      return next;
    });
  };

  const clearSelected = () => setSelected(new Set());

  const confirm = () => {
    const picked = pool.filter((it) => selected.has(it.id) && !exclude.has(it.id));
    onConfirm(picked);
    onClose();
  };

  const selectedCount = [...selected].filter((id) => !exclude.has(id)).length;

  return (
    <div className="fixed inset-0 bg-black/50 light:bg-black/35 flex items-center justify-center z-50 p-4">
      <div className="rounded-xl border w-full max-w-2xl max-h-[85vh] flex flex-col dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light">
        <div className="flex items-center justify-between p-4 border-b dark:border-border-dark light:border-border-light">
          <h2 className="text-lg font-bold dark:text-text-dark light:text-text-light flex items-center gap-2">
            <Package className="w-5 h-5" />
            从装备库挑选商品
          </h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-white/10 dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b dark:border-border-dark light:border-border-light max-h-[40vh] overflow-y-auto shrink-0">
          <EquipmentFilterBar filters={filters} onChange={setFilters} equipments={pool} />
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-2 border-b text-xs dark:border-border-dark light:border-border-light">
          <span className="dark:text-text-dark-muted light:text-text-light-muted">
            筛选命中 {filtered.length} 件 · 已选 {selectedCount} 件
          </span>
          <div className="flex items-center gap-2">
            <button onClick={addAllFiltered} className="px-2 py-1 rounded-lg bg-primary/15 text-primary hover:bg-primary/25 transition-colors">
              全选筛选结果
            </button>
            <button onClick={clearSelected} className="px-2 py-1 rounded-lg border dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:text-primary transition-colors">
              清空已选
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {loading ? (
            <div className="text-center py-8 dark:text-text-dark-muted light:text-text-light-muted">加载中...</div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-8 dark:text-text-dark-muted light:text-text-light-muted">没有找到匹配的装备</div>
          ) : (
            <div className="grid gap-1.5">
              {filtered.map((item) => {
                const isExcluded = exclude.has(item.id);
                const checked = selected.has(item.id) && !isExcluded;
                const Icon = checked ? CheckSquare : Square;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isExcluded}
                    onClick={() => toggle(item.id)}
                    className={`flex items-center gap-2 w-full text-left p-2 rounded-lg border transition-colors ${
                      isExcluded
                        ? 'opacity-45 cursor-not-allowed dark:border-border-dark light:border-border-light'
                        : checked
                          ? 'border-primary/60 bg-primary/10'
                          : 'hover:border-primary dark:border-border-dark light:border-border-light'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${checked ? 'text-primary' : 'dark:text-text-dark-muted light:text-text-light-muted'}`} />
                    <span className="min-w-0 flex-1 truncate text-sm dark:text-text-dark light:text-text-light">
                      {item.name}
                    </span>
                    <span className="shrink-0 text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                      {isMagicItem(item) ? magicCategoryLabel(item) : functionCategoryLabel(item)}
                    </span>
                    <span className="shrink-0 text-xs font-mono text-primary">{item.price.amount} {item.price.unit}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 p-3 border-t dark:border-border-dark light:border-border-light">
          <button onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light">
            取消
          </button>
          <button
            onClick={confirm}
            disabled={selectedCount === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-sm transition-colors hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Check className="w-4 h-4" />
            加入商店（{selectedCount}）
          </button>
        </div>
      </div>
    </div>
  );
}
