// 撤回战斗外施法申报：仅 pending 且由发起者本人或团组 DM 操作。
import { authenticateRequest, errorResponse, getCampaignContext, handleOptions, jsonResponse, now, readJsonBody, type Env } from '../../_utils';

interface EnvWithDb extends Env {
  DB: D1Database;
}

export async function onRequestPost(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, '请求体无效');
  const messageId = typeof body.messageId === 'string' ? body.messageId.trim() : '';
  if (!messageId) return errorResponse(400, '缺少 messageId');

  const row = await env.DB
    .prepare("SELECT * FROM table_messages WHERE id = ? AND type = 'spell_request'")
    .bind(messageId)
    .first<any>();
  if (!row || (row.campaign_id || '') !== ctx.campaignId) return errorResponse(404, '申报不存在');

  const isDm = auth.isAdmin || ctx.role === 'dm';
  const allowed = row.from_user_id === auth.sub || (isDm && row.to_user_id === auth.sub);
  if (!allowed) return errorResponse(403, '无权撤回该申报');
  if (row.status !== 'pending') return errorResponse(409, '申报已处理，无法撤回');

  const result = await env.DB
    .prepare("UPDATE table_messages SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending'")
    .bind(now(), messageId)
    .run();
  if (!result.meta?.changes) return errorResponse(409, '申报已处理，无法撤回');

  return jsonResponse({ ok: true });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
