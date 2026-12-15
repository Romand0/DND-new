// 站内通知中心类型（V9-4）：通知行是索引层，只存事件引用 + 摘要 + 跳转路径
export interface NotificationItem {
  id: string;
  campaignId: string;
  eventType: NotificationEventType;
  sourceType: string;
  sourceId: string;
  actorId: string | null;
  summary: string;
  link: string;
  readAt: number | null;
  createdAt: number;
}

export type NotificationEventType =
  | 'check_request'
  | 'check_result'
  | 'change_request_submitted'
  | 'change_request_reviewed'
  | 'growth_task_assigned'
  | 'growth_task_submitted'
  | 'growth_task_reviewed'
  | 'handout_sent'
  | 'downtime_assigned'
  | 'downtime_completed'
  | 'workshop_proposal'
  | 'workshop_reviewed'
  | 'workshop_published';

export const NOTIFICATION_EVENT_TYPE_LABELS: Record<NotificationEventType, string> = {
  check_request: '检定请求',
  check_result: '检定结果',
  change_request_submitted: '变更审批提交',
  change_request_reviewed: '变更审批结果',
  growth_task_assigned: '成长任务指派',
  growth_task_submitted: '成长任务提交',
  growth_task_reviewed: '成长任务审核',
  handout_sent: '道具投送',
  downtime_assigned: '休整活动指派',
  downtime_completed: '休整活动完成',
  workshop_proposal: '工坊提案',
  workshop_reviewed: '工坊审核',
  workshop_published: '工坊发布',
};

export interface NotificationPrefs {
  enabled: boolean;
  mutedTypes: NotificationEventType[];
}

/** 轮询响应：增量通知 + 下一游标 + 未读计数（一次请求三样齐备，控制轮询开销） */
export interface NotificationPollResult {
  notifications: NotificationItem[];
  cursor: string;
  unreadCount: number;
}
