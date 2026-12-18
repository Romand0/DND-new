// 撤回角色的进行中休整计划（plan → planHistory 归档，隔离/计时/条目保留）
// 权限：JWT；DM（isAdmin）可撤任意角色，玩家只能撤自己绑定的角色。撤回后可立即声明新活动。
import { authenticateRequest, errorResponse, getCampaignContext, jsonResponse, handleOptions, readJsonBody, type Env } from '../../_utils';
import { loadDowntimeSnapshot, revokeIsolationPlan } from './_downtime';

interface EnvWithDb extends Env {
  DB: D1Database;
}

export async function onRequestPost(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;

  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);

  const body = await readJsonBody(request);
  if (!body) return errorResponse('请求体无效', 400);

  const characterId = typeof body.characterId === 'string' ? body.characterId.trim() : '';
  if (!characterId) return errorResponse('缺少目标角色卡', 400);

  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx?.campaignId) return errorResponse('未找到团组上下文', 400);

  const charRow = await env.DB
    .prepare('SELECT id FROM characters WHERE id = ? AND campaign_id = ?')
    .bind(characterId, ctx.campaignId)
    .first<{ id: string }>();
  if (!charRow) return errorResponse('角色卡不存在', 404);

  if (!auth.isAdmin) {
    const bound = await env.DB
      .prepare('SELECT 1 AS ok FROM user_characters WHERE user_id = ? AND character_id = ?')
      .bind(auth.sub, characterId)
      .first<{ ok: number }>();
    if (!bound?.ok) return errorResponse('只能撤回自己角色的计划', 403);
  }

  const snapshot = await loadDowntimeSnapshot(env, ctx.campaignId);
  if (!snapshot.isolations?.[characterId]?.plan) {
    return errorResponse('该角色没有进行中的休整计划', 409);
  }

  const result = await revokeIsolationPlan(env, ctx.campaignId, characterId, auth.sub);
  if (!result.ok) return errorResponse('该角色没有进行中的休整计划', 409);

  return jsonResponse({ ok: true, plan: result.plan });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
