// 休整日预算纯引擎：以日为单位的 24h 预算，非休整耗时 ≤16h 记 1 工日（8h）。
// 无 IO；工日总数始终由 entries 逐日派生，不另存计数器。
import type { CharacterDowntimeState, DowntimeTimeEntry, DowntimeTimeSource } from '@/types/story';

export const MINUTES_PER_DAY = 1440;
/** 一个工日 = 一日内累计 8 小时休整工时 */
export const DOWNTIME_WORK_MINUTES = 480;
/** 明确的非休整耗时上限：一日 24h 中留出 8h 休整，即最多 16h */
export const MAX_NON_DOWNTIME_MINUTES = 960;

export interface DayBudget {
  day: number;
  nonDowntimeMinutes: number;
  /** 0 或 1：非休整耗时 ≤16h 记 1 工日，否则 0 */
  creditedWorkdays: number;
  overBudget: boolean;
}

export function evaluateDayBudget(entries: DowntimeTimeEntry[], day: number): DayBudget {
  const nonDowntimeMinutes = (entries ?? [])
    .filter(e => e.downtimeDay === day)
    .reduce((sum, e) => sum + Math.max(0, e.minutes || 0), 0);
  const overBudget = nonDowntimeMinutes > MAX_NON_DOWNTIME_MINUTES;
  return {
    day,
    nonDowntimeMinutes,
    creditedWorkdays: overBudget ? 0 : 1,
    overBudget,
  };
}

export function totalCreditedWorkdays(entries: DowntimeTimeEntry[], days: number): number {
  const d = Math.max(0, Math.floor(days));
  let total = 0;
  for (let day = 1; day <= d; day++) {
    total += evaluateDayBudget(entries, day).creditedWorkdays;
  }
  return total;
}

/** 追加一条非休整耗时条目（返回新状态，不修改入参）。条目记在 ongoing 日 = timerDays + 1（已结算天数不含当日） */
export function recordTimeEntry(
  state: CharacterDowntimeState,
  source: DowntimeTimeSource,
  minutes: number,
  note?: string,
  idle?: string,
): CharacterDowntimeState {
  const min = Math.max(0, Math.round(minutes));
  if (min <= 0) return state;
  const day = Math.max(1, (state.timerDays ?? 0) + 1);
  return {
    ...state,
    entries: [
      ...(state.entries ?? []),
      {
        id: idle ?? crypto.randomUUID(),
        downtimeDay: day,
        minutes: min,
        source,
        ...(note ? { note } : {}),
      },
    ],
  };
}

/** 当前 ongoing 日编号（1-based）：已结算 timerDays 天，正在进行的第 timerDays + 1 天 */
export function currentDowntimeDay(state: Pick<CharacterDowntimeState, 'timerDays'>): number {
  return Math.max(1, (state.timerDays ?? 0) + 1);
}

/** 某角色当日已记非休整分钟数（按 ongoing 日过滤 entries；entries 接受投影/客户端的精简形态） */
export function todayNonDowntimeMinutes(
  state: Pick<CharacterDowntimeState, 'timerDays'> & { entries?: { downtimeDay: number; minutes: number }[] },
): number {
  const day = currentDowntimeDay(state);
  return (state.entries ?? [])
    .filter(e => e.downtimeDay === day)
    .reduce((sum, e) => sum + Math.max(0, e.minutes || 0), 0);
}

/**
 * 今日剩余可用时间（分钟）：min(距当日 24 时, 16h 预算 − 当日已记非休整)，下限 0。
 * 在该额度内消耗时间不影响当日结算（工日记账）。
 */
export function remainingUsableMinutes(
  hour: number,
  minute: number,
  todayNonDowntime: number,
): number {
  const cur = hour * 60 + minute;
  const untilMidnight = cur === 0 ? MINUTES_PER_DAY : MINUTES_PER_DAY - cur;
  const budgetLeft = MAX_NON_DOWNTIME_MINUTES - Math.max(0, Math.round(todayNonDowntime));
  return Math.max(0, Math.min(untilMidnight, budgetLeft));
}

/** 「X 时 X 分」展示格式（分钟 → 小时+分钟） */
export function formatHoursMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return `${Math.floor(m / 60)} 时 ${m % 60} 分`;
}

/** 推进角色独立计时器（仅改 timerDays，不触碰团队游戏时钟） */
export function advanceTimer(state: CharacterDowntimeState, days: number): CharacterDowntimeState {
  const d = Math.max(0, Math.floor(days));
  if (d === 0) return state;
  return { ...state, timerDays: Math.max(0, state.timerDays) + d };
}

export function createDowntimeState(characterId: string, isolated = true): CharacterDowntimeState {
  return { characterId, isolated, timerDays: 0, entries: [] };
}

export function setIsolated(state: CharacterDowntimeState, isolated: boolean): CharacterDowntimeState {
  return { ...state, isolated };
}

/** 解析施法时间文本为分钟数（如「1 小时」「10 分钟」）；动作/回合/反应级无法计时的返回 0 */
export function parseCastingTimeMinutes(text: string): number {
  const t = String(text ?? '');
  let minutes = 0;
  const hour = t.match(/(\d+)\s*小时/);
  if (hour) minutes += parseInt(hour[1], 10) * 60;
  const min = t.match(/(\d+)\s*分钟/);
  if (min) minutes += parseInt(min[1], 10);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 0;
}
