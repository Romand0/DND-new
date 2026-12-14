// DM 装备投送面板：选装备库条目 + 数量 + 目标角色，直接服务端写入目标背包并发到货通知。
// 与「拖装备到座位」入口等价，最终都调用 /table/equipment-deliver。
import { useEffect, useMemo, useState } from 'react';
import { Gift, Send } from 'lucide-react';
import type { EquipmentItem } from '@/types/equipment';
import type { BoundCharacterInfo } from '@/types/roundTable';
import { equipmentStore } from '@/data/equipmentStore';
import * as api from '@/lib/api';

interface Props {
  characters: BoundCharacterInfo[];
  presetCharacterId?: string;
  onDelivered?: (message: string) => void;
}

export default function EquipmentDeliverPicker({ characters, presetCharacterId, onDelivered }: Props) {
  const [equipments, setEquipments] = useState<EquipmentItem[]>(() => equipmentStore.getAll());
  const [search, setSearch] = useState('');
  const [equipmentId, setEquipmentId] = useState('');
  const [quantityText, setQuantityText] = useState('1');
  const [targetCharId, setTargetCharId] = useState(presetCharacterId || '');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    equipmentStore.fetchAll()
      .then(list => { if (active) setEquipments(list); })
      .catch(() => { /* 保持本地种子 */ });
    return equipmentStore.subscribe(() => setEquipments(equipmentStore.getAll()));
  }, []);

  useEffect(() => {
    if (presetCharacterId) setTargetCharId(presetCharacterId);
  }, [presetCharacterId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? equipments.filter(e => e.name.toLowerCase().includes(q) || (e.nameEn || '').toLowerCase().includes(q)) : equipments;
    return list.slice(0, 80);
  }, [equipments, search]);

  const selected = equipments.find(e => e.id === equipmentId) || null;
  const quantity = Math.max(1, Math.floor(Number(quantityText) || 1));

  const submit = async () => {
    if (!targetCharId) { setError('请选择目标角色'); return; }
    if (!equipmentId || !selected) { setError('请选择要投送的装备'); return; }
    setSending(true);
    setError('');
    try {
      await api.deliverEquipment({
        characterId: targetCharId,
        items: [{ equipmentId, quantity }],
        note: note.trim() || undefined,
      });
      const target = characters.find(c => c.id === targetCharId);
      onDelivered?.(`已向 ${target?.name ?? '目标角色'} 投送 ${selected.name} ×${quantity}`);
      setNote('');
    } catch (e: any) {
      setError(e?.message || '投送失败，请重试');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">筛选装备</label>
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="输入名称搜索装备库"
          className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
        />
      </div>

      <div>
        <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">装备（装备库）</label>
        <select
          value={equipmentId}
          onChange={e => setEquipmentId(e.target.value)}
          className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
        >
          <option value="">选择装备…</option>
          {filtered.map(e => (
            <option key={e.id} value={e.id}>{e.name}{e.subtype ? ` · ${e.subtype}` : ''}</option>
          ))}
        </select>
        {filtered.length === 0 && <div className="text-xs mt-1 text-amber-500">未找到匹配的装备</div>}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">数量</label>
          <input
            type="number"
            min={1}
            value={quantityText}
            onChange={e => setQuantityText(e.target.value)}
            className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
          />
        </div>
        <div>
          <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">目标角色</label>
          <select
            value={targetCharId}
            onChange={e => setTargetCharId(e.target.value)}
            className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
          >
            <option value="">选择角色…</option>
            {characters.map(c => (
              <option key={c.id} value={c.id}>{c.name}（{c.boundUserName || '未绑定'}）</option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">附言（可选）</label>
        <input
          type="text"
          value={note}
          onChange={e => setNote(e.target.value)}
          maxLength={500}
          placeholder="例如：剧情奖励 / 纠错补发"
          className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
        />
      </div>

      {error && <div className="text-xs rounded-lg p-2.5 bg-red-500/10 text-red-500">{error}</div>}

      <button
        onClick={submit}
        disabled={sending || !equipmentId || !targetCharId}
        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {sending ? <Send className="w-4 h-4 animate-pulse" /> : <Gift className="w-4 h-4" />}
        {sending ? '投送中…' : '投送装备'}
      </button>
    </div>
  );
}
