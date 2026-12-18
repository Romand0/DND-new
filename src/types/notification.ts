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
  /** 任务类通知的源表实时未完成状态（列表接口返回；非任务类型为 undefined） */
  taskPending?: boolean;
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
  | 'downtime_settled'
  | 'downtime_recalled'
  | 'workshop_proposal'
  | 'workshop_reviewed'
  | 'workshop_published'
  | 'decision_request'
  | 'decision_result'
  | 'spell_request'
  | 'spell_result'
  | 'task_assigned'
  | 'task_completed'
  | 'spectate_invite';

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
  downtime_settled: '休整日结算',
  downtime_recalled: '休整入口收回',
  workshop_proposal: '工坊提案',
  workshop_reviewed: '工坊审核',
  workshop_published: '工坊发布',
  decision_request: '决策请求',
  decision_result: '决策结果',
  spell_request: '施法申报',
  spell_result: '施法裁定',
  task_assigned: '任务指派',
  task_completed: '任务完成',
  spectate_invite: '观战邀请',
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

/** 热点事件类型：需本人立即处理的 DM 请求/结果/指派（悬浮铃铛弹出的全集） */
export const HOTSPOT_EVENT_TYPES: readonly NotificationEventType[] = [
  'check_request',
  'check_result',
  'decision_request',
  'decision_result',
  'spell_request',
  'spell_result',
  'task_assigned',
  'task_completed',
  'downtime_assigned',
  'downtime_completed',
  'growth_task_assigned',
  'growth_task_submitted',
  'growth_task_reviewed',
  'change_request_submitted',
  'change_request_reviewed',
  'spectate_invite',
];

export function isHotspotEventType(eventType: NotificationEventType): boolean {
  return HOTSPOT_EVENT_TYPES.includes(eventType);
}

/** 任务型通知类型：目标委托/休整活动任务与成长任务（通知中心类型 chip 红点与「前往任务」按钮依据） */
export const TASK_NOTIFICATION_EVENT_TYPES: readonly NotificationEventType[] = [
  'task_assigned',
  'task_completed',
  'downtime_assigned',
  'downtime_completed',
  'growth_task_assigned',
  'growth_task_submitted',
  'growth_task_reviewed',
];

export function isTaskNotificationEventType(eventType: NotificationEventType): boolean {
  return TASK_NOTIFICATION_EVENT_TYPES.includes(eventType);
}
