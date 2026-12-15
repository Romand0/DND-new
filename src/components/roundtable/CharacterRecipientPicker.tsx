// 角色接收者选择器：按已绑定角色卡多选，装备投送 / 发起任务等按角色的定向投送共用。
import type { BoundCharacterInfo } from '@/types/roundTable';
import RecipientPicker, { type RecipientOption } from './RecipientPicker';

interface Props {
  characters: BoundCharacterInfo[];
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  disabled?: boolean;
  footer?: string;
}

export default function CharacterRecipientPicker({
  characters,
  selected,
  onSelectedChange,
  disabled = false,
  footer,
}: Props) {
  const options: RecipientOption[] = characters.map((c) => ({
    id: c.id,
    primary: c.name,
    secondary: `${c.class} Lv.${c.level}${c.race ? ` · ${c.race}` : ''} · ${c.boundUserName || '未绑定'}`,
    searchText: `${c.name} ${c.class} ${c.race} ${c.boundUserName ?? ''}`,
    badge: c.boundUserName ? (
      <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">{c.boundUserName}</span>
    ) : undefined,
  }));

  return (
    <RecipientPicker
      options={options}
      selected={selected}
      onSelectedChange={onSelectedChange}
      disabled={disabled}
      searchPlaceholder="搜索角色、职业或玩家名"
      emptyText="本团暂无已绑定账号的角色卡"
      footer={footer}
    />
  );
}
