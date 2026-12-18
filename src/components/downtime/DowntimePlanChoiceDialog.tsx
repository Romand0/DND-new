// 休整规划选择弹窗（第 2 天规划任务）：玩家答复 plan_request 信箱消息
// 继续此活动 = 仅关闭弹窗；换个活动 = 服务端撤回进行中计划（隔离/计时保留），父级跳转玩家休整页重新声明。
import { useState } from 'react';
import { X } from 'lucide-react';
import type { PlanRequestPayload } from '@/types/roundTable';
import { decideDowntimePlanRequest } from '@/lib/downtimePortalApi';
import { DOWNTIME_KIND_LABEL } from './DowntimeDeclareFlow';

interface Props {
  /** 信箱消息 id（答复 replyTo） */
  messageId: string;
  payload: PlanRequestPayload;
  onClose: () => void;
  /** 答复成功后回调（switch 时父级跳转 /player/downtime） */
  onDecided: (choice: 'continue' | 'switch') => void;
}

export default function DowntimePlanChoiceDialog({ messageId, payload, onClose, onDecided }: Props) {
  const [sending, setSending] = useState<'continue' | 'switch' | null>(null);
  const [error, setError] = useState('');

  const snapshot = payload.planSnapshot;
  const kind = snapshot.kind && snapshot.kind in DOWNTIME_KIND_LABEL ? snapshot.kind : null;
  const workdayCost = Number(snapshot.workdayCost) || 0;
  const progress = Math.max(0, Math.floor(Number(snapshot.progressWorkdays) || 0));
  const dailyCost = Math.max(0, Math.floor(Number(snapshot.dailyCostGp) || 0));

  const decide = async (choice: 'continue' | 'switch') => {
    setSending(choice);
    setError('');
    try {
      await decideDowntimePlanRequest({ replyTo: messageId, choice });
      onDecided(choice);
    } catch (e: any) {
      setError(e?.message || '答复失败，请重试');
      setSending(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-xl dark:bg-bg-dark light:bg-bg-light p-4 space-y-3"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">休整期规划</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-500"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-xs dark:text-gray-400 light:text-text-light-muted">
          {payload.characterName} 昨天在休整期进行「{kind ? DOWNTIME_KIND_LABEL[kind] : snapshot.kind || '活动'}」，今天继续吗？
        </p>
        <div className="rounded-lg border dark:border-border-dark light:border-border-light p-2.5 text-xs space-y-1 dark:text-text-dark light:text-text-light">
          <p>{snapshot.targetText || (kind ? DOWNTIME_KIND_LABEL[kind] : '休整活动')}</p>
          <p className="dark:text-gray-400 light:text-text-light-muted">
            进度 {progress}/{workdayCost} 工日{dailyCost > 0 ? ` · 每日支出 ${dailyCost} gp` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void decide('continue')}
            disabled={sending !== null}
            className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
          >
            {sending === 'continue' ? '提交中…' : '继续此活动'}
          </button>
          <button
            onClick={() => void decide('switch')}
            disabled={sending !== null}
            className="flex-1 rounded-lg border dark:border-border-dark light:border-border-light px-3 py-2 text-sm font-medium dark:text-text-dark light:text-text-light hover:border-amber-400 hover:bg-amber-500/5 disabled:opacity-50 transition-colors"
          >
            {sending === 'switch' ? '提交中…' : '换个活动'}
          </button>
        </div>
        <p className="text-[10px] dark:text-gray-500 light:text-text-light-muted">
          换个活动会结束当前计划（已投入的工日记录保留），跳转休整页重新声明。
        </p>
        {error && <p className="text-xs text-red-500">{error}</p>}
      </div>
    </div>
  );
}
