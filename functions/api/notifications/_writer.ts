// 通知写入端共享助手（V9-4）：幂等批量落库 + 偏好过滤 + 自我抑制
// 事件源模块（圆桌/审批/任务/道具/工坊）在动作发生时调用 pushNotifications；
// 广播语义（如工坊 DM 事件）先用 expandDmRecipients 展开为具体账号，recipient_id 恒为具体用户。
import { now } from '../../_utils';

export const NOTIFICATION_EVENT_TYPES = [
  'check_request',
  'check_result',
  'change_request_submitted',
  'change_request_reviewed',
  'growth_task_assigned',
  'growth_task_submitted',
  'growth_task_reviewed',
  'handout_sent',
  'downtime_assigned',
  'downtime_completed',
  'downtime_settled',
  'downtime_recalled',
  'downtime_plan_request',
  'decision_request',
  'decision_result',
  'spell_request',
  'spell_result',
  'task_assigned',
  'task_completed',
  'spectate_invite',
  'workshop_proposal',
  'workshop_reviewed',
  'workshop_published',
] as const;

export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

export function isNotificationEventType(value: unknown): value is NotificationEventType {
  return typeof value === 'string' && (NOTIFICATION_EVENT_TYPES as readonly string[]).includes(value);
}

export interface NotificationDraft {
  campaignId: string;
  eventType: NotificationEventType;
  sourceType: string;
  sourceId: string;
  recipientIds: string[];
  actorId?: string | null;
  summary?: string | null;
  link?: string | null;
}

/** 确定性幂等键：同一源事件同一类型全局唯一 */
export function buildEventKey(sourceType: string, sourceId: string, eventType: NotificationEventType): string {
  return `${sourceType}:${sourceId}:${eventType}`;
}

/** 广播展开：查询团组全部 DM 账号（写入时落地为具体接收者行，读取端无 NULL 接收者语义） */
export async function expandDmRecipients(env: { DB: D1Database }, campaignId: string): Promise<string[]> {
  const result = await env.DB
    .prepare("SELECT user_id FROM campaign_members WHERE campaign_id = ? AND role = 'dm'")
    .bind(campaignId)
    .all<{ user_id: string }>();
  return (result.results ?? []).map((r) => r.user_id);
}

/** 广播展开：查询团组全部玩家账号（道具投送无指定目标时使用） */
export async function expandPlayerRecipients(env: { DB: D1Database }, campaignId: string): Promise<string[]> {
  const result = await env.DB
    .prepare("SELECT user_id FROM campaign_members WHERE campaign_id = ? AND role = 'player'")
    .bind(campaignId)
    .all<{ user_id: string }>();
  return (result.results ?? []).map((r) => r.user_id);
}

/**
 * 附属写入：通知是源动作的附带产物，失败只记日志，不回滚也不阻断源端点。
 * P3 各事件源统一走此入口，避免通知表缺失/偏好查询异常导致核心业务 500。
 */
export async function pushNotificationsQuietly(
  env: { DB: D1Database },
  drafts: NotificationDraft[]
): Promise<number> {
  try {
    return await pushNotifications(env, drafts);
  } catch (error) {
    console.error('[notifications] push failed', error);
    return 0;
  }
}

const INSERT_CHUNK = 50;

/**
 * 幂等批量写入。对每批接收者：
 * 1. 自我抑制：actor === recipient 跳过
 * 2. 偏好过滤：总开关关闭或事件类型被静音跳过（一次 IN 查询批量取偏好）
 * 3. ON CONFLICT(event_key, recipient_id) DO NOTHING：重复写入静默成功
 * 返回实际新增行数。
 */
export async function pushNotifications(
  env: { DB: D1Database },
  drafts: NotificationDraft[]
): Promise<number> {
  if (!drafts.length) return 0;

  const stmts: D1PreparedStatement[] = [];
  let inserted = 0;

  // 按接收者聚合偏好查询，避免逐行往返
  const allRecipients = [...new Set(drafts.flatMap((d) => d.recipientIds))];
  const prefRows = allRecipients.length
    ? await env.DB
        .prepare(
          `SELECT user_id, enabled, muted_types FROM notification_prefs WHERE user_id IN (${allRecipients.map(() => '?').join(',')})`
        )
        .bind(...allRecipients)
        .all<{ user_id: string; enabled: number; muted_types: string }>()
    : { results: [] as { user_id: string; enabled: number; muted_types: string }[] };
  const prefMap = new Map<string, { enabled: boolean; muted: Set<string> }>();
  for (const row of prefRows.results ?? []) {
    let muted: string[] = [];
    try { muted = JSON.parse(row.muted_types || '[]'); } catch { muted = []; }
    prefMap.set(row.user_id, { enabled: row.enabled === 1, muted: new Set(muted) });
  }

  const ts = now();
  for (const draft of drafts) {
    if (!draft.recipientIds?.length) continue;
    for (const recipientId of draft.recipientIds) {
      // 自我抑制：触发者与接收者相同的事件不产生通知
      if (draft.actorId && draft.actorId === recipientId) continue;
      const pref = prefMap.get(recipientId);
      // 偏好写入时过滤：总开关关闭或类型静音直接跳过；已落库通知不追溯
      if (pref && (!pref.enabled || pref.muted.has(draft.eventType))) continue;
      stmts.push(
        env.DB
          .prepare(
            `INSERT INTO notifications (id, campaign_id, event_type, event_key, source_type, source_id, recipient_id, actor_id, summary, link, read_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
             ON CONFLICT (event_key, recipient_id) DO NOTHING`
          )
          .bind(
            crypto.randomUUID(),
            draft.campaignId,
            draft.eventType,
            buildEventKey(draft.sourceType, draft.sourceId, draft.eventType),
            draft.sourceType,
            draft.sourceId,
            recipientId,
            draft.actorId ?? null,
            draft.summary ?? null,
            draft.link ?? null,
            ts
          )
      );
      if (stmts.length >= INSERT_CHUNK) {
        const results = await env.DB.batch(stmts);
        inserted += results.filter((r) => (r.meta?.changes ?? 0) > 0).length;
        stmts.length = 0;
      }
    }
  }
  if (stmts.length) {
    const results = await env.DB.batch(stmts);
    inserted += results.filter((r) => (r.meta?.changes ?? 0) > 0).length;
  }
  return inserted;
}
