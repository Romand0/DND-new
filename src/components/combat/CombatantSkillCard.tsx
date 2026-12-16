import { ChevronDown, ChevronUp, Play, Sparkles } from 'lucide-react';
import type { Feature } from '@/types/character';

export interface CombatantSkillPool {
  available: number;
  max: number;
  cost: number;
  restKind?: 'short' | 'long';
}

export interface CombatantSkillCardProps {
  feature: Feature;
  /** 激活规格标签：动作 / 附赠动作 / 反应 / 自由 */
  activationLabel: string | null;
  /** 能力路由器展示说明 */
  capabilityHint?: string;
  /** 容器特性的已选形态标签 */
  containerFormLabel?: string;
  /** 容器特性未预选形态时的提示 */
  containerUnchosenHint?: string;
  /** 资源池；null = 池量不可得（玩家投影/无战斗记录） */
  pool: CombatantSkillPool | null;
  /** 是否存在池语义（区分「无需池」与「池量未同步」） */
  hasPoolSemantics: boolean;
  expanded: boolean;
  /** 非空 = 「使用」按钮禁用并展示该原因 */
  disabledReason: string | null;
  onToggle: () => void;
  onUse: () => void;
}

const ACTIVATION_CHIP: Record<string, string> = {
  动作: 'bg-primary/10 text-primary',
  附赠动作: 'bg-violet-500/15 text-violet-500',
  反应: 'bg-sky-500/15 text-sky-500',
  自由: 'bg-gray-500/15 text-gray-500',
};

// 纯展示组件：不读 store、不触发结算；展开态与数据全部由 CombatantInfoPanel 传入。
export default function CombatantSkillCard({
  feature,
  activationLabel,
  capabilityHint,
  containerFormLabel,
  containerUnchosenHint,
  pool,
  hasPoolSemantics,
  expanded,
  disabledReason,
  onToggle,
  onUse,
}: CombatantSkillCardProps) {
  const bodyId = `skill-body-${feature.id ?? feature.name}`;
  const activationChip = activationLabel ? ACTIVATION_CHIP[activationLabel] ?? ACTIVATION_CHIP['自由'] : '';
  const exhausted = !!pool && pool.available < pool.cost;
  const poolPct = pool && pool.max > 0 ? Math.min(100, Math.max(0, (pool.available / pool.max) * 100)) : 0;
  const restLabel = pool?.restKind === 'short' ? '短休恢复' : pool?.restKind === 'long' ? '长休恢复' : null;
  const cost = pool?.cost ?? Math.max(1, Math.floor(feature.cost ?? 1));

  return (
    <div data-skill-card data-skill-expanded={expanded ? 'true' : 'false'} className={expanded ? 'col-span-2' : ''}>
      <div
        className={`rounded-lg border overflow-hidden transition-colors ${
          expanded
            ? 'border-primary/30 dark:bg-primary/[0.04] light:bg-primary/[0.04]'
            : 'dark:border-border-dark light:border-border-light dark:bg-bg-dark-2 light:bg-bg-light-2'
        }`}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={bodyId}
          className="w-full text-left px-2.5 py-2 transition-transform active:scale-[0.99]"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="truncate flex-1 text-xs font-medium dark:text-text-dark light:text-text-light">
              {feature.name}
            </span>
            {containerFormLabel && (
              <span className="flex-shrink-0 text-[10px] text-accent" data-container-form={containerFormLabel}>
                {containerFormLabel}
              </span>
            )}
            {pool ? (
              <span
                data-skill-pool
                className={`flex-shrink-0 tabular-nums text-[10px] ${exhausted ? 'text-danger' : 'text-accent'}`}
              >
                {pool.available}/{pool.max}
              </span>
            ) : hasPoolSemantics ? (
              <span className="flex-shrink-0 text-[10px] dark:text-text-dark-muted light:text-text-light-muted">
                池量未同步
              </span>
            ) : null}
            {activationLabel && (
              <span
                data-skill-activation
                className={`flex-shrink-0 text-[10px] px-1 py-0.5 rounded ${activationChip}`}
              >
                {activationLabel}
              </span>
            )}
            {expanded
              ? <ChevronUp className="w-3.5 h-3.5 flex-shrink-0 opacity-60" />
              : <ChevronDown className="w-3.5 h-3.5 flex-shrink-0 opacity-60" />}
          </span>
        </button>

        {expanded && (
          <div id={bodyId} className="px-2.5 pb-2.5 space-y-2">
            <p className="text-xs leading-relaxed whitespace-pre-wrap dark:text-text-dark-muted light:text-text-light-muted">
              {feature.description?.trim() || '暂无描述'}
            </p>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              {activationLabel && <span className={`px-1.5 py-0.5 rounded ${activationChip}`}>{activationLabel}</span>}
              <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 dark:text-text-dark light:text-text-light">
                消耗 {cost}
              </span>
              {restLabel && (
                <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 dark:text-text-dark light:text-text-light">
                  {restLabel}
                </span>
              )}
              {!hasPoolSemantics && (
                <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 dark:text-text-dark-muted light:text-text-light-muted">
                  无资源池
                </span>
              )}
            </div>

            {hasPoolSemantics && (
              <div className="space-y-1">
                {pool ? (
                  <>
                    <div className="flex items-center justify-between text-[10px] dark:text-text-dark-muted light:text-text-light-muted">
                      <span>资源池</span>
                      <span className={exhausted ? 'text-danger' : 'text-accent'}>{pool.available}/{pool.max}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
                      <div
                        className={`h-full transition-all ${exhausted ? 'bg-danger' : 'bg-primary'}`}
                        style={{ width: `${poolPct}%` }}
                      />
                    </div>
                  </>
                ) : (
                  <div className="text-[10px] dark:text-text-dark-muted light:text-text-light-muted">池量未同步</div>
                )}
              </div>
            )}

            {containerUnchosenHint && (
              <div className="rounded bg-amber-500/10 px-1.5 py-1 text-[10px] text-amber-500">
                {containerUnchosenHint}
              </div>
            )}

            {capabilityHint && (
              <div className="flex items-start gap-1 text-[10px] leading-relaxed dark:text-text-dark-muted light:text-text-light-muted">
                <Sparkles className="w-3 h-3 flex-shrink-0 mt-0.5 text-primary" />
                <span>{capabilityHint}</span>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-skill-use
                disabled={!!disabledReason}
                onClick={(event) => {
                  event.stopPropagation();
                  onUse();
                }}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  disabledReason
                    ? 'bg-gray-200/60 dark:bg-gray-700/50 text-gray-400 dark:text-gray-500 cursor-not-allowed'
                    : 'bg-primary text-white hover:bg-primary/90 active:scale-[0.98]'
                }`}
              >
                <Play className="w-3 h-3" />
                使用
              </button>
              {disabledReason && <span className="text-[10px] text-danger">{disabledReason}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
