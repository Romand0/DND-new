// 成长任务列表：DM 取本团组全量，玩家只取自己绑定角色的任务。
import {
  authenticateRequest,
  errorResponse,
  handleOptions,
  jsonResponse,
  type Env,
} from '../../_utils';
import { loadTaskContext, projectTask } from './_shared';

export function onRequestOptions(): Response {
  return handleOptions();
}

export async function onRequestGet(context: any): Promise<Response> {
  const { request, env } = context as { request: Request; env: Env };
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, 'Missing or invalid Authorization header');
  const ctx = await loadTaskContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const url = new URL(request.url);
  const status = url.searchParams.get('status') || '';
  const characterId = url.searchParams.get('characterId') || '';

  try {
    let sql =
      'SELECT t.*, c.name AS character_name FROM growth_tasks t ' +
      'LEFT JOIN characters c ON c.id = t.character_id ' +
      'WHERE t.campaign_id = ?';
    const binds: (string | number)[] = [ctx.campaign.campaignId];
    if (!ctx.isDm) {
      sql += ' AND EXISTS (SELECT 1 FROM user_characters uc WHERE uc.user_id = ? AND uc.character_id = t.character_id)';
      binds.push(ctx.auth.sub);
    }
    if (status) {
      sql += ' AND t.status = ?';
      binds.push(status);
    }
    if (characterId) {
      sql += ' AND t.character_id = ?';
      binds.push(characterId);
    }
    sql += ' ORDER BY t.target_level ASC, t.created_at ASC LIMIT 500';
    const result = await env.DB.prepare(sql).bind(...binds).all();
    return jsonResponse((result.results || []).map(projectTask));
  } catch (error: any) {
    return errorResponse(500, error?.message || '数据库查询失败');
  }
}
