// 战斗投送接收者选择器：按玩家选择，玩家名下全部角色共享当前战局。
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { SpectateOverviewPlayer } from '@/types/roundTable';

interface Props {
  players: SpectateOverviewPlayer[];
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  disabled?: boolean;
}

export default function SpectateRecipientPicker({ players, selected, onSelectedChange, disabled = false }: Props) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return players;
    return players.filter((p) => {
      if (p.username.toLowerCase().includes(q)) return true;
      return p.characters.some((c) => c.name.toLowerCase().includes(q));
    });
  }, [players, query]);

  const toggle = (userId: string) => {
    const next = new Set(selected);
    if (next.has(userId)) next.delete(userId);
    else next.add(userId);
    onSelectedChange(next);
  };

  const selectAll = () => onSelectedChange(new Set(players.map((p) => p.userId)));
  const clearAll = () => onSelectedChange(new Set());

  if (players.length === 0) {
    return (
      <div className="rounded-lg border-2 border-dashed px-3 py-6 text-center text-xs dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted">
        本团暂无绑定角色卡的玩家账号
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 dark:text-text-dark-muted light:text-text-light-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索玩家或角色名"
            className="w-full rounded-lg border py-1.5 pl-8 pr-2 text-xs outline-none focus:border-primary dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light"
          />
        </label>
        <button
          type="button"
          onClick={selectAll}
          disabled={disabled}
          className="rounded-lg border px-2 py-1.5 text-xs transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
        >
          全选（{selected.size}/{players.length}）
        </button>
        <button
          type="button"
          onClick={clearAll}
          disabled={disabled}
          className="rounded-lg border px-2 py-1.5 text-xs transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
        >
          清空
        </button>
      </div>

      <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
        {filtered.length === 0 && (
          <div className="py-4 text-center text-xs dark:text-text-dark-muted light:text-text-light-muted">没有匹配的玩家</div>
        )}
        {filtered.map((player) => {
          const checked = selected.has(player.userId);
          return (
            <label
              key={player.userId}
              className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                checked
                  ? 'border-primary/40 bg-primary/5'
                  : 'dark:border-border-dark light:border-border-light opacity-75'
              } ${disabled ? 'cursor-not-allowed' : ''}`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={() => toggle(player.userId)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm font-medium dark:text-text-dark light:text-text-light">{player.username}</span>
                  {player.roomTitle ? (
                    <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
                      当前：{player.roomTitle}
                    </span>
                  ) : (
                    <span className="text-[10px] dark:text-text-dark-muted light:text-text-light-muted">未投送</span>
                  )}
                </span>
                <span className="mt-0.5 block truncate text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  {player.characters.length > 0
                    ? player.characters.map((c) => c.name).join('、')
                    : '未绑定角色'}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
        投送会覆盖所选玩家的当前战局；其名下角色共享同一战局。
      </div>
    </div>
  );
}
