import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
  decodePathParam,
} from '../../../../../_utils';
import { isCampaignDM, isWorkshopKind } from '../../../_shared';

// POST /api/workshop/items/:kind/:id/reset-seed —— 删除团组覆盖/墓碑，恢复种子基线
export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!isCampaignDM(ctx, auth)) return errorResponse(403, '需要团组 DM 权限');

  const kind = String(params.kind || '');
  if (!isWorkshopKind(kind) || kind === 'ability') {
    return errorResponse(400, '只有装备与法术支持恢复种子');
  }
  const seedId = decodePathParam(params.id);
  if (!seedId) return errorResponse(400, '缺少种子 id');

  const table = kind === 'equipment' ? 'equipments' : 'spells';
  const overlayId = `ovl-${ctx.campaignId}-${seedId}`;
  const tombstoneId = `del-${ctx.campaignId}-${seedId}`;

  try {
    const result = await env.DB
      .prepare(
        `DELETE FROM ${table}
         WHERE campaign_id = ? AND id IN (?, ?)`
      )
      .bind(ctx.campaignId, overlayId, tombstoneId)
      .run();
    return jsonResponse({ ok: true, deleted: result.meta.changes || 0 });
  } catch (e: any) {
    return errorResponse(500, e.message || '恢复种子失败');
  }
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
