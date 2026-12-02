// 战斗投送管理：选择战斗、筛选接收玩家、查看并结束当前战局。
import { useEffect, useMemo, useState } from 'react';
import { Ban, Eye, RefreshCw, Send, Swords } from 'lucide-react';
import combatStore from '@/data/combatStore';
import type { CombatRecord } from '@/types/combat';
import type { SpectateOverview } from '@/types/roundTable';
import * as api from '@/lib/api';
import SpectateRecipientPicker from './SpectateRecipientPicker';

interface Props {
  campaignId?: string;
  overview: SpectateOverview | null;
  loading: boolean;
  onRefresh: () => void;
}

const fmtTime = (ts: number) =>
  new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function BattlePushPanel({ campaignId, overview, loading, onRefresh }: Props) {
  const [combats, setCombats] = useState<CombatRecord[]>(() => combatStore.getAll());
  const [selectedRecordId, setSelectedRecordId] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [endingRoomId, setEndingRoomId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setCombats(combatStore.getAll());
    return combatStore.subscribe(() => setCombats(combatStore.getAll()));
  }, []);

  const usableCombats = useMemo(() => combats.filter((c) => !c.settledAt), [combats]);
  const players = useMemo(() => overview?.players ?? [], [overview]);
  const rooms = overview?.rooms ?? [];

  useEffect(() => {
    if (usableCombats.length === 0) {
      if (selectedRecordId) setSelectedRecordId('');
      return;
    }
    if (!usableCombats.some((c) => c.id === selectedRecordId)) {
      setSelectedRecordId(usableCombats[0].id);
    }
  }, [usableCombats, selectedRecordId]);

  useEffect(() => {
    if (touched) return;
    setSelected(new Set(players.map((p) => p.userId)));
  }, [players, touched]);

  const handleRecordChange = (nextId: string) => {
    setSelectedRecordId(nextId);
    setTouched(false);
  };

  const handleSelectedChange = (next: Set<string>) => {
    setTouched(true);
    setSelected(next);
  };

  const send = async () => {
    const record = combatStore.get(selectedRecordId);
    if (!record) {
      setError('请选择要投送的战斗');
      return;
    }
    if (selected.size === 0) {
      setError('请至少选择一名接收玩家');
      return;
    }
    setSending(true);
    setError('');
    setNotice('');
    try {
      const res = await api.sendSpectateInvite({
        roomId: `combat-${record.id}`,
        title: record.title,
        campaignId,
        userIds: [...selected],
      });
      setNotice(`已将 ${res.recipients} 名玩家的当前战局切换为「${record.title}」`);
      onRefresh();
    } catch (e: any) {
      setError(e?.message || '投送失败，请重试');
    } finally {
      setSending(false);
    }
  };

  const endRoom = async (roomId: string, title: string) => {
    if (!window.confirm(`结束「${title}」的战斗投送？该房间玩家的当前战局会被清除。`)) return;
    setEndingRoomId(roomId);
    setError('');
    setNotice('');
    try {
      const res = await api.cancelSpectateRoom(roomId);
      setNotice(`已结束投送，清除 ${res.removed} 名玩家的当前战局`);
      onRefresh();
    } catch (e: any) {
      setError(e?.message || '结束投送失败');
    } finally {
      setEndingRoomId('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-lg border p-3 dark:border-border-dark light:border-border-light">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-medium dark:text-text-dark light:text-text-light">
            <Swords className="h-4 w-4 text-emerald-500" />
            投送战斗
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="flex items-center gap-1 rounded-lg border px-2 py-1 text-xs transition-colors hover:text-primary dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>

        <div>
          <label className="mb-1 block text-xs dark:text-text-dark-muted light:text-text-light-muted">战斗记录</label>
          <select
            value={selectedRecordId}
            onChange={(e) => handleRecordChange(e.target.value)}
            className="w-full rounded-lg border px-2.5 py-2 text-sm outline-none focus:border-primary dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light"
          >
            <option value="">选择战斗…</option>
            {usableCombats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}（{c.combatants.length} 名参战者{c.mode === 'playback' ? ' · 放映中' : ''}）
              </option>
            ))}
          </select>
          {usableCombats.length === 0 && (
            <div className="mt-1 text-xs text-amber-500">暂无未结算的战斗记录，请先在战斗页创建。</div>
          )}
        </div>

        <SpectateRecipientPicker
          players={players}
          selected={selected}
          onSelectedChange={handleSelectedChange}
          disabled={sending}
        />

        <button
          type="button"
          onClick={send}
          disabled={sending || !selectedRecordId || selected.size === 0}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm text-white transition-colors hover:bg-emerald-600/90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
          {sending ? '投送中…' : `覆盖所选玩家的当前战局（${selected.size} 人）`}
        </button>
        {notice && <div className="rounded-lg bg-emerald-500/10 p-2.5 text-xs text-emerald-600 dark:text-emerald-400">{notice}</div>}
        {error && <div className="rounded-lg bg-red-500/10 p-2.5 text-xs text-red-500">{error}</div>}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-medium dark:text-text-dark light:text-text-light">
            <Eye className="h-4 w-4 text-emerald-500" />
            当前战局
          </h3>
          <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">{rooms.length} 场进行中</span>
        </div>

        {rooms.length === 0 ? (
          <div className="rounded-lg border-2 border-dashed px-3 py-6 text-center text-xs dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted">
            暂无进行中的战斗投送
          </div>
        ) : (
          <div className="space-y-2">
            {rooms.map((room) => (
              <div key={room.roomId} className="rounded-lg border p-3 dark:border-border-dark light:border-border-light">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold dark:text-text-dark light:text-text-light">{room.title}</div>
                    <div className="mt-0.5 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      {room.recipients} 名玩家 · {fmtTime(room.updatedAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => endRoom(room.roomId, room.title)}
                    disabled={endingRoomId === room.roomId}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-red-500/10 px-2 py-1 text-xs text-red-500 transition-colors hover:bg-red-500/20 disabled:opacity-40"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    {endingRoomId === room.roomId ? '结束中…' : '结束投送'}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {room.players.map((p) => (
                    <span
                      key={p.userId}
                      className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-400"
                      title={p.characterNames.join('、') || '未绑定角色'}
                    >
                      {p.username}
                      {p.characterNames.length > 0 ? `（${p.characterNames.join('、')}）` : ''}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
