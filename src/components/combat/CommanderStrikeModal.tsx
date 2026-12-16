import { useState } from 'react';
import { X, Swords } from 'lucide-react';
import type { Combatant } from '@/types/combat';

interface Props {
  /** 战斗大师（发起指挥者） */
  from: Combatant;
  combatants: Combatant[];
  onConfirm: (allyId: string, targetId: string) => void;
  onClose: () => void;
}

/**
 * 指挥官奇袭：攻击动作内入口（放弃一次攻击 + 附赠动作 + 1 粒卓越骰）。
 * 选定盟友与目标后生成盟友的「反应武器攻击」机会，攻击流程复用通用反应队列；
 * 卓越骰骰面值在盟友命中后的伤害弹窗追加入账（本弹窗只负责扣骰与授权）。
 */
export default function CommanderStrikeModal({ from, combatants, onConfirm, onClose }: Props) {
  const allies = combatants.filter(c => c.id !== from.id && !c.isDead && !!c.isPc === !!from.isPc);
  const enemies = combatants.filter(c => !c.isDead && !!c.isPc !== !!from.isPc);
  const [allyId, setAllyId] = useState<string>(allies[0]?.id ?? '');
  const [targetId, setTargetId] = useState<string>(enemies[0]?.id ?? '');
  const valid = !!allyId && !!targetId;

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 light:bg-black/35 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="rounded-xl w-full max-w-xs p-4 space-y-3 dark:bg-bg-dark-2 light:bg-bg-light"
        onClick={(e) => e.stopPropagation()}
        data-testid="commander-strike-modal"
      >
        <div className="flex items-center gap-2">
          <Swords className="w-4 h-4 text-primary" />
          <span className="text-sm font-medium dark:text-text-dark light:text-text-light">指挥官奇袭</span>
          <button onClick={onClose} className="ml-auto p-1 rounded dark:hover:bg-bg-dark light:hover:bg-bg-light-3 dark:text-text-dark-muted light:text-text-light-muted">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="text-xs leading-5 dark:text-text-dark-muted light:text-text-light-muted">
          放弃一次攻击并使用附赠动作、消耗 1 粒卓越骰，指定盟友立即用反应发动一次武器攻击；命中时在伤害弹窗追加剧中的卓越骰。
        </div>
        <div className="space-y-1">
          <div className="text-xs font-medium dark:text-text-dark light:text-text-light">选择盟友</div>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {allies.length === 0 && <div className="text-xs text-amber-500">没有可选盟友</div>}
            {allies.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setAllyId(c.id)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                  allyId === c.id
                    ? 'border-primary bg-primary/10 dark:text-text-dark light:text-text-light'
                    : 'dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:border-primary/50'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-xs font-medium dark:text-text-dark light:text-text-light">选择攻击目标</div>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {enemies.length === 0 && <div className="text-xs text-amber-500">没有可选敌对目标</div>}
            {enemies.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setTargetId(c.id)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                  targetId === c.id
                    ? 'border-primary bg-primary/10 dark:text-text-dark light:text-text-light'
                    : 'dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:border-primary/50'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
        <button
          onClick={() => valid && onConfirm(allyId, targetId)}
          disabled={!valid}
          className="w-full py-2 text-sm rounded-lg bg-primary text-white disabled:opacity-40 disabled:cursor-not-allowed"
        >
          确认指挥
        </button>
      </div>
    </div>
  );
}
