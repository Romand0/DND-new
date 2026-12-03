import type { WorkshopStatus } from '@/types/workshop';
import { WORKSHOP_STATUS_LABELS } from '@/lib/workshopState';

const STATUS_STYLES: Record<WorkshopStatus, string> = {
  draft: 'bg-gray-500/15 text-gray-400',
  pending: 'bg-amber-500/15 text-amber-400',
  published: 'bg-emerald-500/15 text-emerald-400',
  rejected: 'bg-danger/15 text-danger',
  withdrawn: 'bg-gray-500/15 text-gray-500',
};

export default function WorkshopStatusBadge({ status }: { status: WorkshopStatus }) {
  return (
    <span className={`text-[11px] px-2 py-0.5 rounded-full shrink-0 ${STATUS_STYLES[status]}`}>
      {WORKSHOP_STATUS_LABELS[status]}
    </span>
  );
}
