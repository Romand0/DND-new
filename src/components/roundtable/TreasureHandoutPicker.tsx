// DM 宝藏投送面板：选宝藏 → 生成只读快照 → 广播全桌已绑定玩家；不提供领取写入。
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, Send } from 'lucide-react';
import type { Treasure } from '@/types/treasure';
import treasureStore from '@/data/treasureStore';
import * as api from '@/lib/api';

interface Props {
  onDelivered?: (message: string) => void;
}

export default function TreasureHandoutPicker({ onDelivered }: Props) {
  const navigate = useNavigate();
  const [treasures, setTreasures] = useState<Treasure[]>(() => treasureStore.getAll());
  const [treasureId, setTreasureId] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => treasureStore.subscribe(() => setTreasures(treasureStore.getAll())), []);

  const selected = useMemo(() => treasures.find(t => t.id === treasureId) || null, [treasures, treasureId]);

  const submit = async () => {
    if (!selected) { setError('请选择要投送的宝藏'); return; }
    setSending(true);
    setError('');
    try {
      const res = await api.deliverTreasureHandout({
        treasure: {
          id: selected.id,
          title: selected.title,
          currency: selected.currency,
          items: selected.items.map(it => ({
            name: it.name,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            category: it.category,
            equipmentSnapshot: it.equipmentSnapshot,
          })),
          experience: selected.experience,
        },
        note: note.trim() || undefined,
      });
      onDelivered?.(
        res.delivered > 0
          ? `已向 ${res.delivered} 位玩家投送宝藏：${selected.title}`
          : '当前团组暂无已绑定玩家，未产生投放',
      );
      setNote('');
      // 投送只读快照后直接进入分配界面，把「广播 → 分配入库」串成一条链路
      navigate(`/inventory/treasures/${selected.id}/distribute`);
    } catch (e: any) {
      setError(e?.message || '投送失败，请重试');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">选择宝藏</label>
        <select
          value={treasureId}
          onChange={e => setTreasureId(e.target.value)}
          className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
        >
          <option value="">选择宝藏…</option>
          {treasures.map(t => (
            <option key={t.id} value={t.id}>{t.title}（{t.items.length} 项物品）</option>
          ))}
        </select>
        {treasures.length === 0 && <div className="text-xs mt-1 text-amber-500">暂无宝藏，请先在宝藏页创建</div>}
      </div>

      {selected && (
        <div className="rounded-lg p-3 text-xs space-y-1 dark:bg-bg-dark light:bg-bg-light-2">
          <div className="font-medium dark:text-text-dark light:text-text-light">{selected.title}</div>
          <div className="dark:text-text-dark-muted light:text-text-light-muted">
            货币：{selected.currency.pp} pp · {selected.currency.gp} gp · {selected.currency.sp} sp · {selected.currency.cp} cp
          </div>
          {selected.items.length > 0 && (
            <div className="dark:text-text-dark-muted light:text-text-light-muted">
              物品：{selected.items.map(it => `${it.name}×${it.quantity}`).join('、')}
            </div>
          )}
          {selected.experience > 0 && (
            <div className="dark:text-text-dark-muted light:text-text-light-muted">经验：{selected.experience}</div>
          )}
        </div>
      )}

      <div>
        <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">附言（可选）</label>
        <input
          type="text"
          value={note}
          onChange={e => setNote(e.target.value)}
          maxLength={500}
          placeholder="例如：战利品清单，具体分配待 DM 安排"
          className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
        />
      </div>

      {error && <div className="text-xs rounded-lg p-2.5 bg-red-500/10 text-red-500">{error}</div>}

      <button
        onClick={submit}
        disabled={sending || !treasureId}
        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {sending ? <Send className="w-4 h-4 animate-pulse" /> : <Package className="w-4 h-4" />}
        {sending ? '投放中…' : '投放全桌'}
      </button>
    </div>
  );
}
