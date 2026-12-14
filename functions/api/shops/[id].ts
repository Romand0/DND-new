// 商店单条：GET 读取（玩家仅 open，DM 任意）+ PATCH 修改标题/商品（商品仅 draft）
import {
  jsonResponse,
  errorResponse,
  handleOptions,
  authenticateRequest,
  readJsonBody,
  now,
  getCampaignContext,
  assertCampaignWrite,
  decodePathParam,
} from '../../_utils';
import { loadShop, projectShop, buildShopItems } from './_shared';

async function loadScoped(context: any, env: any, id: string) {
  const auth = await authenticateRequest(context.request, env);
  if (!auth) return { error: errorResponse(401, '未登录') } as const;
  const ctx = await getCampaignContext(context.request, env, auth);
  if (!ctx) return { error: errorResponse(403, '非该团组成员') } as const;
  const row = await loadShop(env, id);
  if (!row || row.campaign_id !== ctx.campaignId) return { error: errorResponse(404, '商店不存在') } as const;
  return { auth, ctx, row } as const;
}

export async function onRequestGet(context: any): Promise<Response> {
  const { env, params } = context;
  const id = decodePathParam(params.id);
  const scoped = await loadScoped(context, env, id);
  if ('error' in scoped) return scoped.error;
  const { auth, ctx, row } = scoped;
  const isDm = auth.isAdmin || ctx.role === 'dm';
  if (!isDm && row.status !== 'open') return errorResponse(404, '商店不存在');
  return jsonResponse(projectShop(row));
}

export async function onRequestPatch(context: any): Promise<Response> {
  const { request, env, params } = context;
  const id = decodePathParam(params.id);
  const scoped = await loadScoped(context, env, id);
  if ('error' in scoped) return scoped.error;
  const { auth, ctx, row } = scoped;
  if (!assertCampaignWrite(ctx, auth)) return errorResponse(403, '需要 DM 权限');

  const body = await readJsonBody<any>(request);
  let title = row.title;
  if (typeof body?.title === 'string') {
    const t = body.title.trim();
    if (!t) return errorResponse(400, '商店标题不能为空');
    title = t;
  }
  let itemsJson = row.items;
  if (body?.items !== undefined) {
    if (row.status !== 'draft') return errorResponse(409, '仅草稿商店可修改商品');
    const built = await buildShopItems(env, body.items);
    if ('error' in built) return errorResponse(400, built.error);
    itemsJson = JSON.stringify(built.items);
  }

  try {
    await env.DB
      .prepare('UPDATE shops SET title = ?, items = ?, updated_at = ? WHERE id = ?')
      .bind(title, itemsJson, now(), id)
      .run();
    const next = await loadShop(env, id);
    return jsonResponse(projectShop(next!));
  } catch (e: any) {
    return errorResponse(500, e.message || '更新失败');
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
