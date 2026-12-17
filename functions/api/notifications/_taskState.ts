// 任务类通知的源表实时状态判定：通知行是索引层，「未完成」以源表当前状态为准
// table_messages（task_/downtime_）：status pending/processing 算未完成（answered/cancelled 算完成）
// growth_tasks（growth_task_）：status open/in_progress/review 算未完成（done/rejected/cancelled 算完成）
export const TASK_NOTIFICATION_EVENT_TYPES = [
  'task_assigned',
  'task_completed',
  'downtime_assigned',
  'downtime_completed',
  'growth_task_assigned',
  'growth_task_submitted',
  'growth_task_reviewed',
] as const;

const TASK_EVENT_TYPE_SET = new Set<string>(TASK_NOTIFICATION_EVENT_TYPES);

export function isTaskNotificationEventType(eventType: string): boolean {
  return TASK_EVENT_TYPE_SET.has(eventType);
}

export interface TaskSourceRow {
  id: string;
  event_type: string;
  source_type: string;
  source_id: string;
}

const SOURCE_CHUNK = 50;

async function collectPending(
  env: { DB: D1Database },
  tableIds: string[],
  growthIds: string[],
): Promise<{ tablePending: Map<string, boolean>; growthPending: Map<string, boolean> }> {
  const tablePending = new Map<string, boolean>();
  for (let i = 0; i < tableIds.length; i += SOURCE_CHUNK) {
    const chunk = tableIds.slice(i, i + SOURCE_CHUNK);
    const res = await env.DB
      .prepare(`SELECT id, status FROM table_messages WHERE id IN (${chunk.map(() => '?').join(',')})`)
      .bind(...chunk)
      .all<{ id: string; status: string }>();
    for (const row of res.results ?? []) {
      tablePending.set(row.id, row.status === 'pending' || row.status === 'processing');
    }
  }
  const growthPending = new Map<string, boolean>();
  for (let i = 0; i < growthIds.length; i += SOURCE_CHUNK) {
    const chunk = growthIds.slice(i, i + SOURCE_CHUNK);
    const res = await env.DB
      .prepare(`SELECT id, status FROM growth_tasks WHERE id IN (${chunk.map(() => '?').join(',')})`)
      .bind(...chunk)
      .all<{ id: string; status: string }>();
    for (const row of res.results ?? []) {
      growthPending.set(row.id, row.status === 'open' || row.status === 'in_progress' || row.status === 'review');
    }
  }
  return { tablePending, growthPending };
}

/** 批量判定任务类通知行的 taskPending；非任务类型与源行缺失均视为 false */
export async function resolveTaskPending(
  env: { DB: D1Database },
  rows: TaskSourceRow[],
): Promise<Map<string, boolean>> {
  const tableIds = new Set<string>();
  const growthIds = new Set<string>();
  for (const row of rows) {
    if (!isTaskNotificationEventType(row.event_type)) continue;
    if (row.source_type === 'table_messages') tableIds.add(row.source_id);
    else if (row.source_type === 'growth_tasks') growthIds.add(row.source_id);
  }
  const { tablePending, growthPending } = await collectPending(env, [...tableIds], [...growthIds]);
  const result = new Map<string, boolean>();
  for (const row of rows) {
    if (!isTaskNotificationEventType(row.event_type)) continue;
    let pending = false;
    if (row.source_type === 'table_messages') pending = tablePending.get(row.source_id) ?? false;
    else if (row.source_type === 'growth_tasks') pending = growthPending.get(row.source_id) ?? false;
    result.set(row.id, pending);
  }
  return result;
}
