// DM 投送当前观战战斗：按收件人 upsert 到 table_spectate_presence（每人同时只处于一场）。
// 玩家端不再接收逐条邀请消息，只查询自己当前所在房间；切换战斗即覆盖旧房间。
// 权限：JWT + isAdmin。
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, readJsonBody, now, type Env } from '../../_utils';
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

  const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 100) : '';
  const campaignId = typeof body.campaignId === 'string' ? body.campaignId.trim() : '';
  const explicitRecipients = Array.isArray(body.userIds);

  if (!roomId || roomId.length > 80) return errorResponse('缺少观战房间号', 400);
  if (!title) return errorResponse('缺少战斗标题', 400);

  // 收件人 = 团内（或全库）绑定过角色卡的玩家账号，去重
  const bindRows = await env.DB
    .prepare(
      `SELECT DISTINCT uc.user_id AS user_id
       FROM user_characters uc
       JOIN characters c ON c.id = uc.character_id
       WHERE (? = '' OR c.campaign_id = ?)`
    )
    .bind(campaignId, campaignId)
    .all<{ user_id: string }>();
  const allowed = [...new Set((bindRows.results ?? []).map((r) => r.user_id))];
  if (allowed.length === 0) return errorResponse('当前团没有绑定角色卡的玩家账号', 400);

  let recipients = allowed;
  if (explicitRecipients) {
    const requested = [
      ...new Set(
        (body.userIds as unknown[])
          .filter((v): v is string => typeof v === 'string')
          .map((v) => v.trim())
          .filter(Boolean)
      ),
    ].slice(0, 500);
    if (requested.length === 0) return errorResponse('请至少选择一名接收玩家', 400);
    const allowedSet = new Set(allowed);
    recipients = requested.filter((id) => allowedSet.has(id));
    if (recipients.length === 0) return errorResponse('所选玩家不在本团绑定角色列表', 400);
  }

  const ts = now();

  // 旧行为（未筛选收件人）重发同一房间时先清空旧名单再重建；
  // 显式筛选只 upsert 选中玩家，未选中的玩家保留原当前战局。
  if (!explicitRecipients) {
    await env.DB
      .prepare('DELETE FROM table_spectate_presence WHERE from_user_id = ? AND room_id = ?')
      .bind(auth.sub, roomId)
      .run();
  }

  const upsert = env.DB.prepare(
    `INSERT INTO table_spectate_presence
       (user_id, campaign_id, room_id, title, from_user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       campaign_id = excluded.campaign_id,
       room_id = excluded.room_id,
       title = excluded.title,
       from_user_id = excluded.from_user_id,
       updated_at = excluded.updated_at`
  );
  await env.DB.batch(
    recipients.map((uid) =>
      upsert.bind(uid, campaignId || null, roomId, title, auth.sub, ts, ts)
    )
  );

  if (campaignId) {
    await pushNotificationsQuietly(env, [{
      campaignId,
      eventType: 'spectate_invite',
      sourceType: 'spectate_presence',
      sourceId: `${roomId}:${ts}`,
      recipientIds: recipients,
      actorId: auth.sub,
      summary: `观战邀请：${title}`,
      link: `/player/spectate?room=${encodeURIComponent(roomId)}`,
    }]);
  }

  return jsonResponse({ ok: true, recipients: recipients.length, roomId });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
