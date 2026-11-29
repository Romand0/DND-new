import { AlertTriangle, CheckCircle2, Clock, FileEdit, XCircle, Ban, ChevronRight } from 'lucide-react';
import type { GrowthTask, GrowthTaskStatus } from '@/types/growthTask';

interface Props {
  task: GrowthTask;
  characterName?: string;
  mode?: 'player' | 'dm';
  onOpen?: (task: GrowthTask) => void;
}

const STATUS_META: Record<GrowthTaskStatus, { label: string; className: string; icon: typeof Clock }> = {
  open: { label: '待填写', className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400', icon: FileEdit },
  in_progress: { label: '填写中', className: 'bg-sky-500/15 text-sky-600 dark:text-sky-400', icon: Clock },
  review: { label: '待审核', className: 'bg-violet-500/15 text-violet-600 dark:text-violet-400', icon: Clock },
  done: { label: '已完成', className: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400', icon: CheckCircle2 },
  rejected: { label: '已驳回', className: 'bg-red-500/15 text-red-600 dark:text-red-400', icon: XCircle },
  cancelled: { label: '已取消', className: 'bg-slate-500/15 text-slate-500 dark:text-slate-400', icon: Ban },
};

export default function GrowthTaskCard(props: Props) {
  const { task, characterName, mode = 'player', onOpen } = props;
  const meta = STATUS_META[task.status] ?? STATUS_META.open;
  const StatusIcon = meta.icon;
  const gapCount = task.pathSnapshot?.gaps?.length ?? 0;
  const clickable = Boolean(onOpen) && task.status !== 'done' && task.status !== 'cancelled';
  const title = task.fromLevel === task.targetLevel
    ? `Lv.${task.targetLevel} 校正任务`
    : `${task.triggerSource === 'correction' ? '校正 + ' : ''}Lv.${task.fromLevel} → Lv.${task.targetLevel} 成长任务`;

  return (
    <button
      type="button"
      disabled={!clickable}
      onClick={() => clickable && onOpen?.(task)}
      className={`w-full rounded-lg border p-4 text-left transition-colors dark:border-border-dark light:border-border-light ${
        clickable ? 'hover:border-primary cursor-pointer' : 'cursor-default'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold dark:text-text-dark light:text-text-light truncate">
            {characterName ? `${characterName} · ` : ''}{title}
          </div>
          <div className="mt-0.5 text-xs dark:text-text-dark-muted light:text-text-light-muted">
            {task.items.length} 个子项
            {gapCount > 0 ? ` · ${gapCount} 处数据缺失` : ''}
            {task.reviewNote ? ` · ${task.reviewNote}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${meta.className}`}>
            <StatusIcon className="w-3.5 h-3.5" />
            {meta.label}
          </span>
          {clickable && <ChevronRight className="w-4 h-4 dark:text-text-dark-muted light:text-text-light-muted" />}
        </div>
      </div>
      {gapCount > 0 && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>路径数据缺失，缺失项可由 DM 手工补充</span>
        </div>
      )}
    </button>
  );
}
