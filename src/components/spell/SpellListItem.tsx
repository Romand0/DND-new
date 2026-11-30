// 法术列表项（战斗内选法术与战斗外施法申报共用）：名称 + 环阶 + 仅卷轴/流程/专注/仪式徽记 + 基础信息。
// 纯展示组件，选中态与点击由宿主控制，保证两处看到同一法术时视觉一致。
import { Workflow, ScrollText } from 'lucide-react';
import type { Spell } from '@/types/spell';
import { renderSpellDice } from '@/components/combat/SpellEffectStep';

interface Props {
  spell: Spell;
  level: number;
  active: boolean;
  onPick: () => void;
  hasFlow?: boolean;
  /** 列表中只显示概要，描述与升环说明留给选中后的详情 */
  compact?: boolean;
  /** 法术仅通过背包卷轴获得（未习得） */
  scrollOnly?: boolean;
}

export default function SpellListItem({ spell, level, active, onPick, hasFlow, compact, scrollOnly }: Props) {
  return (
    <button
      onClick={onPick}
      className={`w-full text-left rounded-lg p-2.5 border transition-all ${
        active
          ? 'border-primary bg-primary/5 ring-1 ring-primary'
          : 'dark:bg-bg-dark light:bg-bg-light-2 dark:border-border-dark/50 light:border-border-light/50 hover:border-primary/50'
      }`}
    >
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-medium text-sm dark:text-text-dark light:text-text-light">{spell.name}</span>
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary">
          {level === 0 ? '戏法' : `${level}环`}
        </span>
        {scrollOnly && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-400 inline-flex items-center gap-0.5">
            <ScrollText className="w-2.5 h-2.5" />
            仅卷轴
          </span>
        )}
        {hasFlow && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-fuchsia-500/10 text-fuchsia-400 inline-flex items-center gap-0.5">
            <Workflow className="w-2.5 h-2.5" />
            流程
          </span>
        )}
        {spell.concentration && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400">专注</span>
        )}
        {spell.ritual && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400">仪式</span>
        )}
      </div>
      <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted mt-1 flex flex-wrap gap-x-2">
        {spell.castingTime && <span>· {spell.castingTime}</span>}
        {spell.range && <span>· 射程 {spell.range}</span>}
        {spell.duration && <span>· {spell.duration}</span>}
        {spell.school && <span>· {spell.school}</span>}
      </div>
      {!compact && spell.description && (
        <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted mt-1.5 leading-relaxed whitespace-pre-line">
          {renderSpellDice(spell.description)}
        </div>
      )}
      {!compact && spell.heightenedEffect && (
        <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted mt-1.5 flex items-start gap-1.5">
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 shrink-0">升环</span>
          <span className="leading-relaxed">{spell.heightenedEffect}</span>
        </div>
      )}
    </button>
  );
}
