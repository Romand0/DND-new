// DM 商店管理：从装备库挑选商品并逐件定价组装商店，保存为草稿后可开放/关闭。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, ShoppingBag, Lock, Unlock, Send } from 'lucide-react';
import type { EquipmentItem } from '@/types/equipment';
import type { Shop, ShopPrice } from '@/types/shop';
import { equipmentStore } from '@/data/equipmentStore';
import * as api from '@/lib/api';

const PRICE_UNITS: ShopPrice['unit'][] = ['cp', 'sp', 'ep', 'gp', 'pp'];

interface DraftItem {
  equipmentId: string;
  name: string;
  amountText: string;
  unit: ShopPrice['unit'];
}

interface Props {
  onNotice?: (message: string) => void;
}

export default function ShopComposer({ onNotice }: Props) {
  const [equipments, setEquipments] = useState<EquipmentItem[]>(() => equipmentStore.getAll());
  const [shops, setShops] = useState<Shop[]>([]);
  const [title, setTitle] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<DraftItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadShops = useCallback(() => {
    api.fetchShops<Shop[]>(true).then(list => setShops(Array.isArray(list) ? list : [])).catch(() => setShops([]));
  }, []);

  useEffect(() => {
    let active = true;
    equipmentStore.fetchAll()
      .then(list => { if (active) setEquipments(list); })
      .catch(() => { /* 保持本地种子 */ });
    loadShops();
    return equipmentStore.subscribe(() => setEquipments(equipmentStore.getAll()));
  }, [loadShops]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? equipments.filter(e => e.name.toLowerCase().includes(q) || (e.nameEn || '').toLowerCase().includes(q)) : equipments;
    return list.slice(0, 40);
  }, [equipments, search]);

  const addItem = (eq: EquipmentItem) => {
    setItems(prev => {
      if (prev.some(it => it.equipmentId === eq.id)) return prev;
      return [...prev, { equipmentId: eq.id, name: eq.name, amountText: String(eq.price?.amount ?? 1), unit: eq.price?.unit ?? 'gp' }];
    });
  };

  const updateItem = (equipmentId: string, patch: Partial<DraftItem>) => {
    setItems(prev => prev.map(it => (it.equipmentId === equipmentId ? { ...it, ...patch } : it)));
  };

  const removeItem = (equipmentId: string) => setItems(prev => prev.filter(it => it.equipmentId !== equipmentId));

  const create = async () => {
    if (!title.trim()) { setError('请填写商店标题'); return; }
    if (items.length === 0) { setError('至少添加一件商品'); return; }
    const payloadItems = items.map(it => ({
      equipmentId: it.equipmentId,
      price: { amount: Math.max(0, Math.floor(Number(it.amountText) || 0)), unit: it.unit },
    }));
    setBusy(true);
    setError('');
    try {
      await api.createShop({ title: title.trim(), items: payloadItems });
      onNotice?.(`商店已保存为草稿：${title.trim()}`);
      setTitle('');
      setItems([]);
      loadShops();
    } catch (e: any) {
      setError(e?.message || '创建商店失败');
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (shop: Shop, status: 'open' | 'closed') => {
    setBusy(true);
    setError('');
    try {
      await api.setShopStatus(shop.id, status);
      onNotice?.(status === 'open' ? `已开放商店：${shop.title}` : `已关闭商店：${shop.title}`);
      loadShops();
    } catch (e: any) {
      setError(e?.message || '更新商店状态失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div>
          <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">商店标题</label>
          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            maxLength={100}
            placeholder="例如：铁砧镇杂货铺"
            className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
          />
        </div>

        <div>
          <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">从装备库添加商品</label>
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="搜索装备名称"
            className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary mb-2"
          />
          <div className="max-h-40 overflow-y-auto rounded-lg border dark:border-border-dark light:border-border-light divide-y dark:divide-border-dark light:divide-border-light">
            {filtered.map(eq => (
              <button
                key={eq.id}
                type="button"
                onClick={() => addItem(eq)}
                className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-primary/10"
              >
                <span className="truncate dark:text-text-dark light:text-text-light">{eq.name}</span>
                <span className="flex items-center gap-1 shrink-0 text-primary">
                  <Plus className="w-3.5 h-3.5" />
                  {eq.price?.amount ?? 0} {eq.price?.unit ?? 'gp'}
                </span>
              </button>
            ))}
            {filtered.length === 0 && <div className="px-2.5 py-3 text-xs text-center dark:text-text-dark-muted light:text-text-light-muted">未找到匹配装备</div>}
          </div>
        </div>

        {items.length > 0 && (
          <div className="space-y-2">
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted block">商品与定价（{items.length}）</label>
            {items.map(it => (
              <div key={it.equipmentId} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs dark:text-text-dark light:text-text-light">{it.name}</span>
                <input
                  type="number"
                  min={0}
                  value={it.amountText}
                  onChange={e => updateItem(it.equipmentId, { amountText: e.target.value })}
                  className="w-20 px-2 py-1 rounded-lg border text-xs dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
                />
                <select
                  value={it.unit}
                  onChange={e => updateItem(it.equipmentId, { unit: e.target.value as ShopPrice['unit'] })}
                  className="px-1.5 py-1 rounded-lg border text-xs dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
                >
                  {PRICE_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() => removeItem(it.equipmentId)}
                  className="rounded-lg p-1 text-red-500 hover:bg-red-500/10 transition-colors"
                  title="移除商品"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {error && <div className="text-xs rounded-lg p-2.5 bg-red-500/10 text-red-500">{error}</div>}

        <button
          onClick={create}
          disabled={busy}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors disabled:opacity-40"
        >
          <ShoppingBag className="w-4 h-4" />
          {busy ? '保存中…' : '保存为草稿'}
        </button>
      </div>

      {shops.length > 0 && (
        <div className="space-y-2">
          <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted block">本团组商店</label>
          {shops.map(shop => (
            <div key={shop.id} className="rounded-lg border p-2.5 dark:border-border-dark light:border-border-light">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 truncate text-xs font-medium dark:text-text-dark light:text-text-light">
                  {shop.title}
                  <span className="ml-1.5 font-normal dark:text-text-dark-muted light:text-text-light-muted">· {shop.items.length} 件</span>
                </span>
                <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${
                  shop.status === 'open'
                    ? 'bg-emerald-500/15 text-emerald-600'
                    : shop.status === 'closed'
                      ? 'bg-slate-500/15 text-slate-500'
                      : 'bg-amber-500/15 text-amber-600'
                }`}>
                  {shop.status === 'open' ? '开放中' : shop.status === 'closed' ? '已关闭' : '草稿'}
                </span>
              </div>
              <div className="mt-1 text-[11px] dark:text-text-dark-muted light:text-text-light-muted truncate">
                {shop.items.map(it => `${it.equipmentSnapshot.name} ${it.price.amount}${it.price.unit}`).join('、')}
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                {shop.status !== 'open' && (
                  <button
                    type="button"
                    onClick={() => setStatus(shop, 'open')}
                    disabled={busy}
                    className="flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-600 hover:bg-emerald-500/25 transition-colors disabled:opacity-40"
                  >
                    <Unlock className="w-3 h-3" />
                    开放
                  </button>
                )}
                {shop.status === 'open' && (
                  <button
                    type="button"
                    onClick={() => setStatus(shop, 'closed')}
                    disabled={busy}
                    className="flex items-center gap-1 rounded-lg bg-red-500/15 px-2 py-1 text-[11px] text-red-500 hover:bg-red-500/25 transition-colors disabled:opacity-40"
                  >
                    <Lock className="w-3 h-3" />
                    关闭
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1 text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
        <Send className="w-3 h-3" />
        开放后全桌已绑定玩家会收到商店通知
      </div>
    </div>
  );
}
