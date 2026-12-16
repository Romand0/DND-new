// DM 发起目标委托任务：写一条 task 消息（taskKind=objective，定向投给角色绑定账号）
// 权限：JWT + isAdmin。目标角色必须已绑定玩家账号。检定走 check-request，任务与检定在投送层同属「任务」。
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
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 100) : '';
  const detail = typeof body.detail === 'string' ? body.detail.trim().slice(0, 1000) : '';
  const reward = typeof body.reward === 'string' ? body.reward.trim().slice(0, 200) : '';
  const dueNote = typeof body.dueNote === 'string' ? body.dueNote.trim().slice(0, 200) : '';
  const taskCategory = ['objective', 'downtime', 'travel'].includes(body.taskCategory) ? body.taskCategory : undefined;
  const sceneId = typeof body.sceneId === 'string' ? body.sceneId.trim().slice(0, 100) : '';

  if (!characterId) return errorResponse('缺少目标角色卡', 400);
  if (!title) return errorResponse('缺少任务标题', 400);

  const toUserId = await findBoundUserId(env, characterId);
  if (!toUserId) return errorResponse('该角色卡未绑定玩家账号，无法派发任务', 400);

  const charRow = await env.DB
    .prepare('SELECT name, campaign_id FROM characters WHERE id = ?')
    .bind(characterId)
    .first<{ name: string; campaign_id: string | null }>();
  if (!charRow) return errorResponse('角色卡不存在', 404);

  const ts = now();
  const id = crypto.randomUUID();
  const payload = JSON.stringify({
    taskKind: 'objective',
    ...(taskCategory ? { taskCategory } : {}),
    ...(sceneId ? { sceneId } : {}),
    characterId,
    characterName: charRow.name || '未命名',
    title,
    detail,
    reward,
    dueNote,
    assignedAt: ts,
  });

  await env.DB
    .prepare(
      `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'task', ?, 'pending', ?, ?)`
    )
    .bind(id, charRow.campaign_id, auth.sub, toUserId, payload, ts, ts)
    .run();

  if (charRow.campaign_id) {
    const isDowntime = taskCategory === 'downtime';
    await pushNotificationsQuietly(env, [{
      campaignId: charRow.campaign_id,
      eventType: isDowntime ? 'downtime_assigned' : 'task_assigned',
      sourceType: 'table_messages',
      sourceId: id,
      recipientIds: [toUserId],
      actorId: auth.sub,
      summary: `${charRow.name || '角色'}：${isDowntime ? '休整活动' : '任务'}「${title}」`,
      link: '/player/table',
    }]);
  }

  return jsonResponse({ ok: true, id });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
