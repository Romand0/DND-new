// 通知端点共享：行 → API 形状映射（snake_case → camelCase，不暴露 event_key 内部幂等键）
// functions 目录保持相对导入（vite 对 /functions 不走 @ 别名），结构与 src/types/notification.ts 的 NotificationItem 对齐
export interface NotificationApiItem {
  id: string;
  campaignId: string;
  eventType: string;
  sourceType: string;
  sourceId: string;
  actorId: string | null;
  summary: string;
  link: string;
  readAt: number | null;
  createdAt: number;
  /** 任务类通知的源表实时未完成状态；非任务类型不返回 */
  taskPending?: boolean;
}

export function toApiNotification(row: any, taskPending?: boolean): NotificationApiItem {
  const item: NotificationApiItem = {
    id: row.id,
    campaignId: row.campaign_id,
    eventType: row.event_type,
    sourceType: row.source_type,
    sourceId: row.source_id,
    actorId: row.actor_id ?? null,
    summary: row.summary ?? '',
    link: row.link ?? '',
    readAt: row.read_at ?? null,
    createdAt: row.created_at,
  };
  if (taskPending !== undefined) item.taskPending = taskPending;
  return item;
}
