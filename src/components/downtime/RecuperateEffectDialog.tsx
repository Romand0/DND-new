// 休养恢复效果选择弹窗：恢复妨碍名单 ∩ 角色活跃状态，择一自动终止（无需 DM 批准）
import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { characterStore } from '@/data/characterStore';
import { isRecoveryBlockingStatusId } from '@/data/recoveryBlockingRules';
import { chooseRecuperateEffect } from '@/lib/downtimePortalApi';

interface Props {
  characterId: string;
  onClose: () => void;
  onDone: (statusName: string) => void | Promise<void>;
}

interface StatusInstance {
  instanceId: string;
  definitionId: string;
  name?: string;
  isActive?: boolean;
}

export default function RecuperateEffectDialog({ characterId, onClose, onDone }: Props) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  const candidates = useMemo(() => {
    const char = characterStore.get(characterId);
    const statuses: StatusInstance[] = Array.isArray(char?.statuses) ? (char!.statuses as StatusInstance[]) : [];
    return statuses.filter(s => s.isActive !== false && isRecoveryBlockingStatusId(String(s.definitionId ?? '')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId, tick]);

  async function choose(instance: StatusInstance) {
    setSending(true);
    setError('');
    try {
      const res = await chooseRecuperateEffect({ characterId, instanceId: instance.instanceId });
      characterStore.updateCharacterStatus(characterId, instance.instanceId, 'end');
      await onDone(res.statusName || String(instance.name ?? '恢复妨碍状态'));
    } catch (e: any) {
      setError(e?.message || '效果选择失败，请重试');
      setSending(false);
      setTick(n => n + 1);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-xl dark:bg-bg-dark light:bg-bg-light p-4 space-y-3"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">选择恢复效果</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-500"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-xs dark:text-gray-400 light:text-text-light-muted">
          休养检定通过：自动终止一项「妨碍恢复生命值」的状态。
        </p>
        {candidates.length === 0 ? (
          <p className="text-xs dark:text-gray-400 light:text-text-light-muted">
            角色身上没有恢复妨碍名单中的活跃状态——可与 DM 确认后撤回该效果机会。
          </p>
        ) : (
          <div className="space-y-1.5">
            {candidates.map(s => (
              <button
                key={s.instanceId}
                onClick={() => void choose(s)}
                disabled={sending}
                className="w-full text-left text-sm px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-rose-400 hover:bg-rose-500/5 disabled:opacity-50 transition-colors"
              >
                {s.name || s.definitionId}
                <span className="ml-2 text-[10px] text-gray-400">终止后生命恢复恢复正常</span>
              </button>
            ))}
          </div>
        )}
        {error && <p className="text-xs text-red-500">{error}</p>}
      </div>
    </div>
  );
}
