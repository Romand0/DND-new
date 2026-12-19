// 宝藏编辑页
import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ChevronLeft, Plus, Trash2, Save, Package, Edit3 } from 'lucide-react';
import treasureStore from '@/data/treasureStore';
import { useGoBack } from '@/hooks/useGoBack';
import { extractBaseFields } from '@/data/equipmentFactory';
import EquipmentPicker from '@/components/EquipmentPicker';
import EquipmentEditor from '@/components/EquipmentEditor';
import { equipmentStore } from '@/data/equipmentStore';
import type { Treasure, TreasureItem, TreasureCurrency, TreasureExperiencePlan } from '@/types/treasure';
import type { Equipment } from '@/types/character';
import type { EquipmentItem } from '@/types/equipment';

export default function TreasureEdit() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const goBack = useGoBack('/inventory/treasures');
  const isNew = !id;

  const [title, setTitle] = useState('');
  const [currency, setCurrency] = useState<TreasureCurrency>({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 });
  const [items, setItems] = useState<TreasureItem[]>([]);
  const [experience, setExperience] = useState(0);
  const [experiencePlans, setExperiencePlans] = useState<TreasureExperiencePlan[]>([]);
  const [showEquipPicker, setShowEquipPicker] = useState(false);
  const [equipmentEditorOpen, setEquipmentEditorOpen] = useState(false);
  const [editingTreasureItem, setEditingTreasureItem] = useState<TreasureItem | null>(null);
  const [editorSeedItem, setEditorSeedItem] = useState<(EquipmentItem & { quantity?: number }) | undefined>(undefined);
  const [libraryEquipments, setLibraryEquipments] = useState<EquipmentItem[]>([]);

  // 加载已有宝藏
  useEffect(() => {
    if (!id) return;
    const t = treasureStore.get(id);
    if (!t) {
      navigate('/inventory/treasures');
      return;
    }
    setTitle(t.title);
    setCurrency({ ...t.currency });
    setItems(t.items.map(it => ({ ...it })));
    setExperience(t.experience ?? 0);
    setExperiencePlans((t.experiencePlans ?? []).map(p => ({ ...p })));
  }, [id, navigate]);

  const handleSave = () => {
    const normalizedPlans = experiencePlans.map((p, i) => ({
      ...p,
      name: p.name.trim() || `方案 ${i + 1}`,
      experience: Math.max(0, Math.floor(p.experience || 0)),
    }));
    if (isNew) {
      const t = treasureStore.create(title);
      treasureStore.update(t.id, { currency, items, experience, experiencePlans: normalizedPlans });
      navigate('/inventory/treasures');
    } else if (id) {
      treasureStore.update(id, { title, currency, items, experience, experiencePlans: normalizedPlans });
      navigate('/inventory/treasures');
    }
  };

  const addExperiencePlan = () => {
    setExperiencePlans(prev => [
      ...prev,
      {
        id: crypto.randomUUID(),
        name: `方案 ${prev.length + 1}`,
        experience,
      },
    ]);
  };

  const updateExperiencePlan = (
    planId: string,
    field: 'name' | 'experience',
    value: string | number,
  ) => {
    setExperiencePlans(prev =>
      prev.map(p => (p.id === planId ? { ...p, [field]: value } : p)),
    );
  };

  const removeExperiencePlan = (planId: string) => {
    setExperiencePlans(prev => prev.filter(p => p.id !== planId));
  };

  useEffect(() => {
    let cancelled = false;
    equipmentStore
      .fetchAll()
      .then(list => {
        if (!cancelled) setLibraryEquipments([...list]);
      })
      .catch(() => {
        if (!cancelled) setLibraryEquipments([...equipmentStore.getAll()]);
      });
    return () => { cancelled = true; };
  }, []);

  const closeEquipmentEditor = () => {
    setEquipmentEditorOpen(false);
    setEditingTreasureItem(null);
    setEditorSeedItem(undefined);
  };

  const addEquipment = (item: EquipmentItem, quantity?: number) => {
    const qty = quantity && quantity > 0 ? quantity : 1;
    setShowEquipPicker(false);
    setEditingTreasureItem(null);
    setEditorSeedItem({ ...item, quantity: qty });
    setEquipmentEditorOpen(true);
  };

  const addCustomItem = () => {
    setEditingTreasureItem(null);
    setEditorSeedItem(undefined);
    setEquipmentEditorOpen(true);
  };

  const editTreasureItem = (item: TreasureItem) => {
    const snapshot = item.equipmentSnapshot;
    const seed: EquipmentItem & { quantity?: number } = snapshot
      ? {
          ...extractBaseFields(snapshot),
          id: snapshot.id || item.id,
          isCustom: true,
          name: item.name || snapshot.name,
          category: snapshot.category || item.category || '杂物',
          subtype: snapshot.subtype || item.subCategory || '',
          weight: snapshot.weight ?? item.weight ?? 0,
          price: item.unitPrice
            ? { amount: item.unitPrice.amount, unit: item.unitPrice.unit }
            : (snapshot.price ?? { amount: 0, unit: 'gp' }),
          quantity: item.quantity,
        }
      : {
          id: item.id,
          name: item.name,
          category: item.category || '杂物',
          subtype: item.subCategory || '',
          weight: item.weight ?? 0,
          price: item.unitPrice
            ? { amount: item.unitPrice.amount, unit: item.unitPrice.unit }
            : { amount: 0, unit: 'gp' },
          description: '',
          properties: [],
          tags: [],
          isCustom: true,
          quantity: item.quantity,
        };
    setEditingTreasureItem(item);
    setEditorSeedItem(seed);
    setEquipmentEditorOpen(true);
  };

  const removeItem = (itemId: string) => {
    setItems(prev => prev.filter(it => it.id !== itemId));
  };

  const handleEquipmentEditorSave = (equipment: EquipmentItem & { quantity?: number }) => {
    const qty = Math.max(1, Math.floor(equipment.quantity ?? editingTreasureItem?.quantity ?? 1));
    const snapshot: Equipment = {
      id: equipment.id,
      quantity: qty,
      ...extractBaseFields(equipment),
    };
    const nextItem: TreasureItem = {
      id: editingTreasureItem?.id ?? crypto.randomUUID(),
      name: equipment.name.trim() || editingTreasureItem?.name || '未命名物品',
      quantity: qty,
      unitPrice: equipment.price?.amount
        ? { amount: equipment.price.amount, unit: equipment.price.unit }
        : undefined,
      category: equipment.category || undefined,
      subCategory: equipment.subtype?.trim() || undefined,
      weight: equipment.weight,
      equipmentSnapshot: snapshot,
    };
    if (editingTreasureItem) {
      setItems(prev => prev.map(it => it.id === editingTreasureItem.id ? nextItem : it));
    } else {
      setItems(prev => [...prev, nextItem]);
    }
    closeEquipmentEditor();
  };

  const handleEquipmentEditorDelete = () => {
    if (!editingTreasureItem) return;
    removeItem(editingTreasureItem.id);
    closeEquipmentEditor();
  };

  const updateItemQty = (itemId: string, qty: number) => {
    setItems(prev => prev.map(it => it.id === itemId ? { ...it, quantity: Math.max(1, qty) } : it));
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* 顶栏 */}
      <div className="flex items-center gap-4">
        <button
          onClick={goBack}
          className="p-2 rounded-lg hover:bg-white/10 dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h1 className="text-2xl font-bold dark:text-text-dark light:text-text-light">
          {isNew ? '创建宝藏' : '编辑宝藏'}
        </h1>
        <button
          onClick={handleSave}
          className="ml-auto px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors flex items-center gap-2"
        >
          <Save className="w-4 h-4" />
          保存
        </button>
      </div>

      {/* 标题 */}
      <div>
        <label className="block text-sm font-medium dark:text-text-dark light:text-text-light mb-1.5">
          标题
        </label>
        <input
          type="text"
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="输入宝藏名称..."
          className="w-full px-4 py-2 rounded-lg border bg-transparent outline-none dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
        />
      </div>

      {/* 钱币 */}
      <div>
        <label className="block text-sm font-medium dark:text-text-dark light:text-text-light mb-1.5">
          钱币
        </label>
        <div className="grid grid-cols-4 gap-2">
          {(['pp', 'gp', 'sp', 'cp'] as const).map(type => (
            <div key={type} className="flex items-center gap-2">
              <span className="text-xs font-medium dark:text-text-dark light:text-text-light w-6">{type}</span>
              <NumberInput
                value={currency[type]}
                onCommit={v => setCurrency(prev => ({ ...prev, [type]: v ?? 0 }))}
                min={0}
                fallback={0}
                className="w-full px-2 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
              />
            </div>
          ))}
        </div>
      </div>

      {/* 经验值 */}
      <div>
        <label className="block text-sm font-medium dark:text-text-dark light:text-text-light mb-1.5">
          经验值（默认）
        </label>
        <div className="flex items-center gap-2">
          <NumberInput
            value={experience}
            onCommit={v => setExperience(v ?? 0)}
            min={0}
            fallback={0}
            className="w-full px-3 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
          />
        </div>

        {/* 可选经验方案 */}
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted">
              可选方案（分配时可选择覆盖默认经验值）
            </span>
            <button
              type="button"
              onClick={addExperiencePlan}
              className="px-2.5 py-1 rounded-lg bg-accent/10 text-accent text-xs font-medium hover:bg-accent/20 transition-colors flex items-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              添加方案
            </button>
          </div>
          {experiencePlans.length === 0 ? (
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted py-1">
              暂无方案，例如玩家选择不同导致经验总额变化时可添加
            </div>
          ) : (
            experiencePlans.map((plan, idx) => (
              <div key={plan.id} className="flex items-center gap-2">
                <input
                  type="text"
                  value={plan.name}
                  onChange={e => updateExperiencePlan(plan.id, 'name', e.target.value)}
                  placeholder={`方案 ${idx + 1} 名称`}
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                />
                <NumberInput
                  value={plan.experience}
                  onCommit={v => updateExperiencePlan(plan.id, 'experience', v ?? 0)}
                  min={0}
                  fallback={0}
                  className="w-24 shrink-0 px-2 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                />
                <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">XP</span>
                <button
                  type="button"
                  onClick={() => removeExperiencePlan(plan.id)}
                  className="p-1.5 rounded hover:bg-danger/10 text-danger transition-colors shrink-0"
                  title="删除方案"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* 物品列表 */}
      <div>
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <label className="text-sm font-medium dark:text-text-dark light:text-text-light">
            物品 ({items.length})
          </label>
          <div className="flex gap-2">
            <button
              onClick={() => setShowEquipPicker(true)}
              className="px-3 py-1.5 rounded-lg bg-accent/10 text-accent text-xs font-medium hover:bg-accent/20 transition-colors flex items-center gap-1"
            >
              <Package className="w-3.5 h-3.5" />
              从装备库添加
            </button>
          </div>
        </div>

        {/* 自定义物品添加 */}
        <div className="mb-3">
          <button
            onClick={addCustomItem}
            className="w-full py-2 rounded-lg border border-dashed dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted text-sm hover:border-primary hover:text-primary transition-colors"
          >
            <Plus className="w-4 h-4 inline mr-1" />
            添加自定义物品
          </button>
        </div>

        {/* 物品卡片 */}
        {items.length === 0 ? (
          <div className="text-center py-6 text-sm dark:text-text-dark-muted light:text-text-light-muted border border-dashed rounded-lg dark:border-border-dark light:border-border-light">
            暂无物品
          </div>
        ) : (
          <div className="space-y-2">
            {items.map(it => (
                <div
                  key={it.id}
                  className="rounded-lg border dark:border-border-dark light:border-border-light overflow-hidden"
                >
                  <div className="flex items-center gap-3 p-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium dark:text-text-dark light:text-text-light flex items-center gap-1.5">
                        <span className="truncate">{it.name}</span>
                      </div>
                      <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted mt-0.5 flex flex-wrap gap-x-2">
                        {it.category && <span>{it.category}</span>}
                        {it.subCategory && <span>· {it.subCategory}</span>}
                        {it.unitPrice !== undefined && <span>· {it.unitPrice.amount}{it.unitPrice.unit}</span>}
                        {it.weight !== undefined && <span>· {it.weight}lb</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">x</span>
                      <NumberInput
                        value={it.quantity}
                        onCommit={v => updateItemQty(it.id, v ?? 1)}
                        min={1}
                        fallback={1}
                        className="w-14 px-1 py-0.5 rounded border bg-transparent outline-none text-sm text-center dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                      />
                    </div>
                    <button
                      onClick={() => editTreasureItem(it)}
                      className="p-1.5 rounded hover:bg-accent/10 text-accent transition-colors shrink-0"
                      title="编辑属性"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => removeItem(it.id)}
                      className="p-1.5 rounded hover:bg-danger/10 text-danger transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
            ))}
          </div>
        )}
      </div>

      {/* 装备库选择弹窗（D1 系统装备库） */}
      {showEquipPicker && (
        <EquipmentPicker
          onSelect={addEquipment}
          onClose={() => setShowEquipPicker(false)}
        />
      )}

      {/* 物品编辑器：从装备库添加、就地创建、编辑已有物品统一复用 EquipmentEditor */}
      {equipmentEditorOpen && (
        <EquipmentEditor
          item={editorSeedItem}
          libraryEquipments={libraryEquipments}
          showQuantity
          showPackSize
          onSave={handleEquipmentEditorSave}
          onDelete={editingTreasureItem ? handleEquipmentEditorDelete : undefined}
          onClose={closeEquipmentEditor}
        />
      )}
    </div>
  );
}

interface NumberInputProps {
  value: number | undefined;
  onCommit: (value: number | undefined) => void;
  min?: number;
  max?: number;
  fallback?: number;
  integer?: boolean;
  allowEmpty?: boolean;
  step?: number | string;
  placeholder?: string;
  className: string;
}

// 受控数字输入：输入期间保留原始字符串（允许清空/小数中间态），失焦时再补全或规范化
function NumberInput({
  value,
  onCommit,
  min,
  max,
  fallback = 0,
  integer = true,
  allowEmpty = false,
  step,
  placeholder,
  className,
}: NumberInputProps) {
  const format = (v: number | undefined) => (v === undefined ? '' : String(v));
  const [draft, setDraft] = useState(format(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(format(value));
  }, [value]);

  const clamp = (n: number) => {
    let next = n;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    return next;
  };

  const parseDraft = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.') return null;
    const n = integer ? parseInt(trimmed, 10) : parseFloat(trimmed);
    if (Number.isNaN(n)) return null;
    return clamp(n);
  };

  const handleChange = (raw: string) => {
    setDraft(raw);
    if (allowEmpty && raw.trim() === '') {
      onCommit(undefined);
      return;
    }
    const parsed = parseDraft(raw);
    if (parsed !== null) onCommit(parsed);
  };

  const handleBlur = () => {
    focusedRef.current = false;
    const parsed = parseDraft(draft);
    if (parsed === null) {
      if (allowEmpty) {
        setDraft('');
        onCommit(undefined);
      } else {
        const filled = clamp(fallback);
        setDraft(String(filled));
        onCommit(filled);
      }
      return;
    }
    setDraft(String(parsed));
    onCommit(parsed);
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      placeholder={placeholder}
      onFocus={() => { focusedRef.current = true; }}
      onChange={e => handleChange(e.target.value)}
      onBlur={handleBlur}
      className={className}
    />
  );
}
