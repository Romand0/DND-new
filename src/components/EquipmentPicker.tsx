import { useState, useEffect, useMemo } from 'react';
import { X, Package, ScrollText, Minus, Plus } from 'lucide-react';
import type { EquipmentItem } from '@/types/equipment';
import type { Spell } from '@/types/spell';
import { equipmentStore } from '@/data/equipmentStore';
import {
  isScrollEquipmentItem,
  isSpellScrollTemplate,
  buildScrollFromTemplate,
} from '@/data/spellScrolls';
import { isMagicGenerator, GENERATOR_CARD_CLASS } from '@/data/magicGenerators';
import { stripRichSyntax } from '@/components/RichText';
import {
  type EquipmentFilters,
  emptyEquipmentFilters,
  isMagicItem,
  matchesEquipmentFilters,
  magicCategoryLabel,
  functionCategoryLabel,
  TAXONOMY_CATEGORY_ORDER,
} from '@/data/equipmentTaxonomy';
import EquipmentFilterBar from '@/components/EquipmentFilterBar';
import SpellPicker from '@/components/SpellPicker';

interface EquipmentPickerProps {
  /** quantity 仅对卷轴等可批量物化的虚拟条目有意义，缺省 1 */
  onSelect: (item: EquipmentItem, quantity?: number) => void;
  onClose: () => void;
  /** 可选：限制可选条目（如装备投送只允许真实装备库条目，排除生成器/卷轴），不影响筛选条选项 */
  filterSelectable?: (item: EquipmentItem) => boolean;
}

