// 休整入口关闭裁定弹窗：DM 关闭 portal 时逐个裁定各角色当日进度是否计入
import { useState } from 'react';
import { evaluateDayBudget } from '@/data/downtimeBudget';
import type { DowntimePlan, DowntimeTimeEntry } from '@/types/story';

export interface CloseRulingInput {
  characterId: string;
  characterName: string;
  plan: DowntimePlan;
  entries: DowntimeTimeEntry[];
  /** 关闭时角色独立计时器所在天（当日） */
  currentDay: number;
}

interface Props {
  inputs: CloseRulingInput[];
  onClose: () => void;
  /** decisions：characterId → 当日是否计入；调用方据此结算并撤回计划 */
  onResolve: (decisions: Record<string, boolean>) => void;
}

export default function DowntimeCloseDialog({ inputs, onClose, onResolve }: Props) {
  const [decisions, setDecisions] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(inputs.map(i => [i.characterId, true]))
  );

  function rowEligibility(input: CloseRulingInput): { eligible: boolean; minutes: number } {
    const budget = evaluateDayBudget(input.entries, input.currentDay);
    return { eligible: budget.creditedWorkdays > 0, minutes: budget.nonDowntimeMinutes };
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-xl dark:bg-bg-dark light:bg-bg-light p-4 space-y-3 max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">关闭休整入口 · 当日进度裁定</h3>
        <p className="text-xs dark:text-gray-400 light:text-text-light-muted">
          以下角色有进行中的休整计划。逐个裁定其当日进度是否计入；裁定后计划撤回（保留累计进度），隔离态释放。
        </p>
        <div className="space-y-2">
          {inputs.map(input => {
            const { eligible, minutes } = rowEligibility(input);
            return (
              <div key={input.characterId} className="rounded-lg border dark:border-border-dark light:border-border-light p-2 space-y-1.5">
                <div className="text-sm font-medium dark:text-text-dark light:text-text-light">
                  {input.characterName}
                  <span className="ml-2 text-xs dark:text-gray-400 light:text-text-light-muted">{input.plan.targetText}</span>
                </div>
                <div className="text-[11px] dark:text-gray-400 light:text-text-light-muted">
                  进度 {input.plan.progressWorkdays}/{input.plan.workdayCost} 工日 · 当日非休整 {Math.floor(minutes / 60)} 小时
                  {eligible ? '（当日可记 1 工日）' : '（当日超 16h，本就 0 进度）'}
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setDecisions(d => ({ ...d, [input.characterId]: true }))}
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${decisions[input.characterId] ? 'border-primary text-primary bg-primary/10' : 'dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted'}`}
                  >
                    计入当日
                  </button>
                  <button
                    onClick={() => setDecisions(d => ({ ...d, [input.characterId]: false }))}
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${!decisions[input.characterId] ? 'border-primary text-primary bg-primary/10' : 'dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted'}`}
                  >
                    不计入
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="text-xs px-3 py-1.5 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted">
            取消
          </button>
          <button
            onClick={() => onResolve(decisions)}
            className="text-xs px-3 py-1.5 rounded-lg bg-primary text-white"
          >
            确认关闭
          </button>
        </div>
      </div>
    </div>
  );
}
