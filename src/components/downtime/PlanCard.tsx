// 休整计划卡片：类型/目标/进度条/每日支出/状态角标；休养待选效果时展示效果选择入口
import { HeartPulse, Hammer, GraduationCap, ScrollText, Wrench } from 'lucide-react';
import type { DowntimePlan } from '@/types/story';

const KIND_META: Record<DowntimePlan['kind'], { label: string; icon: typeof Hammer }> = {
  crafting: { label: '手作', icon: Hammer },
  profession: { label: '专业实践', icon: Wrench },
  recuperation: { label: '休养', icon: HeartPulse },
  training: { label: '训练', icon: GraduationCap },
  scrollScribing: { label: '抄录卷轴', icon: ScrollText },
};

const STATUS_META: Record<DowntimePlan['status'], { label: string; cls: string }> = {
  pendingApproval: { label: '待审批', cls: 'bg-amber-500/15 text-amber-500' },
  active: { label: '进行中', cls: 'bg-primary/10 text-primary' },
  completed: { label: '已完成', cls: 'bg-emerald-500/15 text-emerald-600' },
  revoked: { label: '已撤回', cls: 'bg-gray-500/15 text-gray-400' },
};

interface Props {
  plan: DowntimePlan & { characterName?: string };
  onChooseRecuperateEffect?: () => void;
}

export default function PlanCard({ plan, onChooseRecuperateEffect }: Props) {
  const meta = KIND_META[plan.kind] ?? KIND_META.crafting;
  const status = STATUS_META[plan.status] ?? STATUS_META.active;
  const Icon = meta.icon;
  const ongoing = Boolean(plan.ongoing);
  const progress = ongoing ? plan.progressWorkdays : Math.min(plan.progressWorkdays, plan.workdayCost);
  const pct = ongoing ? 100 : plan.workdayCost > 0 ? Math.round((progress / plan.workdayCost) * 100) : 0;

  return (
    <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <Icon className="w-4 h-4 text-primary shrink-0" />
        <span className="text-sm font-medium dark:text-text-dark light:text-text-light">
          {plan.characterName && <span className="mr-1.5 text-xs dark:text-gray-400 light:text-text-light-muted">{plan.characterName} ·</span>}
          {plan.targetText || meta.label}
        </span>
        <span className={`text-[10px] rounded-full px-1.5 py-0.5 ${status.cls}`}>{status.label}</span>
        {plan.dailyCostGp && plan.dailyCostGp > 0 && (
          <span className="text-[10px] rounded-full bg-amber-500/15 text-amber-500 px-1.5 py-0.5">每日 {plan.dailyCostGp} gp</span>
        )}
      </div>
      <div>
        <div className="flex justify-between text-[11px] dark:text-gray-400 light:text-text-light-muted mb-1">
          <span>{ongoing ? `${progress} 工日（持续）` : `${progress}/${plan.workdayCost} 工日`}</span>
          {plan.kind === 'recuperation' && (
            <span>下次检定还差 {3 - plan.recuperationCounter} 工日</span>
          )}
        </div>
        <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
          <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {plan.recuperationPending && plan.status !== 'revoked' && onChooseRecuperateEffect && (
        <button
          onClick={onChooseRecuperateEffect}
          className="w-full text-xs px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 transition-colors"
        >
          检定完成 · 选择恢复效果（终止一项恢复妨碍状态）
        </button>
      )}
    </div>
  );
}
