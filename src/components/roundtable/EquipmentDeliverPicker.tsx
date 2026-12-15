// DM 装备投送面板：用装备库选择器（EquipmentPicker）挑条目 + 数量 + 目标角色，
// 直接服务端写入目标背包并发到货通知。与「拖装备到座位」入口等价，最终调用 /table/equipment-deliver。
import { useEffect, useState } from 'react';
import { Gift, Send, Package, X } from 'lucide-react';
import type { EquipmentItem } from '@/types/equipment';
import type { BoundCharacterInfo } from '@/types/roundTable';
import { isMagicGenerator } from '@/data/magicGenerators';
import { isScrollEquipmentItem } from '@/data/spellScrolls';
import EquipmentPicker from '@/components/EquipmentPicker';
import * as api from '@/lib/api';

interface Props {
  characters: BoundCharacterInfo[];
  presetCharacterId?: string;
  onDelivered?: (message: string) => void;
}

/** 投送只接受真实装备库条目：排除生成器（武器/护甲/盾牌/弹药泛条目）与卷轴（虚拟条目无法用 equipmentId 落库） */
const isDeliverableItem = (item: EquipmentItem): boolean =>
  !isMagicGenerator(item) && !isScrollEquipmentItem(item);

export default function EquipmentDeliverPicker({ characters, presetCharacterId, onDelivered }: Props) {
  const [selected, setSelected] = useState<EquipmentItem | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [quantityText, setQuantityText] = useState('1');
  const [targetCharId, setTargetCharId] = useState(presetCharacterId || '');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (presetCharacterId) setTargetCharId(presetCharacterId);
  }, [presetCharacterId]);

  const quantity = Math.max(1, Math.floor(Number(quantityText) || 1));

  const handlePick = (item: EquipmentItem) => {
    setSelected(item);
    setError('');
  };

  const submit = async () => {
    if (!targetCharId) { setError('请选择目标角色'); return; }
    if (!selected) { setError('请选择要投送的装备'); return; }
    setSending(true);
    setError('');
    try {
      await api.deliverEquipment({
        characterId: targetCharId,
        items: [{ equipmentId: selected.id, quantity }],
        note: note.trim() || undefined,
      });
      const target = characters.find(c => c.id === targetCharId);
      onDelivered?.(`已向 ${target?.name ?? '目标角色'} 投送 ${selected.name} ×${quantity}`);
      setNote('');
      setSelected(null);
    } catch (e: any) {
      setError(e?.message || '投送失败，请重试');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">装备（装备库）</label>
        {selected ? (
          <div className="flex items-center gap-2 rounded-lg border p-2.5 dark:border-border-dark light:border-border-light">
            <Package className="w-4 h-4 text-primary shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-sm truncate dark:text-text-dark light:text-text-light">{selected.name}</div>
              <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                {selected.price.amount} {selected.price.unit}{selected.rarity ? ` · ${selected.rarity}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="text-xs px-2 py-1 rounded-lg border hover:text-primary transition-colors dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted"
            >
              更换
            </button>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="p-1 rounded hover:bg-red-500/10 text-red-500 transition-colors"
              title="清除"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-dashed text-sm transition-colors hover:border-primary hover:text-primary dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted"
          >
            <Package className="w-4 h-4" />
            从装备库挑选
          </button>
        )}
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
        disabled={sending || !selected || !targetCharId}
        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {sending ? <Send className="w-4 h-4 animate-pulse" /> : <Gift className="w-4 h-4" />}
        {sending ? '投送中…' : '投送装备'}
      </button>

      {pickerOpen && (
        <EquipmentPicker
          filterSelectable={isDeliverableItem}
          onSelect={handlePick}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
}
