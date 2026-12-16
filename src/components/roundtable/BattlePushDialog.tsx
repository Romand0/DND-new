// 快捷战斗投送弹窗：默认覆盖全团，允许按玩家细化接收者。
import { useEffect, useMemo, useState } from 'react';
import { Eye, Send, X } from 'lucide-react';
import type { CombatRecord } from '@/types/combat';
import { useCampaign } from '@/contexts/CampaignContext';
import { useSpectateOverview } from '@/hooks/useSpectatePresence';
import * as api from '@/lib/api';
import SpectateRecipientPicker from './SpectateRecipientPicker';

interface Props {
  record: CombatRecord | null;
  onClose: () => void;
  onSent?: (recipients: number, record: CombatRecord) => void;
}

export default function BattlePushDialog({ record, onClose, onSent }: Props) {
  const { current: campaign } = useCampaign();
  const { overview, refresh } = useSpectateOverview(campaign?.id, Boolean(record));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const players = useMemo(() => overview?.players ?? [], [overview]);

  useEffect(() => {
    if (!record) return;
    setSelected(new Set());
    setTouched(false);
    setError('');
  }, [record?.id]);

  useEffect(() => {
    if (!record || touched) return;
    setSelected(new Set(players.map((p) => p.userId)));
  }, [record?.id, players, touched]);

  if (!record) return null;

  const handleSelectedChange = (next: Set<string>) => {
    setTouched(true);
    setSelected(next);
  };

  const send = async () => {
    if (selected.size === 0) {
      setError('请至少选择一名接收玩家');
      return;
    }
    setSending(true);
    setError('');
    try {
      const res = await api.sendSpectateInvite({
        roomId: `combat-${record.id}`,
        title: record.title,
        campaignId: campaign?.id || undefined,
        userIds: [...selected],
      });
      onSent?.(res.recipients, record);
      refresh();
      onClose();
    } catch (e: any) {
      setError(e?.message || '投送失败，请重试');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 light:bg-black/35 p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border p-4 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-lg font-bold dark:text-text-dark light:text-text-light">
              <Eye className="h-5 w-5 text-emerald-500" />
              投送战斗
            </h3>
            <p className="mt-0.5 truncate text-xs dark:text-text-dark-muted light:text-text-light-muted">{record.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 hover:bg-white/10 dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3"
            title="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <SpectateRecipientPicker
          players={players}
          selected={selected}
          onSelectedChange={handleSelectedChange}
          disabled={sending}
        />

        {error && <div className="mt-3 rounded-lg bg-red-500/10 p-2.5 text-xs text-red-500">{error}</div>}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-white/5 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3"
          >
            取消
          </button>
          <button
            type="button"
            onClick={send}
            disabled={sending || selected.size === 0 || Boolean(record.settledAt)}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm text-white transition-colors hover:bg-emerald-600/90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
            {sending ? '投送中…' : `投送（${selected.size} 人）`}
          </button>
        </div>
      </div>
    </div>
  );
}
