// 玩家标记目标委托任务完成：写 task_result + 原子回填 task 状态（UPDATE 抢占实现幂等）
// 休整类任务（taskCategory=downtime）追加完成日志；带 sceneId 且场景仍在团组时才挂账本索引（新活动库任务无场景，仅写日志）。
// 权限：JWT（登录账号），消息 to_user_id 必须等于当前账号。与 check-result 同构。
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, readJsonBody, now, type Env } from '../../_utils';
import { toApiMessage } from './_shared';
import { pushNotificationsQuietly } from '../notifications/_writer';

interface EnvWithDb extends Env {
  DB: D1Database;
}

async function sceneInCampaign(env: EnvWithDb, campaignId: string, sceneId: string): Promise<boolean> {
  const rows = await env.DB
    .prepare('SELECT data FROM campaign_artifacts WHERE campaign_id = ? AND kind = ?')
    .bind(campaignId, 'story')
    .all<any>();
  for (const row of rows.results || []) {
    try {
      const arc = JSON.parse(row.data);
      const scenes = (arc.chapters ?? []).flatMap((c: any) => c.scenes ?? []);
      if (scenes.some((s: any) => s?.id === sceneId)) return true;
    } catch {
      // 损坏数据跳过
    }
  }
  return false;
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

  let taskPayload: any = {};
  try {
    taskPayload = JSON.parse(requestRow.payload) ?? {};
  } catch {
    taskPayload = {};
  }
  const isDowntime = taskPayload.taskCategory === 'downtime';
  const sceneId = typeof taskPayload.sceneId === 'string' ? taskPayload.sceneId : '';
  const characterId = typeof taskPayload.characterId === 'string' ? taskPayload.characterId : '';
  const taskTitle = typeof taskPayload.title === 'string' ? taskPayload.title : '休整活动';

  // 休整任务自动落账：角色归属校验通过才写日志；带 sceneId 时再校验场景以挂账本索引（无场景不挂）
  let logId: string | null = null;
  let linkLedger = false;
  if (isDowntime && characterId) {
    try {
      const charRow = await env.DB
        .prepare('SELECT 1 AS ok FROM characters WHERE campaign_id = ? AND id = ?')
        .bind(requestRow.campaign_id, characterId)
        .first<{ ok: number }>();
      if (charRow?.ok === 1) {
        logId = crypto.randomUUID();
        linkLedger = sceneId ? await sceneInCampaign(env, requestRow.campaign_id, sceneId) : false;
      }
    } catch {
      logId = null;
      linkLedger = false;
    }
  }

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
  if (logId) {
    const detail = JSON.stringify({
      taskId: replyTo,
      taskTitle,
      note: note || undefined,
      ...(sceneId ? { sceneId } : {}),
      completedAt: ts,
    });
    statements.push(
      env.DB
        .prepare(
          `INSERT INTO character_logs (id, campaign_id, character_id, category, kind, title, detail, source, actor_id, battle_id, created_at)
           VALUES (?, ?, ?, 'downtime', 'task_complete', ?, ?, 'downtime', ?, NULL, ?)`
        )
        .bind(logId, requestRow.campaign_id, characterId, `休整活动完成：${taskTitle}`, detail, auth.sub, ts),
    );
    if (linkLedger && sceneId) {
      statements.push(
        env.DB
          .prepare(
            `INSERT INTO story_ledger_links (id, campaign_id, scene_id, source_kind, source_id, character_id, note, occurred_at, created_by, created_at)
             VALUES (?, ?, ?, 'downtime', ?, ?, NULL, ?, ?, ?)`
          )
          .bind(crypto.randomUUID(), requestRow.campaign_id, sceneId, logId, characterId, ts, auth.sub, ts),
      );
    }
  }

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
