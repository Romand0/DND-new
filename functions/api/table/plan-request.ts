// DM 投送休整计划规划请求（type=plan_request）：第 2 天结算闸自动生成的消息也可能由此重发
// 权限：JWT + isAdmin。目标角色必须已绑定玩家账号；同角色已有 pending plan_request 时去重拒绝，防重复打扰。
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, readJsonBody, now, type Env } from '../../_utils';
import { findBoundUserId } from './_shared';
import { pushNotificationsQuietly } from '../notifications/_writer';

interface EnvWithDb extends Env {
  DB: D1Database;
}

export async function onRequestPost(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;

  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);
  if (!auth.isAdmin) return errorResponse('需要管理员权限', 403);

  const body = await readJsonBody(request);
  if (!body) return errorResponse('请求体无效', 400);

  const characterId = typeof body.characterId === 'string' ? body.characterId.trim() : '';
  const characterName = typeof body.characterName === 'string' ? body.characterName.trim().slice(0, 60) : '';
  const planSnapshot = body.planSnapshot && typeof body.planSnapshot === 'object' && !Array.isArray(body.planSnapshot) ? body.planSnapshot : null;

  if (!characterId) return errorResponse('缺少目标角色卡', 400);
  if (!planSnapshot) return errorResponse('缺少计划快照', 400);

  const toUserId = await findBoundUserId(env, characterId);
  if (!toUserId) return errorResponse('该角色卡未绑定玩家账号，无法投送规划请求', 400);

  const charRow = await env.DB
    .prepare('SELECT name, campaign_id FROM characters WHERE id = ?')
    .bind(characterId)
    .first<{ name: string; campaign_id: string | null }>();
  if (!charRow) return errorResponse('角色卡不存在', 404);

  // 去重：同角色已有 pending 规划请求时拒绝重发（避免多天结算闸/手动重发叠加）
  const pendingRows = await env.DB
    .prepare(
      `SELECT payload FROM table_messages
       WHERE campaign_id = ? AND type = 'plan_request' AND status = 'pending'`
    )
    .bind(charRow.campaign_id)
    .all<{ payload: string }>();
  for (const row of pendingRows.results || []) {
    try {
      const p = JSON.parse(row.payload || '{}');
      if (p.characterId === characterId) return errorResponse('该角色已有待答复的规划请求', 409);
    } catch {
      // 损坏数据跳过
    }
  }

  const ts = now();
  const id = crypto.randomUUID();
  const payload = JSON.stringify({
    characterId,
    characterName: charRow.name || characterName || '未命名',
    planSnapshot,
    askedAt: ts,
  });

  await env.DB
    .prepare(
      `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'plan_request', ?, 'pending', ?, ?)`
    )
    .bind(id, charRow.campaign_id, auth.sub, toUserId, payload, ts, ts)
    .run();

  if (charRow.campaign_id) {
    await pushNotificationsQuietly(env, [{
      campaignId: charRow.campaign_id,
      eventType: 'downtime_plan_request',
      sourceType: 'table_messages',
      sourceId: id,
      recipientIds: [toUserId],
      actorId: auth.sub,
      summary: `${charRow.name || '角色'}：休整期规划待答复`,
      link: '/player/table',
    }]);
  }

  return jsonResponse({ ok: true, id });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
