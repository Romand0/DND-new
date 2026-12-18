// 玩家答复休整计划规划请求：原子回填 plan_request 状态（UPDATE 抢占实现幂等）
// choice='switch' 时服务端直接撤回进行中计划（隔离/计时/条目保留，计划归档 planHistory）。
// 权限：JWT（登录账号），消息 to_user_id 必须等于当前账号。choice 不持久化，结果看运行态 planHistory。
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, readJsonBody, now, type Env } from '../../_utils';
import { revokeIsolationPlan } from '../story/_downtime';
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
  const choice = body.choice === 'switch' ? 'switch' : body.choice === 'continue' ? 'continue' : '';
  if (!replyTo) return errorResponse('缺少 replyTo', 400);
  if (!choice) return errorResponse('缺少有效 choice（continue/switch）', 400);

  const ts = now();
  const requestRow = await env.DB
    .prepare('SELECT * FROM table_messages WHERE id = ?')
    .bind(replyTo)
    .first<any>();
  if (!requestRow) return errorResponse('规划请求不存在', 404);
  if (requestRow.to_user_id !== auth.sub) return errorResponse('该规划请求属于其他账号', 403);
  if (requestRow.type !== 'plan_request') return errorResponse('消息类型不符', 400);

  // switch：撤回计划（服务端写运行态）。先撤回再回填状态，撤回失败则整体失败，避免状态已答而计划未撤。
  let revoked = false;
  if (choice === 'switch' && requestRow.campaign_id) {
    const result = await revokeIsolationPlan(env, requestRow.campaign_id, requestRowPayload(requestRow).characterId, auth.sub);
    revoked = result.ok;
  }

  const updated = await env.DB
    .prepare(
      `UPDATE table_messages SET status = 'answered', updated_at = ?
       WHERE id = ? AND to_user_id = ? AND status = 'pending'`
    )
    .bind(ts, replyTo, auth.sub)
    .run();
  if ((updated.meta?.changes ?? 0) === 0) {
    const status = requestRow.status;
    if (status === 'answered') return errorResponse('该规划请求已答复', 409);
    if (status === 'cancelled') return errorResponse('规划请求已被 DM 撤回', 409);
    return errorResponse('该规划请求已处理，无法重复提交', 409);
  }

  // 通知 DM 答复结果（choice 不入库，DM 从运行态看实际结果）
  if (requestRow.campaign_id) {
    let p: { characterName?: string } = {};
    try {
      p = JSON.parse(requestRow.payload || '{}');
    } catch {
      p = {};
    }
    await pushNotificationsQuietly(env, [{
      campaignId: requestRow.campaign_id,
      eventType: 'downtime_plan_request',
      sourceType: 'table_messages',
      sourceId: replyTo,
      recipientIds: [requestRow.from_user_id],
      actorId: auth.sub,
      summary: `${p.characterName || '角色'}：休整规划已答复（${choice === 'switch' ? '换个活动' : '继续此活动'}）`,
      link: '/table',
    }]);
  }

  return jsonResponse({ ok: true, choice, revoked });
}

function requestRowPayload(row: any): { characterId: string } {
  try {
    const p = JSON.parse(row.payload || '{}');
    return { characterId: typeof p.characterId === 'string' ? p.characterId : '' };
  } catch {
    return { characterId: '' };
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
