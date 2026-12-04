import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
  decodePathParam,
  now,
} from '../../../../../_utils';
import {
  isCampaignDM,
  isWorkshopKind,
  loadWorkshopItem,
  findWorkshopItemReferences,
  isSeedDerivedItem,
  recordWorkshopEvent,
  workshopItemTable,
} from '../../../_shared';

// DELETE /api/workshop/items/:kind/:id —— DM 永久删除无引用的自建条目
export async function onRequestDelete(context: any): Promise<Response> {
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
    const found = await loadWorkshopItem(env, ctx.campaignId, kind, id);
    if (!found) return errorResponse(404, '条目不存在');
    if (isSeedDerivedItem(found.data)) {
      return errorResponse(409, '覆盖/墓碑条目请使用恢复种子处理');
    }

    const refs = await findWorkshopItemReferences(
      env,
      ctx.campaignId,
      kind,
      id,
      found.data?.name || found.data?.feature?.name,
    );
    if (refs.length > 0) {
      return jsonResponse({ error: '条目仍被引用，建议改为归档', references: refs }, 409);
    }

    const table = workshopItemTable(kind);
    await env.DB
      .prepare(`DELETE FROM ${table} WHERE id = ? AND campaign_id = ?`)
      .bind(id, ctx.campaignId)
      .run();
    const timestamp = now();
    await recordWorkshopEvent(env, {
      campaignId: ctx.campaignId,
      targetId: id,
      kind,
      eventType: 'deleted',
      actorId: auth.sub,
      summary: found.data?.name || found.data?.feature?.name || null,
      timestamp,
    });
    return jsonResponse({ ok: true, deleted: true });
  } catch (e: any) {
    return errorResponse(500, e.message || '删除失败');
  }
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
