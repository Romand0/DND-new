// 宝藏只读投送：DM 把宝藏快照广播给团组已绑定玩家（不可变信息消息，不提供领取写入）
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
import { listBoundUserIds } from './_shared';

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!assertCampaignWrite(ctx, auth)) return errorResponse(403, '需要 DM 权限');

  const body = await readJsonBody<any>(request);
  const treasure = body?.treasure;
  if (!treasure || typeof treasure !== 'object') return errorResponse(400, '缺少宝藏快照');
  if (typeof treasure.title !== 'string') return errorResponse(400, '宝藏缺少标题');
  if (!Array.isArray(treasure.items)) return errorResponse(400, '宝藏缺少物品清单');

  const payload = JSON.stringify({
    supplyKind: 'treasure',
    treasureId: typeof treasure.id === 'string' ? treasure.id : '',
    title: treasure.title,
    currency: treasure.currency ?? { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
    items: treasure.items,
    experience: Number.isFinite(treasure.experience) ? treasure.experience : 0,
    note: typeof body?.note === 'string' ? body.note : '',
    snapshotAt: now(),
  });

  try {
    const users = await listBoundUserIds(env, ctx.campaignId);
    if (users.length > 0) {
      const ts = now();
      const stmt = env.DB.prepare(
        `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, reply_message_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'supply', ?, 'pending', NULL, ?, ?)`,
      );
      await env.DB.batch(users.map(uid => stmt.bind(crypto.randomUUID(), ctx.campaignId, auth.sub, uid, payload, ts, ts)));
    }
    return jsonResponse({ delivered: users.length });
  } catch (e: any) {
    return errorResponse(500, e.message || '宝藏投送失败');
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
