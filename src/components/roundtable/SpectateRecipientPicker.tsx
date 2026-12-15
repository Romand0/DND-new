// 战斗投送接收者选择器：按玩家选择，玩家名下全部角色共享当前战局。
import type { SpectateOverviewPlayer } from '@/types/roundTable';
import RecipientPicker, { type RecipientOption } from './RecipientPicker';

interface Props {
  players: SpectateOverviewPlayer[];
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  disabled?: boolean;
}

export default function SpectateRecipientPicker({ players, selected, onSelectedChange, disabled = false }: Props) {
  const options: RecipientOption[] = players.map((p) => ({
    id: p.userId,
    primary: p.username,
    secondary:
      p.characters.length > 0 ? p.characters.map((c) => c.name).join('、') : '未绑定角色',
    searchText: `${p.username} ${p.characters.map((c) => c.name).join(' ')}`,
    badge: p.roomTitle ? (
      <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
        当前：{p.roomTitle}
      </span>
    ) : (
      <span className="text-[10px] dark:text-text-dark-muted light:text-text-light-muted">未投送</span>
    ),
  }));

  return (
    <RecipientPicker
      options={options}
      selected={selected}
      onSelectedChange={onSelectedChange}
      disabled={disabled}
      searchPlaceholder="搜索玩家或角色名"
      emptyText="本团暂无绑定角色卡的玩家账号"
      footer="投送会覆盖所选玩家的当前战局；其名下角色共享同一战局。"
    />
  );
}
