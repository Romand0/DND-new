import { useState } from 'react';
import { X, Check, XCircle } from 'lucide-react';
import workshopStore from '@/data/workshopStore';
import type { WorkshopSubmission } from '@/types/workshop';
import WorkshopStatusBadge from './WorkshopStatusBadge';

interface Props {
  submission: WorkshopSubmission;
  onClose: () => void;
  onResolved: () => void;
}

export default function ReviewPanel({ submission, onClose, onResolved }: Props) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState('');
  const payload = submission.payload as any;

  const handleReview = async (action: 'approve' | 'reject') => {
    if (action === 'reject' && !note.trim()) {
      setError('驳回必须填写审核意见');
      return;
    }
    setSaving(action);
    setError('');
    try {
      await workshopStore.review(submission.id, action, note.trim() || undefined);
      onResolved();
      onClose();
    } catch (e: any) {
      setError(e.message || '审核失败');
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 light:bg-black/35 flex items-center justify-center z-50 p-4">
      <div className="w-full max-w-lg rounded-xl border dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b dark:border-border-dark light:border-border-light">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-lg font-bold truncate dark:text-text-dark light:text-text-light">
              审核提案
            </h2>
            <WorkshopStatusBadge status={submission.status} />
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {error && <div className="p-3 rounded-lg bg-danger/20 text-danger text-sm">{error}</div>}

          <div>
            <h3 className="font-semibold dark:text-text-dark light:text-text-light">{submission.title}</h3>
            <p className="mt-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">
              {submission.kind === 'equipment' ? '装备' : submission.kind === 'spell' ? '法术' : '技能模板'}
              {' · '}v{submission.revisionNo}
              {' · '}作者 {submission.authorId.slice(0, 8)}
            </p>
          </div>

          {payload?.name && (
            <div className="rounded-lg border p-3 dark:border-border-dark light:border-border-light">
              <div className="text-sm font-medium dark:text-text-dark light:text-text-light">
                {payload.name}
              </div>
              {payload.category && (
                <div className="text-xs mt-1 dark:text-text-dark-muted light:text-text-light-muted">
                  {payload.category}{payload.subtype ? ` · ${payload.subtype}` : ''}
                </div>
              )}
              {payload.description && (
                <p className="mt-2 text-xs whitespace-pre-wrap break-words dark:text-text-dark-muted light:text-text-light-muted">
                  {payload.description}
                </p>
              )}
            </div>
          )}

          <label className="block">
            <span className="text-sm font-medium dark:text-text-dark light:text-text-light">
              审核意见
            </span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="驳回时必须填写；批准可留空"
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-transparent outline-none resize-y dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
            />
          </label>
        </div>

        <div className="flex gap-3 px-5 py-4 border-t dark:border-border-dark light:border-border-light">
          <button
            onClick={() => handleReview('reject')}
            disabled={saving !== null}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-danger text-white hover:bg-danger/80 disabled:opacity-50"
          >
            <XCircle className="w-4 h-4" /> {saving === 'reject' ? '驳回中...' : '驳回'}
          </button>
          <button
            onClick={() => handleReview('approve')}
            disabled={saving !== null}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Check className="w-4 h-4" /> {saving === 'approve' ? '发布中...' : '批准发布'}
          </button>
        </div>
      </div>
    </div>
  );
}
