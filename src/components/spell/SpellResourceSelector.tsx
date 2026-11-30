// 法术资源消耗选择器（战斗内流程施放与战斗外申报共用）：卷轴 / 法术位（含升环）/ 仪式。
// 纯展示组件，选择结果由宿主接收；实际扣费时机由各流程决定。
import { Sparkles, ScrollText } from 'lucide-react';
import type { Spell } from '@/types/spell';

export interface SpellResourceSelection {
  method: 'slot' | 'ritual' | 'scroll';
  slotLevel?: number;
  scrollChildId?: string;
}

export interface SpellResourceScroll {
  childId: string;
  name: string;
  level: number;
}

export interface SpellResourceSlot {
  level: number;
  used: number;
  max: number;
}

interface Props {
  spell: Spell;
  scrolls: SpellResourceScroll[];
  usableSlots: SpellResourceSlot[];
  /** 是否已习得（未习得只能走卷轴） */
  isLearned: boolean;
  value: SpellResourceSelection | null;
  onChange: (value: SpellResourceSelection) => void;
  /** 仪式施法选项（仅带 ritual 标记的法术） */
  allowRitual?: boolean;
  label?: string;
  /** 无任何可用资源时的提示 */
  emptyHint?: string;
}

export default function SpellResourceSelector({
  spell,
  scrolls,
  usableSlots,
  isLearned,
  value,
  onChange,
  allowRitual,
  label = '资源消耗',
  emptyHint,
}: Props) {
  const ritualAvailable = allowRitual === true && spell.ritual === true;
  const noResource = scrolls.length === 0 && usableSlots.length === 0 && !ritualAvailable;

  if (noResource) {
    return (
      <div className="px-3 py-2 rounded-lg border border-amber-500/40 dark:bg-amber-500/10 light:bg-amber-500/10 text-xs text-amber-600 dark:text-amber-400">
        {emptyHint || `无可用消耗资源：未持有该法术卷轴，且 ${spell.level} 环及以上法术位已耗尽。`}
      </div>
    );
  }

  const isScroll = value?.method === 'scroll';
  const isSlot = value?.method === 'slot';
  const isRitual = value?.method === 'ritual';
  const selectedScroll = scrolls.find(s => s.childId === value?.scrollChildId);
  const selectedSlot = usableSlots.find(s => s.level === value?.slotLevel);
  const higher = isSlot && (value?.slotLevel ?? 0) > spell.level;

  return (
    <div className="rounded-lg border p-2.5 space-y-2 dark:border-border-dark light:border-border-light">
      <div className="flex items-center gap-2 text-xs dark:text-text-dark-muted light:text-text-light-muted">
        <Sparkles className="w-3.5 h-3.5 text-primary" />
        <span>{label}</span>
        {higher && <span className="text-purple-400">升环 {value?.slotLevel}</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {scrolls.map(s => (
          <button
            key={s.childId}
            onClick={() => onChange({ method: 'scroll', scrollChildId: s.childId })}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border transition-colors ${
              isScroll && s.childId === value?.scrollChildId
                ? 'border-primary bg-primary/10 text-primary font-medium'
                : 'dark:border-border-dark/60 light:border-border-light/60 dark:text-text-dark-muted light:text-text-light-muted'
            }`}
          >
            <ScrollText className="w-3 h-3 text-amber-400" />
            卷轴 {s.level} 环
          </button>
        ))}
        {isLearned && usableSlots.map(s => (
          <button
            key={s.level}
            onClick={() => onChange({ method: 'slot', slotLevel: s.level })}
            title="可用 / 总量"
            className={`px-2 py-1 rounded text-[11px] border transition-colors ${
              isSlot && s.level === value?.slotLevel
                ? 'border-primary bg-primary/10 text-primary font-medium'
                : 'dark:border-border-dark/60 light:border-border-light/60 dark:text-text-dark-muted light:text-text-light-muted'
            }`}
          >
            {s.level} 环位（{s.max - s.used}/{s.max}）
          </button>
        ))}
        {ritualAvailable && (
          <button
            onClick={() => onChange({ method: 'ritual' })}
            className={`px-2 py-1 rounded text-[11px] border transition-colors ${
              isRitual
                ? 'border-primary bg-primary/10 text-primary font-medium'
                : 'dark:border-border-dark/60 light:border-border-light/60 dark:text-text-dark-muted light:text-text-light-muted'
            }`}
          >
            仪式施法
          </button>
        )}
      </div>
      {(isScroll || isSlot || isRitual) && (
        <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
          {isScroll
            ? `将消耗卷轴「${selectedScroll?.name ?? '法术卷轴'}」（${selectedScroll?.level ?? '?'} 环），不占法术位`
            : isRitual
              ? '仪式施法：不占法术位，用时按原施法时间 + 10 分钟'
              : `将消耗 ${value?.slotLevel} 环法术位（可用 ${selectedSlot ? selectedSlot.max - selectedSlot.used : '?'} → ${selectedSlot ? selectedSlot.max - selectedSlot.used - 1 : '?'}/${selectedSlot?.max ?? '?'}）${higher && spell.heightenedEffect ? `；升环效果：${spell.heightenedEffect}` : ''}`}
        </div>
      )}
    </div>
  );
}
