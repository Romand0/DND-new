// 商店：GET 列表（DM 全量 / 玩家仅 open）+ POST 创建（DM）
import {
  jsonResponse,
  errorResponse,
  handleOptions,
  authenticateRequest,
  readJsonBody,
  now,
  getCampaignContext,
  assertCampaignWrite,
} from '../../_utils';
import { loadShop, projectShop, buildShopItems, type ShopRow } from './_shared';

export async function onRequestGet(context: any): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const url = new URL(request.url);
  const all = url.searchParams.get('all') === '1' && (auth.isAdmin || ctx.role === 'dm');
  try {
    const stmt = all
      ? env.DB.prepare('SELECT * FROM shops WHERE campaign_id = ? ORDER BY updated_at DESC').bind(ctx.campaignId)
      : env.DB.prepare("SELECT * FROM shops WHERE campaign_id = ? AND status = 'open' ORDER BY updated_at DESC").bind(ctx.campaignId);
    const result = await stmt.all<ShopRow>();
    return jsonResponse((result.results ?? []).map(projectShop));
  } catch (e: any) {
    return errorResponse(500, e.message || '查询失败');
  }
}

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!assertCampaignWrite(ctx, auth)) return errorResponse(403, '需要 DM 权限');

  const body = await readJsonBody<any>(request);
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!title) return errorResponse(400, '缺少商店标题');

  const built = await buildShopItems(env, body?.items);
  if ('error' in built) return errorResponse(400, built.error);

  const id = crypto.randomUUID();
  const ts = now();
  try {
    await env.DB
      .prepare(
        'INSERT INTO shops (id, campaign_id, title, status, items, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(id, ctx.campaignId, title, 'draft', JSON.stringify(built.items), auth.sub, ts, ts)
      .run();
    const row = await loadShop(env, id);
    return jsonResponse(projectShop(row as ShopRow), 201);
  } catch (e: any) {
    return errorResponse(500, e.message || '创建失败');
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
