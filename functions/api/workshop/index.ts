import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
} from '../../_utils';
import {
  isCampaignDM,
  isWorkshopKind,
  isWorkshopStatus,
  mapSubmissionRow,
} from './_shared';

// GET /api/workshop?kind=&status= —— 工坊清单（按团组与角色投影）
export async function onRequestGet(context: any): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const url = new URL(request.url);
  const kind = url.searchParams.get('kind');
  const status = url.searchParams.get('status');
  if (kind && !isWorkshopKind(kind)) return errorResponse(400, `未知的内容类型: ${kind}`);
  if (status && !isWorkshopStatus(status)) return errorResponse(400, `未知的状态: ${status}`);

  const where = ['campaign_id = ?'];
  const binds: any[] = [ctx.campaignId];
  if (kind) {
    where.push('kind = ?');
    binds.push(kind);
  }
  if (status) {
    where.push('status = ?');
    binds.push(status);
  }
  if (!isCampaignDM(ctx, auth)) {
    where.push("(status = 'published' OR author_id = ?)");
    binds.push(auth.sub);
  }

  try {
    const result = await env.DB
      .prepare(`SELECT * FROM workshop_submissions WHERE ${where.join(' AND ')} ORDER BY updated_at DESC`)
      .bind(...binds)
      .all();
    return jsonResponse(result.results.map(mapSubmissionRow));
  } catch (e: any) {
    return errorResponse(500, e.message || '数据库查询失败');
  }
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
