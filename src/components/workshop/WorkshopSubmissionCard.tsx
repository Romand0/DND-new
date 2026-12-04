import { Edit, Send, CheckCircle2, XCircle, RotateCcw, Undo2, Sparkles, GitBranch, Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import type { WorkshopActor } from '@/lib/workshopState';
import type { WorkshopSubmission } from '@/types/workshop';
import WorkshopStatusBadge from './WorkshopStatusBadge';

interface Props {
  submission: WorkshopSubmission;
  actor: WorkshopActor;
  onOpenDraft?: (submission: WorkshopSubmission) => void;
  onSubmit?: (submission: WorkshopSubmission) => void;
  onWithdraw?: (submission: WorkshopSubmission) => void;
  onPublish?: (submission: WorkshopSubmission) => void;
  onReview?: (submission: WorkshopSubmission) => void;
  onRevise?: (submission: WorkshopSubmission) => void;
  onResetSeed?: (submission: WorkshopSubmission) => void;
  onBindFlow?: (submission: WorkshopSubmission) => void;
  archived?: boolean;
  onArchive?: (submission: WorkshopSubmission) => void;
  onUnarchive?: (submission: WorkshopSubmission) => void;
  onDelete?: (submission: WorkshopSubmission) => void;
}

function formatTime(ts?: number | null): string {
  if (!ts) return '';
  const date = new Date(ts < 1e12 ? ts * 1000 : ts);
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function summaryText(submission: WorkshopSubmission): string {
  const payload = submission.payload as any;
  if (!payload || typeof payload !== 'object') return '';
  if (submission.kind === 'spell') {
    return `${payload.level ?? 0} 环 · ${payload.school || '未知学派'}`;
  }
  if (submission.kind === 'ability') {
    return payload.category || payload.feature?.category || '技能模板';
  }
  const price = payload.price
    ? `${payload.price.amount ?? 0} ${payload.price.unit ?? 'gp'}`
    : '';
  return [payload.category, price].filter(Boolean).join(' · ');
}

export default function WorkshopSubmissionCard({
  submission,
  actor,
  onOpenDraft,
  onSubmit,
  onWithdraw,
  onPublish,
  onReview,
  onRevise,
  onResetSeed,
  onBindFlow,
  archived = false,
  onArchive,
  onUnarchive,
  onDelete,
}: Props) {
  const isAuthor = submission.authorId === actor.userId;
  const payload = submission.payload as any;
  const description = payload?.description || payload?.feature?.description || '';
  const summary = summaryText(submission);
  const canEditDraft = submission.status === 'draft' && (isAuthor || actor.isDM);
  const canSubmit = submission.status === 'draft' && isAuthor;
  const canWithdraw = submission.status === 'pending' && isAuthor;
  const canReview = submission.status === 'pending' && actor.isDM;
  const canPublish = submission.status === 'draft' && actor.isDM;
  const canRevise =
    (submission.status === 'rejected' || submission.status === 'withdrawn' || submission.status === 'published') &&
    (isAuthor || actor.isDM);
  const canResetSeed = submission.status === 'published' && actor.isDM && !!submission.seedId;
  const canBindFlow = submission.kind === 'spell' && submission.status === 'draft' && !!onBindFlow;
  const isPublished = submission.status === 'published';
  const canArchive = isPublished && actor.isDM && !archived && !!onArchive;
  const canUnarchive = isPublished && actor.isDM && archived && !!onUnarchive;
  const canDeleteItem =
    isPublished &&
    actor.isDM &&
    !!onDelete &&
    !submission.seedId &&
    !String(submission.targetId || '').startsWith('del-');

  const actionClass =
    'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors';

  return (
    <div className="rounded-xl border p-4 dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold truncate dark:text-text-dark light:text-text-light">
              {submission.title}
            </h3>
            <WorkshopStatusBadge status={submission.status} />
            {submission.seedId && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                种子覆盖
              </span>
            )}
            {archived && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400">
                已归档
              </span>
            )}
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-500/10 text-gray-400">
              v{submission.revisionNo}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs dark:text-text-dark-muted light:text-text-light-muted flex-wrap">
            <span>{summary}</span>
            <span>作者 {submission.authorId.slice(0, 8)}</span>
            <span>{formatTime(submission.updatedAt)}</span>
          </div>
          {description && (
            <p className="mt-2 text-xs line-clamp-2 break-words dark:text-text-dark-muted light:text-text-light-muted">
              {description}
            </p>
          )}
          {submission.reviewNote && (
            <p className="mt-2 text-xs text-danger break-words">审核意见：{submission.reviewNote}</p>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {canEditDraft && onOpenDraft && (
          <button
            onClick={() => onOpenDraft(submission)}
            className={`${actionClass} border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary hover:text-primary`}
          >
            <Edit className="w-3.5 h-3.5" /> 继续编辑
          </button>
        )}
        {canSubmit && onSubmit && (
          <button
            onClick={() => onSubmit(submission)}
            className={`${actionClass} bg-primary text-white hover:bg-primary-dark`}
          >
            <Send className="w-3.5 h-3.5" /> 提交审核
          </button>
        )}
        {canWithdraw && onWithdraw && (
          <button
            onClick={() => onWithdraw(submission)}
            className={`${actionClass} border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary hover:text-primary`}
          >
            <Undo2 className="w-3.5 h-3.5" /> 撤回
          </button>
        )}
        {canPublish && onPublish && (
          <button
            onClick={() => onPublish(submission)}
            className={`${actionClass} bg-emerald-600 text-white hover:bg-emerald-500`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> 直接发布
          </button>
        )}
        {canReview && onReview && (
          <button
            onClick={() => onReview(submission)}
            className={`${actionClass} bg-primary text-white hover:bg-primary-dark`}
          >
            <XCircle className="w-3.5 h-3.5" /> 审核
          </button>
        )}
        {canRevise && onRevise && (
          <button
            onClick={() => onRevise(submission)}
            className={`${actionClass} border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary hover:text-primary`}
          >
            <RotateCcw className="w-3.5 h-3.5" /> 修订
          </button>
        )}
        {canBindFlow && (
          <button
            onClick={() => onBindFlow!(submission)}
            className={`${actionClass} border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary hover:text-primary`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            {submission.flowPayload ? '更换流程' : '绑定流程'}
          </button>
        )}
        {canResetSeed && onResetSeed && (
          <button
            onClick={() => onResetSeed(submission)}
            className={`${actionClass} border border-amber-500/40 text-amber-400 hover:bg-amber-500/10`}
          >
            <Sparkles className="w-3.5 h-3.5" /> 恢复种子
          </button>
        )}
        {canArchive && (
          <button
            onClick={() => onArchive!(submission)}
            className={`${actionClass} border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-amber-400 hover:text-amber-400`}
          >
            <Archive className="w-3.5 h-3.5" /> 归档
          </button>
        )}
        {canUnarchive && (
          <button
            onClick={() => onUnarchive!(submission)}
            className={`${actionClass} border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-emerald-400 hover:text-emerald-400`}
          >
            <ArchiveRestore className="w-3.5 h-3.5" /> 恢复
          </button>
        )}
        {canDeleteItem && (
          <button
            onClick={() => onDelete!(submission)}
            className={`${actionClass} border border-danger/40 text-danger hover:bg-danger/10`}
          >
            <Trash2 className="w-3.5 h-3.5" /> 永久删除
          </button>
        )}
      </div>
    </div>
  );
}
