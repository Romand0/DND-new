// 敌对目标选择弹窗：用于「发动时需指定一个敌方目标」的战技（如战斗大师诡诈攻击）。
// 候选由宿主按射程/存活过滤；资源与动作由宿主在确认回调时扣减（取消不损失资源）。
import { X } from 'lucide-react';
import type { Combatant } from '@/types/combat';
import { resolveFeatureCapability } from '@/data/featureCapabilities';

interface Props {
  from: Combatant;
  featureName: string;
  enemies: { id: string; name: string; initiative?: number }[];
  onConfirm: (targetId: string) => void;
  onClose: () => void;
}

export default function FeatureEnemyTargetModal({ from, featureName, enemies, onConfirm, onClose }: Props) {
  const capability = resolveFeatureCapability(featureName);
  const rangeFeet = capability.attackRider?.selfAdvantageOnUse?.rangeFeet;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 light:bg-black/35" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-xl p-4 dark:bg-card-dark light:bg-card-light border dark:border-border-dark light:border-border-light"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold dark:text-text-dark light:text-text-light">{featureName}</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-white/10 light:hover:bg-bg-light-3">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-2">
          发出者：<span className="font-medium dark:text-text-dark light:text-text-light">{from.name}</span>
          {rangeFeet != null ? ` · ${rangeFeet} 尺内` : ''}
        </p>
        {capability.hint && (
          <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-3">{capability.hint}</p>
        )}
        <div className="text-xs font-medium dark:text-text-dark light:text-text-light mb-2">
          选择目标（敌方 · {enemies.length}）
        </div>
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {enemies.length === 0 && (
            <div className="text-xs opacity-60 text-center py-6">附近没有可选择的敌人</div>
          )}
          {enemies.map(e => (
            <button
              key={e.id}
              type="button"
              onClick={() => onConfirm(e.id)}
              className="w-full text-left px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light hover:border-primary/60 hover:bg-primary/5 transition-colors"
            >
              <div className="text-sm font-medium dark:text-text-dark light:text-text-light">{e.name}</div>
              {e.initiative ? <div className="text-xs opacity-60">先攻 {e.initiative}</div> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
