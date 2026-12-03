import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
} from '../../../_utils';
import { isCampaignDM } from '../_shared';

// GET /api/workshop/abilities —— 已发布技能模板
export async function onRequestGet(context: any): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const url = new URL(request.url);
  const includeArchived = url.searchParams.get('includeArchived') === '1' && isCampaignDM(ctx, auth);

  try {
    const result = await env.DB
      .prepare('SELECT id, data, updated_at FROM workshop_abilities WHERE campaign_id = ? ORDER BY updated_at DESC')
      .bind(ctx.campaignId)
      .all();
    const items = result.results
      .map((row: any) => {
        try {
          const parsed = JSON.parse(row.data);
          if (!parsed || typeof parsed !== 'object') return null;
          parsed.id = row.id;
          parsed.campaignId = ctx.campaignId;
          parsed.updatedAt = row.updated_at;
          return parsed;
        } catch {
          return null;
        }
      })
      .filter((item: any) => item && typeof item === 'object')
      .filter((item: any) => (includeArchived ? true : item.archived !== true));
    return jsonResponse(items);
  } catch (e: any) {
    return errorResponse(500, e.message || '数据库查询失败');
  }
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
