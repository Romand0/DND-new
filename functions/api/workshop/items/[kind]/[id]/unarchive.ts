import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
  decodePathParam,
  now,
} from '../../../../../_utils';
import { isCampaignDM, isWorkshopKind, recordWorkshopEvent, setWorkshopItemArchived } from '../../../_shared';

// POST /api/workshop/items/:kind/:id/unarchive —— DM 恢复归档条目
export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!isCampaignDM(ctx, auth)) return errorResponse(403, '需要团组 DM 权限');

  const kind = String(params.kind || '');
  if (!isWorkshopKind(kind)) return errorResponse(400, '非法的条目类型');
  const id = decodePathParam(params.id);
  if (!id) return errorResponse(400, '缺少条目 id');

  try {
    const timestamp = now();
    const result = await setWorkshopItemArchived(env, ctx.campaignId, kind, id, false, auth.sub, timestamp);
    if (!result.found) return errorResponse(404, '条目不存在');
    await recordWorkshopEvent(env, {
      campaignId: ctx.campaignId,
      targetId: id,
      kind,
      eventType: 'unarchived',
      actorId: auth.sub,
      summary: result.data?.name || result.data?.feature?.name || null,
      timestamp,
    });
    return jsonResponse({ ok: true, archived: false });
  } catch (e: any) {
    return errorResponse(500, e.message || '恢复失败');
  }
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
