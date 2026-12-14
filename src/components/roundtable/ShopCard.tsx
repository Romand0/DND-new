// 玩家商店卡：展示在售商品、余额校验与购买提交。结算主体为玩家自己绑定的角色。
import { useEffect, useMemo, useState } from 'react';
import { ShoppingBag, Minus, Plus, Loader2 } from 'lucide-react';
import type { Shop, ShopItem } from '@/types/shop';
import type { BoundCharacterInfo } from '@/types/roundTable';
import { characterStore } from '@/data/characterStore';
import * as api from '@/lib/api';

interface Props {
  shop: Shop;
  characters: BoundCharacterInfo[];
  onPurchased?: (message: string) => void;
}

// 单价 → 铜币（ep 与 gp 同属百位档：1pp=1000cp, 1gp=100cp, 1ep=20cp, 1sp=10cp）
function toCopper(amount: number, unit: string): number {
  switch (unit) {
    case 'pp': return Math.floor(amount * 1000);
    case 'gp': return Math.floor(amount * 100);
    case 'ep': return Math.floor(amount * 20);
    case 'sp': return Math.floor(amount * 10);
    default: return Math.floor(amount);
  }
}

export default function ShopCard({ shop, characters, onPurchased }: Props) {
  const [charId, setCharId] = useState(characters[0]?.id ?? '');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [balanceVersion, setBalanceVersion] = useState(0);

  useEffect(() => {
    if (!charId && characters[0]) setCharId(characters[0].id);
  }, [characters, charId]);

  const selectedChar = useMemo(() => characterStore.get(charId), [charId, balanceVersion]);

  const balanceCp = useMemo(() => {
    const c = selectedChar?.currency;
    if (!c) return 0;
    // 与服务端 currencyToCopper 同口径：pp 不计入可支出余额（保留原值不参与扣款）
    return (
      Math.floor((c.gp || 0) * 100) +
      Math.floor((c.ep || 0) * 20) +
      Math.floor((c.sp || 0) * 10) +
      Math.floor(c.cp || 0)
    );
  }, [selectedChar]);

  const qtyOf = (itemId: string) => quantities[itemId] ?? 1;
  const setQty = (itemId: string, next: number) => {
    setQuantities(prev => ({ ...prev, [itemId]: Math.max(1, Math.floor(next)) }));
  };

  const purchase = async (item: ShopItem) => {
    if (!charId) { setError('请先选择用于结算的角色'); return; }
    setError('');
    const qty = qtyOf(item.id);
    setBusyId(item.id);
    try {
      const res = await api.purchaseShopItem(shop.id, { characterId: charId, shopItemId: item.id, quantity: qty });
      onPurchased?.(`已购买 ${item.equipmentSnapshot.name} ×${qty}，花费 ${res.costCp} cp`);
      // 刷新本地角色卡，确保货币与背包一致
      try {
        const remote = await api.fetchCharacter(selectedChar?.id ?? charId);
        if (remote) characterStore.adoptRemote(remote as any);
      } catch { /* 本地缓存随后端同步兜底 */ }
      setBalanceVersion(v => v + 1);
    } catch (e: any) {
      setError(e?.message || '购买失败，请重试');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="rounded-xl border p-4 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-bold dark:text-text-dark light:text-text-light">
          <ShoppingBag className="w-4 h-4 text-primary" />
          {shop.title}
        </div>
        <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-600 shrink-0">开放中</span>
      </div>

      <div>
        <select
          value={charId}
          onChange={e => setCharId(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded-lg border text-xs dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
        >
          <option value="">选择结算角色…</option>
          {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="mt-1 text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
          余额：{(balanceCp / 100).toFixed(2)} gp
        </div>
      </div>

      {shop.items.map(item => {
        const unitCp = toCopper(item.price.amount, item.price.unit);
        const qty = qtyOf(item.id);
        const totalCp = unitCp * qty;
        const affordable = balanceCp >= totalCp;
        return (
          <div key={item.id} className="rounded-lg border p-2.5 dark:border-border-dark light:border-border-light">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 truncate text-xs font-medium dark:text-text-dark light:text-text-light">
                {item.equipmentSnapshot.name}
              </span>
              <span className="shrink-0 text-xs text-primary font-mono">{item.price.amount} {item.price.unit}</span>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setQty(item.id, qty - 1)}
                  className="rounded-md border p-0.5 dark:border-border-dark light:border-border-light hover:text-primary"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="w-6 text-center text-xs dark:text-text-dark light:text-text-light">{qty}</span>
                <button
                  type="button"
                  onClick={() => setQty(item.id, qty + 1)}
                  className="rounded-md border p-0.5 dark:border-border-dark light:border-border-light hover:text-primary"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => purchase(item)}
                disabled={busyId === item.id || !charId || !affordable}
                className="flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] text-white transition-colors hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed"
                title={affordable ? '' : '余额不足'}
              >
                {busyId === item.id ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                {affordable ? '购买' : '余额不足'}
              </button>
            </div>
          </div>
        );
      })}

      {error && <div className="text-xs rounded-lg p-2 bg-red-500/10 text-red-500">{error}</div>}
    </div>
  );
}
