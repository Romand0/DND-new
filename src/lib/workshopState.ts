import type { WorkshopStatus, WorkshopSubmission } from '@/types/workshop';

export const WORKSHOP_STATUSES: WorkshopStatus[] = [
  'draft',
  'pending',
  'published',
  'rejected',
  'withdrawn',
];

export const WORKSHOP_STATUS_LABELS: Record<WorkshopStatus, string> = {
  draft: '草稿',
  pending: '待审核',
  published: '已发布',
  rejected: '已驳回',
  withdrawn: '已撤回',
};

/**
 * 允许的迁移。rejected/withdrawn 再次提交时由服务端克隆为新版本 pending，
 * 旧版本保持原状态，因此这里保留 pending 目标便于前端复用同一提交动作。
 */
export const ALLOWED_TRANSITIONS: Record<WorkshopStatus, WorkshopStatus[]> = {
  draft: ['pending', 'published'],
  pending: ['published', 'rejected', 'withdrawn'],
  published: [],
  rejected: ['draft', 'pending'],
  withdrawn: ['draft', 'pending'],
};

export interface WorkshopActor {
  userId: string;
  isDM: boolean;
}

export function canTransition(
  from: WorkshopStatus,
  to: WorkshopStatus,
  actor: WorkshopActor,
  isAuthor: boolean,
): boolean {
  if (!ALLOWED_TRANSITIONS[from]?.includes(to)) return false;
  if (to === 'published') return actor.isDM;
  if (to === 'rejected') return actor.isDM;
  if (to === 'withdrawn') return isAuthor;
  if (to === 'pending') return isAuthor || actor.isDM;
  if (to === 'draft') return isAuthor || actor.isDM;
  return false;
}

export function assertTransition(
  from: WorkshopStatus,
  to: WorkshopStatus,
  actor: WorkshopActor,
  isAuthor: boolean,
): void {
  if (!canTransition(from, to, actor, isAuthor)) {
    throw new Error(`不允许的状态迁移: ${from} -> ${to}`);
  }
}

export function isEditable(status: WorkshopStatus): boolean {
  return status === 'draft';
}

export function isVisibleTo(
  submission: Pick<WorkshopSubmission, 'status' | 'authorId'>,
  actor: WorkshopActor,
): boolean {
  if (submission.status === 'published') return true;
  return actor.isDM || submission.authorId === actor.userId;
}

export function canWithdraw(
  submission: Pick<WorkshopSubmission, 'status' | 'authorId'>,
  actor: WorkshopActor,
): boolean {
  return submission.status === 'pending' && submission.authorId === actor.userId;
}

export function canReview(submission: Pick<WorkshopSubmission, 'status'>, actor: WorkshopActor): boolean {
  return actor.isDM && submission.status === 'pending';
}

export function canPublishDirect(
  submission: Pick<WorkshopSubmission, 'status' | 'authorId'>,
  actor: WorkshopActor,
): boolean {
  return actor.isDM && submission.status === 'draft';
}

export function needsReviewNote(status: WorkshopStatus, action: 'approve' | 'reject'): boolean {
  return status === 'pending' && action === 'reject';
}