export default function EquipmentPicker({ onSelect, onClose, filterSelectable }: EquipmentPickerProps) {
  // 三层分类筛选（与装备库页同一口径），筛选条抽到 EquipmentFilterBar 与商店商品选择器共用
  const [filters, setFilters] = useState<EquipmentFilters>(() => emptyEquipmentFilters());
  const [equipments, setEquipments] = useState<EquipmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  // 卷轴选中后的数量确认（点击卷轴不立即加入，先选张数）
  const [scrollPick, setScrollPick] = useState<{ item: EquipmentItem; qty: number } | null>(null);
  const [scrollQtyDraft, setScrollQtyDraft] = useState('1');
  // 法术卷轴泛条目 → 生成器：先选法术再确定张数
  const [scrollTemplate, setScrollTemplate] = useState<EquipmentItem | null>(null);
  const [spellPickerOpen, setSpellPickerOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // 种子基线 + 云端覆盖/墓碑/自建：与装备库页同一数据源
    equipmentStore
      .fetchAll()
      .then((list) => {
        if (!cancelled) setEquipments([...list]);
      })
      .catch((e) => {
        console.error('装备选择器加载失败', e);
        if (!cancelled) setEquipments([...equipmentStore.getAll()]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  // 选定法术后，以泛条目为模板生成具体卷轴并进入张数确认
  const handleSpellChosen = (spell: Spell) => {
    const tpl = scrollTemplate;
    setSpellPickerOpen(false);
    setScrollTemplate(null);
    if (!tpl) return;
    setScrollPick({ item: buildScrollFromTemplate(tpl, spell), qty: 1 });
    setScrollQtyDraft('1');
  };

  const updateScrollQty = (qty: number) => {
    const safe = Math.max(1, qty);
    setScrollPick(p => (p ? { ...p, qty: safe } : p));
    setScrollQtyDraft(String(safe));
  };

  const filteredEquipments = useMemo(() => {
    const result = equipments.filter((item) =>
      matchesEquipmentFilters(item, filters) && (!filterSelectable || filterSelectable(item)),
    );

    // 排序：魔法泛条目生成器恒置顶；其余按跨域品类权重，同品类按 ID
    result.sort((a, b) => {
      const ag = isMagicGenerator(a) ? 0 : 1;
      const bg = isMagicGenerator(b) ? 0 : 1;
      if (ag !== bg) return ag - bg;

      const aLabel = isMagicItem(a) ? magicCategoryLabel(a) : functionCategoryLabel(a);
      const bLabel = isMagicItem(b) ? magicCategoryLabel(b) : functionCategoryLabel(b);
      const ai = TAXONOMY_CATEGORY_ORDER.indexOf(aLabel);
      const bi = TAXONOMY_CATEGORY_ORDER.indexOf(bLabel);
      const ar = ai < 0 ? TAXONOMY_CATEGORY_ORDER.length : ai;
      const br = bi < 0 ? TAXONOMY_CATEGORY_ORDER.length : bi;
      if (ar !== br) return ar - br;

      return a.id.localeCompare(b.id);
    });

    return result;
  }, [equipments, filters, filterSelectable]);

  const formatPrice = (item: EquipmentItem) => {
    return `${item.price.amount} ${item.price.unit}`;
  };

  return (
    <div className="fixed inset-0 bg-black/50 light:bg-black/35 flex items-center justify-center z-50 p-4">
      <div className="rounded-xl border w-full max-w-2xl max-h-[80vh] flex flex-col dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light">
        {/* 头部 */}
        <div className="flex items-center justify-between p-4 border-b dark:border-border-dark light:border-border-light">
          <h2 className="text-lg font-bold dark:text-text-dark light:text-text-light flex items-center gap-2">
            <Package className="w-5 h-5" />
            从装备库添加
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-white/10 dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 搜索和筛选（共用 EquipmentFilterBar） */}
        <div className="p-4 border-b dark:border-border-dark light:border-border-light space-y-3 max-h-[46vh] overflow-y-auto shrink-0">
          <EquipmentFilterBar filters={filters} onChange={setFilters} equipments={equipments} />
        </div>

        {/* 列表区：loading / 空 / 有数据 三者互斥 */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="text-sm dark:text-text-dark-muted light:text-text-light-muted mb-3">
            共 {filteredEquipments.length} 件装备
          </div>

          {scrollPick && (
            <div className="mb-3 rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-2">
              <div className="flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light">
                <ScrollText className="w-4 h-4 text-primary shrink-0" />
                <span className="font-medium truncate">{scrollPick.item.name}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">获得张数</span>
                <button
                  onClick={() => updateScrollQty(scrollPick.qty - 1)}
                  className="p-1 rounded border dark:border-border-dark light:border-border-light hover:bg-white/10 light:hover:bg-bg-light-3"
                ><Minus className="w-3.5 h-3.5" /></button>
                <input
                  type="number"
                  min={1}
                  value={scrollQtyDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setScrollQtyDraft(raw);
                    const n = parseInt(raw, 10);
                    if (Number.isFinite(n) && n >= 1) {
                      setScrollPick(p => (p ? { ...p, qty: n } : p));
                    }
                  }}
                  onBlur={() => {
                    const n = parseInt(scrollQtyDraft, 10);
                    const final = Number.isFinite(n) && n >= 1 ? n : 1;
                    setScrollQtyDraft(String(final));
                    setScrollPick(p => (p ? { ...p, qty: final } : p));
                  }}
                  className="w-16 px-2 py-1 text-sm text-center rounded border bg-transparent dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
                />
                <button
                  onClick={() => updateScrollQty(scrollPick.qty + 1)}
                  className="p-1 rounded border dark:border-border-dark light:border-border-light hover:bg-white/10 light:hover:bg-bg-light-3"
                ><Plus className="w-3.5 h-3.5" /></button>
                <button
                  onClick={() => {
                    const n = parseInt(scrollQtyDraft, 10);
                    const qty = Number.isFinite(n) && n >= 1 ? n : 1;
                    onSelect(scrollPick.item, qty);
                    setScrollPick(null);
                    setScrollQtyDraft('1');
                    onClose();
                  }}
                  className="ml-auto px-3 py-1 text-xs rounded-lg bg-primary text-white hover:bg-primary/90"
                >确认获得</button>
                <button
                  onClick={() => { setScrollPick(null); setScrollQtyDraft('1'); }}
                  className="px-3 py-1 text-xs rounded-lg border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
                >取消</button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="text-center py-8 dark:text-text-dark-muted light:text-text-light-muted">
              加载中...
            </div>
          ) : filteredEquipments.length === 0 ? (
            <div className="text-center py-8 dark:text-text-dark-muted light:text-text-light-muted">
              没有找到匹配的装备
            </div>
          ) : (
            <div className="grid gap-2">
              {filteredEquipments.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    if (isSpellScrollTemplate(item)) {
                      setScrollTemplate(item);
                      setSpellPickerOpen(true);
                      return;
                    }
                    if (isScrollEquipmentItem(item)) {
                      setScrollPick({ item, qty: 1 });
                      setScrollQtyDraft('1');
                      return;
                    }
                    onSelect(item);
                    onClose();
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition-colors group ${
                    isMagicGenerator(item)
                      ? GENERATOR_CARD_CLASS
                      : 'hover:border-primary dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-medium dark:text-text-dark light:text-text-light group-hover:text-primary transition-colors truncate">
                          {item.name}
                        </h3>
                        <span className="text-xs px-1.5 py-0.5 rounded dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark-muted light:text-text-light-muted">
                          {isMagicItem(item) ? magicCategoryLabel(item) : functionCategoryLabel(item)}
                        </span>
                        {isMagicGenerator(item) && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary text-white">魔法物品生成器</span>
                        )}
                        {item.subtype === '材料袋' && (
                          <span className="text-[10px] px-1 py-0.5 rounded bg-sky-500/10 text-sky-400">材料包</span>
                        )}
                        {item.subtype && ['奥术法器', '德鲁伊法器', '圣徽'].includes(item.subtype) && (
                          <span className="text-[10px] px-1 py-0.5 rounded bg-purple-500/10 text-purple-400">施法法器</span>
                        )}
                        {item.category === '工具' && item.subtype === '乐器' && (
                          <span className="text-[10px] px-1 py-0.5 rounded bg-purple-500/10 text-purple-400">施法法器·乐器</span>
                        )}
                        {item.rarity && (
                          <span className="text-[10px] px-1 py-0.5 rounded bg-amber-500/10 text-amber-400">{item.rarity}</span>
                        )}
                        {isScrollEquipmentItem(item) && !isMagicGenerator(item) && (
                          <span className="text-[10px] px-1 py-0.5 rounded bg-fuchsia-500/10 text-fuchsia-400">法术卷轴</span>
                        )}
                      </div>
                      <p className="text-xs mt-1 dark:text-text-dark-muted light:text-text-light-muted line-clamp-2">
                        {stripRichSyntax(item.description)}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-sm dark:text-text-dark light:text-text-light">
                        {formatPrice(item)}
                      </div>
                      <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                        {item.weight} 磅
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 法术卷轴生成器：先选法术，再回到本弹窗确认张数 */}
      <SpellPicker
        isOpen={spellPickerOpen}
        onClose={() => { setSpellPickerOpen(false); setScrollTemplate(null); }}
        onSelect={handleSpellChosen}
        selectedSpellIds={[]}
      />
    </div>
  );
}
