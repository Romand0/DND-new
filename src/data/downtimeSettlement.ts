// 休整计划结算纯引擎：DM 推进休整场景天数时逐日调用。
// 口径与 downtimeBudget 同源：非休整 ≤16h 记 1 工日；每日支出逐日扣除，欠费当日 0 进度；
// 休养计划每累计 3 工日触发一次检定；progress 达标即完成，多日连推不超结。
import type { DowntimePlan, DowntimeTimeEntry } from '@/types/story';
import { evaluateDayBudget } from '@/data/downtimeBudget';

/** 休养检定触发阈值：每完成 3 个计费工日触发一次检定与效果选择 */
export const RECUPERATION_TRIGGER_WORKDAYS = 3;

export interface SettlementInput {
  entries: DowntimeTimeEntry[];
  /** 结算对象日（1-based，通常为独立计时器推进后的当前天） */
  day: number;
  plan: DowntimePlan;
  /** 结算时角色的 gp 余额 */
  characterGp: number;
}

export interface SettlementResult {
  /** 本日是否记 1 工日 */
  credited: boolean;
  /** credit 为 0 的原因 */
  reason: 'overBudget' | 'insufficientFunds' | null;
  /** 本日实际扣除的支出（欠费或 0 支出时为 0） */
  gpSpent: number;
  /** 结算后的计划（纯函数，未完成/未欠费时仅更新 progress 与 counter） */
  plan: DowntimePlan;
  /** 本日结算使计划达标完成 */
  completed: boolean;
  /** 休养计划本日累计满 3 工日，需发起检定并解锁效果选择 */
  needsRecuperationCheck: boolean;
}

function clampProgress(plan: DowntimePlan, progress: number): DowntimePlan {
  // 持续型计划（profession/recuperation）无完成上限：progress 不封顶
  if (plan.ongoing) return { ...plan, progressWorkdays: progress };
  const capped = Math.min(progress, plan.workdayCost);
  return { ...plan, progressWorkdays: capped };
}

export function settlePlanDay(input: SettlementInput): SettlementResult {
  const { entries, day, plan, characterGp } = input;
  const budget = evaluateDayBudget(entries, day);
  const dailyCost = Math.max(0, Math.round(plan.dailyCostGp ?? 0));
  const fundable = characterGp >= dailyCost;

  if (!fundable) {
    return {
      credited: false,
      reason: 'insufficientFunds',
      gpSpent: 0,
      plan,
      completed: false,
      needsRecuperationCheck: false,
    };
  }

  const credited = budget.creditedWorkdays > 0;
  const reason = credited ? null : 'overBudget';
  let progress = plan.progressWorkdays + (credited ? 1 : 0);
  let counter = plan.recuperationCounter + (credited && plan.kind === 'recuperation' ? 1 : 0);
  let needsRecuperationCheck = false;
  if (counter >= RECUPERATION_TRIGGER_WORKDAYS) {
    counter -= RECUPERATION_TRIGGER_WORKDAYS;
    needsRecuperationCheck = true;
  }

  const progressed = clampProgress(plan, progress);
  progress = progressed.progressWorkdays;
  const completed = !plan.ongoing && progress >= plan.workdayCost;

  return {
    credited,
    reason,
    gpSpent: dailyCost,
    plan: {
      ...progressed,
      recuperationCounter: counter,
      recuperationPending: plan.recuperationPending || needsRecuperationCheck,
      status: completed ? 'completed' : plan.status,
    },
    completed,
    // 完成日的最后一次休养触发照常生效：玩家选完恢复效果后计划才归档
    needsRecuperationCheck,
  };
}

/** 推进多天：纯结算序列（内部虚拟余额逐日判定欠费），扣费与进度落库由调用方按返回结果一次执行 */
export interface MultiDaySettlement {
  results: SettlementResult[];
  finalPlan: DowntimePlan;
  totalGpSpent: number;
  completed: boolean;
  /** 是否存在需发起检定的休养触发（完成日之后不再触发） */
  needsRecuperationCheck: boolean;
}

export function settlePlanDays(
  entries: DowntimeTimeEntry[],
  fromDay: number,
  days: number,
  plan: DowntimePlan,
  characterGp: number,
): MultiDaySettlement {
  const totalDays = Math.max(0, Math.floor(days));
  const results: SettlementResult[] = [];
  let current = plan;
  let gp = Math.max(0, characterGp);
  let completed = false;
  let needsCheck = false;
  for (let i = 0; i < totalDays; i++) {
    const day = Math.max(1, Math.floor(fromDay)) + i;
    if (completed) {
      // 完成后剩余天数仅扣每日支出，不再累计进度与休养触发
      const cost = Math.max(0, Math.round(current.dailyCostGp ?? 0));
      const paid = cost > 0 && gp >= cost;
      if (paid) gp -= cost;
      results.push({ credited: false, reason: null, gpSpent: paid ? cost : 0, plan: current, completed: false, needsRecuperationCheck: false });
      continue;
    }
    const res = settlePlanDay({ entries, day, plan: current, characterGp: gp });
    gp -= res.gpSpent;
    results.push(res);
    current = res.plan;
    if (res.needsRecuperationCheck) needsCheck = true;
    if (res.completed) completed = true;
  }
  return {
    results,
    finalPlan: current,
    totalGpSpent: results.reduce((sum, r) => sum + r.gpSpent, 0),
    completed,
    needsRecuperationCheck: needsCheck,
  };
}
