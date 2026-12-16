// 玩家标记目标委托任务完成：写 task_result + 原子回填 task 状态（UPDATE 抢占实现幂等）
// 权限：JWT（登录账号），消息 to_user_id 必须等于当前账号。与 check-result 同构。
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, readJsonBody, now, type Env } from '../../_utils';
import { toApiMessage } from './_shared';
import { pushNotificationsQuietly } from '../notifications/_writer';

interface EnvWithDb extends Env {
  DB: D1Database;
}

export async function onRequestPost(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;

  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);

  const body = await readJsonBody(request);
  if (!body) return errorResponse('请求体无效', 400);

  const replyTo = typeof body.replyTo === 'string' ? body.replyTo.trim() : '';
  if (!replyTo) return errorResponse('缺少 replyTo', 400);
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';

  const ts = now();
  const resultId = crypto.randomUUID();

  const requestRow = await env.DB
    .prepare('SELECT * FROM table_messages WHERE id = ?')
    .bind(replyTo)
    .first<any>();
  if (!requestRow) return errorResponse('任务不存在', 404);
  if (requestRow.to_user_id !== auth.sub) return errorResponse('该任务属于其他账号', 403);

  const resultPayload = JSON.stringify({ replyTo, note, completedAt: ts });

  const statements = [
    env.DB
      .prepare(
        `UPDATE table_messages SET status = 'answered', reply_message_id = ?, updated_at = ?
         WHERE id = ? AND to_user_id = ? AND status = 'pending'`
      )
      .bind(resultId, ts, replyTo, auth.sub),
    env.DB
      .prepare(
        `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'task_result', ?, 'answered', ?, ?)`
      )
      .bind(resultId, requestRow.campaign_id, auth.sub, requestRow.from_user_id, resultPayload, ts, ts),
  ];

  const results = await env.DB.batch(statements);
  const updated = results[0]?.meta?.changes ?? 0;
  if (updated === 0) {
    const status = requestRow.status;
    if (status === 'answered') return errorResponse('该任务已完成', 409);
    if (status === 'cancelled') return errorResponse('任务已被 DM 撤回', 409);
    return errorResponse('该任务已处理，无法重复提交', 409);
  }

  if (requestRow.campaign_id) {
    let requestPayload: { title?: string; taskCategory?: string } = {};
    try {
      requestPayload = JSON.parse(requestRow.payload || '{}');
    } catch {
      requestPayload = {};
    }
    const isDowntime = requestPayload.taskCategory === 'downtime';
    await pushNotificationsQuietly(env, [{
      campaignId: requestRow.campaign_id,
      eventType: isDowntime ? 'downtime_completed' : 'task_completed',
      sourceType: 'table_messages',
      sourceId: resultId,
      recipientIds: [requestRow.from_user_id],
      actorId: auth.sub,
      summary: `${isDowntime ? '休整活动' : '任务'}「${requestPayload.title || '未命名'}」已完成`,
      link: '/table',
    }]);
  }

  return jsonResponse({ ok: true, id: resultId, request: toApiMessage({ ...requestRow, status: 'answered', reply_message_id: resultId, updated_at: ts }) });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
