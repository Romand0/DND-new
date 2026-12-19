// 宝藏编辑页
import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ChevronLeft, Plus, Trash2, Save, Package, Edit3 } from 'lucide-react';
import treasureStore from '@/data/treasureStore';
import { useGoBack } from '@/hooks/useGoBack';
import { extractBaseFields } from '@/data/equipmentFactory';
import EquipmentPicker from '@/components/EquipmentPicker';
import type { Treasure, TreasureItem, TreasurePriceUnit, TreasureCurrency, TreasureExperiencePlan } from '@/types/treasure';
import type { EquipmentItem } from '@/types/equipment';

const PRICE_UNITS: TreasurePriceUnit[] = ['pp', 'gp', 'ep', 'sp', 'cp'];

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
  // 自定义物品表单状态
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customQty, setCustomQty] = useState(1);
  const [customCategory, setCustomCategory] = useState('杂物');
  const [customSubCategory, setCustomSubCategory] = useState('');
  const [customUnitPrice, setCustomUnitPrice] = useState<number | undefined>(undefined);
  const [customUnitPriceUnit, setCustomUnitPriceUnit] = useState<TreasurePriceUnit>('cp');
  const [customWeight, setCustomWeight] = useState<number | undefined>(undefined);
  // 物品编辑状态
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());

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
    if (!editingItemId) return;
    itemRefs.current.get(editingItemId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [editingItemId]);

  const addEquipment = (item: EquipmentItem, quantity?: number) => {
    const qty = quantity && quantity > 0 ? quantity : 1;
    const newItem: TreasureItem = {
      id: crypto.randomUUID(),
      name: item.name,
      quantity: qty,
      // 装备库条目自带定价（卷轴按 2024 DMG 环级价目），带入宝藏后仍可手动改写
      unitPrice: item.price?.amount ? { amount: item.price.amount, unit: item.price.unit } : undefined,
      category: item.category,
      subCategory: item.subtype || undefined,
      weight: item.weight,
      equipmentSnapshot: { id: item.id, quantity: qty, ...extractBaseFields(item) },
    };
    setItems(prev => [...prev, newItem]);
    setEditingItemId(newItem.id);
    setShowEquipPicker(false);
  };

  const addCustomItem = () => {
    if (!customName.trim()) return;
    const newItem: TreasureItem = {
      id: crypto.randomUUID(),
      name: customName.trim(),
      quantity: Math.max(1, customQty),
      category: customCategory || '杂物',
      subCategory: customSubCategory.trim() || undefined,
      unitPrice: customUnitPrice !== undefined
        ? { amount: customUnitPrice, unit: customUnitPriceUnit }
        : undefined,
      weight: customWeight,
    };
    setItems(prev => [...prev, newItem]);
    // 重置表单
    setCustomName('');
    setCustomQty(1);
    setCustomCategory('杂物');
    setCustomSubCategory('');
    setCustomUnitPrice(undefined);
    setCustomUnitPriceUnit('cp');
    setCustomWeight(undefined);
    setShowCustomForm(false);
  };

  const updateItemField = (itemId: string, field: keyof TreasureItem, value: unknown) => {
    setItems(prev => prev.map(it => it.id === itemId ? { ...it, [field]: value } : it));
  };

  const removeItem = (itemId: string) => {
    setItems(prev => prev.filter(it => it.id !== itemId));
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
          {!showCustomForm ? (
            <button
              onClick={() => setShowCustomForm(true)}
              className="w-full py-2 rounded-lg border border-dashed dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted text-sm hover:border-primary hover:text-primary transition-colors"
            >
              <Plus className="w-4 h-4 inline mr-1" />
              添加自定义物品
            </button>
          ) : (
            <div className="space-y-2 p-3 rounded-lg border dark:border-border-dark light:border-border-light">
              {/* 名称 + 数量 */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customName}
                  onChange={e => setCustomName(e.target.value)}
                  placeholder="物品名称 *"
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                />
                <NumberInput
                  value={customQty}
                  onCommit={v => setCustomQty(v ?? 1)}
                  min={1}
                  fallback={1}
                  className="w-20 shrink-0 px-2 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                />
              </div>
              {/* 分类 + 子分类 */}
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={customCategory}
                  onChange={e => setCustomCategory(e.target.value)}
                  className="sm:flex-1 px-3 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                >
                  <option value="武器">武器</option>
                  <option value="护甲">护甲</option>
                  <option value="法器">法器</option>
                  <option value="工具">工具</option>
                  <option value="药水">药水</option>
                  <option value="杂物">杂物</option>
                </select>
                <input
                  type="text"
                  value={customSubCategory}
                  onChange={e => setCustomSubCategory(e.target.value)}
                  placeholder="子分类（可选）"
                  className="sm:flex-1 px-3 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                />
              </div>
              {/* 单价 + 重量 */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="sm:flex-1 flex items-center gap-1 min-w-0">
                  <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">单价</span>
                  <NumberInput
                    value={customUnitPrice}
                    onCommit={setCustomUnitPrice}
                    min={0}
                    integer={false}
                    allowEmpty
                    placeholder="金额"
                    className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                  />
                  <select
                    value={customUnitPriceUnit}
                    onChange={e => setCustomUnitPriceUnit(e.target.value as TreasurePriceUnit)}
                    className="shrink-0 px-1.5 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                  >
                    {PRICE_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
                <WeightInput
                  initial={customWeight}
                  onCommit={w => setCustomWeight(w)}
                />
              </div>
              {/* 按钮 */}
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => setShowCustomForm(false)}
                  className="flex-1 py-1.5 rounded-lg border dark:border-border-dark light:border-border-light text-sm dark:text-text-dark light:text-text-light hover:bg-white/5 transition-colors light:hover:bg-bg-light-3"
                >
                  取消
                </button>
                <button
                  onClick={addCustomItem}
                  disabled={!customName.trim()}
                  className="flex-1 py-1.5 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-40"
                >
                  添加
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 物品卡片 */}
        {items.length === 0 ? (
          <div className="text-center py-6 text-sm dark:text-text-dark-muted light:text-text-light-muted border border-dashed rounded-lg dark:border-border-dark light:border-border-light">
            暂无物品
          </div>
        ) : (
          <div className="space-y-2">
            {items.map(it => {
              const isEditing = editingItemId === it.id;
              return (
                <div
                  key={it.id}
                  ref={el => {
                    if (el) itemRefs.current.set(it.id, el);
                    else itemRefs.current.delete(it.id);
                  }}
                  className="rounded-lg border dark:border-border-dark light:border-border-light overflow-hidden"
                >
                  <div className="flex items-center gap-3 p-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium dark:text-text-dark light:text-text-light flex items-center gap-1.5">
                        <span className="truncate">{it.name}</span>
                        {it.equipmentSnapshot && (
                          <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">
                            (装备库)
                          </span>
                        )}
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
                      onClick={() => setEditingItemId(it.id)}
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
                  {/* 展开编辑面板 */}
                  {isEditing && (
                    <div className="px-3 pb-3 space-y-2 border-t dark:border-border-dark light:border-border-light">
                      <div className="flex flex-col sm:flex-row gap-2 pt-2">
                        <select
                          value={it.category || '杂物'}
                          onChange={e => updateItemField(it.id, 'category', e.target.value)}
                          className="sm:flex-1 px-2 py-1 rounded border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                        >
                          <option value="武器">武器</option>
                          <option value="护甲">护甲</option>
                          <option value="法器">法器</option>
                          <option value="工具">工具</option>
                          <option value="药水">药水</option>
                          <option value="杂物">杂物</option>
                        </select>
                        <input
                          type="text"
                          value={it.subCategory || ''}
                          onChange={e => updateItemField(it.id, 'subCategory', e.target.value || undefined)}
                          placeholder="子分类"
                          className="sm:flex-1 px-2 py-1 rounded border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                        />
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="sm:flex-1 flex items-center gap-1 min-w-0">
                          <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">单价</span>
                          <NumberInput
                            value={it.unitPrice?.amount}
                            onCommit={amount =>
                              updateItemField(
                                it.id,
                                'unitPrice',
                                amount === undefined
                                  ? undefined
                                  : { amount, unit: it.unitPrice?.unit ?? 'cp' },
                              )
                            }
                            min={0}
                            integer={false}
                            allowEmpty
                            placeholder="金额"
                            className="flex-1 min-w-0 px-2 py-1 rounded border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                          />
                          <select
                            value={it.unitPrice?.unit ?? 'cp'}
                            onChange={e => updateItemField(it.id, 'unitPrice', { amount: it.unitPrice?.amount ?? 0, unit: e.target.value as TreasurePriceUnit })}
                            className="shrink-0 px-1 py-1 rounded border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
                          >
                            {PRICE_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                          </select>
                        </div>
                        <WeightInput
                          initial={it.weight}
                          onCommit={w => updateItemField(it.id, 'weight', w)}
                          compact
                        />
                      </div>
                      <button
                        onClick={() => setEditingItemId(null)}
                        className="w-full py-1.5 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-1"
                      >
                        <Save className="w-3.5 h-3.5" />
                        保存
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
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
    </div>
  );
}

interface WeightInputProps {
  initial: number | undefined;
  onCommit: (w: number) => void;
  compact?: boolean;
}

// 重量输入框：编辑中（光标闪烁）可任意值（包括空），失焦时空值自动补 0
function WeightInput({ initial, onCommit, compact = false }: WeightInputProps) {
  const inputClass = compact
    ? 'flex-1 min-w-0 px-2 py-1 rounded border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary'
    : 'flex-1 min-w-0 px-2 py-1.5 rounded-lg border bg-transparent outline-none text-sm dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary';

  return (
    <div className="sm:flex-1 flex items-center gap-1 min-w-0">
      <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">重量</span>
      <NumberInput
        value={initial}
        onCommit={w => onCommit(w ?? 0)}
        min={0}
        fallback={0}
        integer={false}
        step="0.1"
        placeholder="磅"
        className={inputClass}
      />
      <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">lb</span>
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
