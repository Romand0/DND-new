// 商店状态流转：open（广播商店开放通知给已绑定玩家）/ close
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
} from '../../../_utils';
import { loadShop, projectShop, type ShopRow } from '../_shared';
import { listBoundUserIds } from '../../table/_shared';

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context;
  const id = decodePathParam(params.id);
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!assertCampaignWrite(ctx, auth)) return errorResponse(403, '需要 DM 权限');

  const row = await loadShop(env, id);
  if (!row || row.campaign_id !== ctx.campaignId) return errorResponse(404, '商店不存在');

  const body = await readJsonBody<{ status?: string }>(request);
  const target = body?.status;
  if (target !== 'open' && target !== 'closed') return errorResponse(400, '非法目标状态');

  const ts = now();
  const wasOpen = row.status === 'open';

  try {
    await env.DB
      .prepare('UPDATE shops SET status = ?, updated_at = ? WHERE id = ?')
      .bind(target, ts, id)
      .run();

    if (target === 'open' && !wasOpen) {
      const users = await listBoundUserIds(env, ctx.campaignId);
      if (users.length > 0) {
        const payload = JSON.stringify({
          supplyKind: 'shop',
          shopId: id,
          shopTitle: row.title,
          title: row.title,
          note: '',
        });
        const stmt = env.DB.prepare(
          `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, reply_message_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'supply', ?, 'pending', NULL, ?, ?)`,
        );
        await env.DB.batch(users.map(uid => stmt.bind(crypto.randomUUID(), ctx.campaignId, auth.sub, uid, payload, ts, ts)));
      }
    }

    const next = await loadShop(env, id) as ShopRow;
    return jsonResponse(projectShop(next));
  } catch (e: any) {
    return errorResponse(500, e.message || '状态更新失败');
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
