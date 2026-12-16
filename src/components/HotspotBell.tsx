// 悬浮热点铃铛：从屏幕右缘滑出，4s 未交互缩回贴边半露；无遮罩、无全屏弹窗，软式插入不打断原进程
// prefers-reduced-motion 下关闭过渡动画；hover/focus 暂停缩回计时（见 useNotificationHotspot）
import { Bell, CheckCircle2, ClipboardList, Dices, Eye, Gavel, GitPullRequest, Hammer, Package, Sparkles, TrendingUp, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { HotspotState } from '@/hooks/useNotificationHotspot';
import { NOTIFICATION_EVENT_TYPE_LABELS } from '@/types/notification';
import type { NotificationEventType } from '@/types/notification';

const EVENT_ICONS: Partial<Record<NotificationEventType, LucideIcon>> = {
  check_request: Dices,
  check_result: Dices,
  decision_request: Gavel,
  decision_result: Gavel,
  spell_request: Sparkles,
  spell_result: Sparkles,
  task_assigned: ClipboardList,
  downtime_assigned: ClipboardList,
  task_completed: CheckCircle2,
  downtime_completed: CheckCircle2,
  growth_task_assigned: TrendingUp,
  growth_task_submitted: TrendingUp,
  growth_task_reviewed: TrendingUp,
  change_request_submitted: GitPullRequest,
  change_request_reviewed: GitPullRequest,
  spectate_invite: Eye,
  handout_sent: Package,
  workshop_proposal: Hammer,
  workshop_reviewed: Hammer,
  workshop_published: Hammer,
};

export default function HotspotBell(props: HotspotState) {
  const { item, expanded, expand, open, dismiss, hoverStart, hoverEnd } = props;
  if (!item) return null;
  const Icon = EVENT_ICONS[item.eventType] ?? Bell;
  const label = NOTIFICATION_EVENT_TYPE_LABELS[item.eventType] ?? '通知';
  return (
    <div
      className={`fixed z-[70] top-1/2 -translate-y-1/2 transition-transform duration-300 motion-reduce:transition-none ${
        expanded ? 'translate-x-0' : 'translate-x-[calc(100%-1.5rem)]'
      }`}
      style={{ right: 'env(safe-area-inset-right, 0px)' }}
      onMouseEnter={hoverStart}
      onMouseLeave={hoverEnd}
    >
      <div className="flex items-center gap-1 rounded-l-xl border border-r-0 py-2 pl-2 pr-1.5 shadow-lg dark:bg-bg-dark light:bg-card-light dark:border-border-dark light:border-border-light">
        <button
          type="button"
          onClick={() => (expanded ? open() : expand())}
          aria-label={expanded ? `查看热点通知：${item.summary}` : `展开热点通知：${label}`}
          className="flex min-w-0 items-center gap-2 rounded-lg p-1 text-left transition-colors dark:hover:bg-white/10 light:hover:bg-bg-light-2"
        >
          <span className="relative shrink-0">
            <Icon className="h-5 w-5 text-primary" />
            <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-red-500" />
          </span>
          {expanded && (
            <span className="min-w-0">
              <span className="block text-[11px] dark:text-text-dark-muted light:text-text-light-muted">{label}</span>
              <span className="block max-w-[220px] truncate text-xs dark:text-text-dark light:text-text-light">
                {item.summary}
              </span>
            </span>
          )}
        </button>
        {expanded && (
          <button
            type="button"
            onClick={dismiss}
            aria-label="关闭热点提示"
            className="shrink-0 rounded-lg p-1 transition-colors dark:text-text-dark-muted light:text-text-light-muted dark:hover:bg-white/10 light:hover:bg-bg-light-2"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
