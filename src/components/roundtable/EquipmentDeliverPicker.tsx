// DM 装备投送面板：用装备库选择器（EquipmentPicker）挑条目 + 数量 + 多位接收角色，
// 直接服务端逐个写入目标背包并发到货通知。与「拖装备到座位」入口等价，最终调用 /table/equipment-deliver。
import { useEffect, useState } from 'react';
import { Gift, Send, Package, X } from 'lucide-react';
import type { EquipmentItem } from '@/types/equipment';
import type { BoundCharacterInfo } from '@/types/roundTable';
import { isMagicGenerator } from '@/data/magicGenerators';
import { isScrollEquipmentItem } from '@/data/spellScrolls';
import EquipmentPicker from '@/components/EquipmentPicker';
import CharacterRecipientPicker from './CharacterRecipientPicker';
import * as api from '@/lib/api';

interface Props {
  characters: BoundCharacterInfo[];
  presetCharacterId?: string;
  /** 每次座位投送递增，用于重复投送同一角色时仍能触发追加 */
  presetToken?: number;
  onDelivered?: (message: string) => void;
}

/** 投送只接受真实装备库条目：排除生成器（武器/护甲/盾牌/弹药泛条目）与卷轴（虚拟条目无法用 equipmentId 落库） */
const isDeliverableItem = (item: EquipmentItem): boolean =>
  !isMagicGenerator(item) && !isScrollEquipmentItem(item);

export default function EquipmentDeliverPicker({ characters, presetCharacterId, presetToken, onDelivered }: Props) {
  const [selected, setSelected] = useState<EquipmentItem | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [quantityText, setQuantityText] = useState('1');
  const [targetCharIds, setTargetCharIds] = useState<Set<string>>(
    () => new Set(presetCharacterId ? [presetCharacterId] : []),
  );
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // 座位投送把目标角色追加到当前多选集合，支持多次拖拽累积接收者
  useEffect(() => {
    if (!presetCharacterId) return;
    setTargetCharIds((prev) => {
      if (prev.has(presetCharacterId)) return prev;
      const next = new Set(prev);
      next.add(presetCharacterId);
      return next;
    });
  }, [presetCharacterId, presetToken]);

  const quantity = Math.max(1, Math.floor(Number(quantityText) || 1));

  const handlePick = (item: EquipmentItem) => {
    setSelected(item);
    setError('');
  };

  const submit = async () => {
    const targets = characters.filter((c) => targetCharIds.has(c.id));
    if (targets.length === 0) { setError('请选择至少一位目标角色'); return; }
    if (!selected) { setError('请选择要投送的装备'); return; }
    setSending(true);
    setError('');
    const item = selected;
    const deliveredTo: string[] = [];
    const failed: string[] = [];
    try {
      for (const target of targets) {
        try {
          await api.deliverEquipment({
            characterId: target.id,
            items: [{ equipmentId: item.id, quantity }],
            note: note.trim() || undefined,
          });
          deliveredTo.push(target.name);
        } catch {
          failed.push(target.name);
        }
      }
      if (deliveredTo.length > 0) {
        onDelivered?.(`已向 ${deliveredTo.length} 位角色投送 ${item.name} ×${quantity}`);
        setNote('');
        setSelected(null);
      }
      if (failed.length > 0) {
        setError(`投送失败：${failed.join('、')}`);
      }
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

      <div>
        <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">每位角色数量</label>
        <input
          type="number"
          min={1}
          value={quantityText}
          onChange={e => setQuantityText(e.target.value)}
          className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
        />
      </div>

      <div>
        <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">接收角色（可多选）</label>
        <CharacterRecipientPicker
          characters={characters}
          selected={targetCharIds}
          onSelectedChange={setTargetCharIds}
          footer="每位选中角色各获得一份，逐个写入其背包。"
        />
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
        disabled={sending || !selected || targetCharIds.size === 0}
        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {sending ? <Send className="w-4 h-4 animate-pulse" /> : <Gift className="w-4 h-4" />}
        {sending ? '投送中…' : `投送装备${targetCharIds.size > 1 ? `（${targetCharIds.size} 位）` : ''}`}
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
