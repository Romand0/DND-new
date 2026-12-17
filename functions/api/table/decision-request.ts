// 回合中途决策点请求：玩家发起 → 定向投给团组 DM（信箱即时送达）
// 权限：登录 + 角色卡必须绑定当前账号（防冒名）。
// 首个使用方：躲藏（decisionKind='hide'）。决策结果由 DM 走 decision-result 回填。
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, readJsonBody, now, type Env } from '../../_utils';
import { findDmUserId, isCharacterBoundTo, type DecisionRequestPayload, type DowntimeCraftPayload } from './_shared';
import { pushNotificationsQuietly } from '../notifications/_writer';

interface EnvWithDb extends Env {
  DB: D1Database;
}

const DECISION_KINDS = ['hide', 'downtime_craft'] as const;
type DecisionKind = (typeof DECISION_KINDS)[number];

function isValidDecisionKind(v: unknown): v is DecisionKind {
  return typeof v === 'string' && (DECISION_KINDS as readonly string[]).includes(v);
}

export async function onRequestPost(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;

  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);

  const body = await readJsonBody(request);
  if (!body) return errorResponse('请求体无效', 400);

  const characterId = typeof body.characterId === 'string' ? body.characterId.trim() : '';
  const decisionKind = body.decisionKind;
  const decisionLabel = typeof body.decisionLabel === 'string' ? body.decisionLabel.trim().slice(0, 100) : '';
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';

  if (!characterId) return errorResponse('缺少角色卡', 400);
  if (!isValidDecisionKind(decisionKind)) return errorResponse('决策类型无效', 400);
  if (!decisionLabel) return errorResponse('缺少决策标签', 400);

  // 手作休整审批：声明数据必须完整（DM 批准时据此激活计划）
  let downtimeCraft: DowntimeCraftPayload | undefined;
  if (decisionKind === 'downtime_craft') {
    const dc = (body as any)?.downtimeCraft;
    if (!dc || typeof dc !== 'object') return errorResponse('缺少手作声明数据', 400);
    const activityId = typeof dc.activityId === 'string' ? dc.activityId : '';
    const activityLabel = typeof dc.activityLabel === 'string' ? dc.activityLabel.slice(0, 100) : '';
    const targetText = typeof dc.targetText === 'string' ? dc.targetText.slice(0, 100) : '';
    if (!activityId || !targetText) return errorResponse('手作声明缺少活动或目标', 400);
    downtimeCraft = {
      activityId,
      activityLabel,
      kind: 'crafting',
      targetText,
      ...(typeof dc.targetItemId === 'string' && dc.targetItemId ? { targetItemId: dc.targetItemId } : {}),
      workdayCost: Math.max(0, Math.round(Number(dc.workdayCost) || 0)),
      ...(Number(dc.dailyCostGp) > 0 ? { dailyCostGp: Math.round(Number(dc.dailyCostGp)) } : {}),
    };
  }

  const bound = await isCharacterBoundTo(env, auth.sub, characterId);
  if (!bound) return errorResponse('只能以自己的角色卡发起决策请求', 403);

  const charRow = await env.DB
    .prepare('SELECT name, campaign_id FROM characters WHERE id = ?')
    .bind(characterId)
    .first<{ name: string; campaign_id: string | null }>();
  if (!charRow) return errorResponse('角色卡不存在', 404);

  const toUserId = await findDmUserId(env, charRow.campaign_id);
  if (!toUserId) return errorResponse('未找到 DM 账号，无法提交决策请求', 400);

  const ts = now();
  const id = crypto.randomUUID();
  const payload: DecisionRequestPayload = {
    characterId,
    characterName: charRow.name || '未命名',
    decisionKind,
    decisionLabel,
    note,
    ...(downtimeCraft ? { downtimeCraft } : {}),
    ...(charRow.campaign_id ? { campaignId: charRow.campaign_id } : {}),
  };

  await env.DB
    .prepare(
      `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'decision_request', ?, 'pending', ?, ?)`
    )
    .bind(id, charRow.campaign_id, auth.sub, toUserId, JSON.stringify(payload), ts, ts)
    .run();

  if (charRow.campaign_id) {
    await pushNotificationsQuietly(env, [{
      campaignId: charRow.campaign_id,
      eventType: 'decision_request',
      sourceType: 'table_messages',
      sourceId: id,
      recipientIds: [toUserId],
      actorId: auth.sub,
      summary: `${charRow.name || '角色'} 提交${decisionLabel}决策请求`,
      link: '/table',
    }]);
  }

  return jsonResponse({ ok: true, id });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
