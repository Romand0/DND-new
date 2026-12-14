// 装备定向投送：DM 把装备写入目标角色背包 + 生成一条 supply 到货通知（服务端原子，乐观锁）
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
import { findBoundUserId } from './_shared';
import { buildEquipmentInstance } from '../shops/_shared';

interface DeliverItemInput {
  equipmentId?: string;
  equipmentSnapshot?: Record<string, any>;
  quantity?: number;
}

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!assertCampaignWrite(ctx, auth)) return errorResponse(403, '需要 DM 权限');

  const body = await readJsonBody<any>(request);
  const characterId = typeof body?.characterId === 'string' ? body.characterId : '';
  const rawItems: DeliverItemInput[] = Array.isArray(body?.items) ? body.items : [];
  if (!characterId) return errorResponse(400, '缺少目标角色');
  if (rawItems.length === 0) return errorResponse(400, '至少需要一件装备');

  const charRow = await env.DB
    .prepare('SELECT data, name, campaign_id, updated_at FROM characters WHERE id = ?')
    .bind(characterId)
    .first<{ data: string; name: string; campaign_id: string | null; updated_at: number }>();
  if (!charRow || charRow.campaign_id !== ctx.campaignId) return errorResponse(404, '角色不在当前团组');

  const boundUserId = await findBoundUserId(env, characterId);
  if (!boundUserId) return errorResponse(409, '目标角色未绑定玩家账号');

  // 逐件解析快照（优先 equipmentId 载入装备库，否则用 DM 提供快照）
  const resolved: { name: string; quantity: number; equipmentId?: string; snapshot: Record<string, any> }[] = [];
  for (const it of rawItems) {
    const quantity = Number.isFinite(it.quantity) ? Math.floor(it.quantity as number) : 1;
    if (quantity < 1) return errorResponse(400, '投送数量必须 ≥ 1');
    let snapshot: Record<string, any> | null = null;
    let equipmentId: string | undefined;
    if (typeof it.equipmentId === 'string' && it.equipmentId) {
      equipmentId = it.equipmentId;
      const tpl = await env.DB.prepare('SELECT data FROM equipments WHERE id = ?').bind(equipmentId).first<{ data: string }>();
      if (!tpl) return errorResponse(400, `装备库中不存在该装备（equipmentId: ${equipmentId}）`);
      try {
        snapshot = JSON.parse(tpl.data);
      } catch {
        return errorResponse(400, `装备快照解析失败（equipmentId: ${equipmentId}）`);
      }
    } else if (it.equipmentSnapshot && typeof it.equipmentSnapshot === 'object') {
      snapshot = it.equipmentSnapshot;
      equipmentId = typeof snapshot.id === 'string' ? snapshot.id : undefined;
    }
    if (!snapshot) return errorResponse(400, '装备缺少 equipmentId 或快照');
    resolved.push({ name: snapshot.name || '物品', quantity, equipmentId, snapshot });
  }

  let character: any;
  try {
    character = JSON.parse(charRow.data);
  } catch {
    return errorResponse(500, '角色卡解析失败');
  }

  const instances = resolved.map(r => buildEquipmentInstance(characterId, r.snapshot, r.quantity));
  const next = {
    ...character,
    equipment: [...(Array.isArray(character.equipment) ? character.equipment : []), ...instances],
  };
  const ts = now();
  next.updatedAt = ts;

  const supplyPayload = JSON.stringify({
    supplyKind: 'equipment',
    characterId,
    characterName: charRow.name || character.name || '',
    items: resolved.map((r, i) => ({
      name: r.name,
      quantity: r.quantity,
      equipmentId: r.equipmentId,
      equipmentSnapshot: r.snapshot,
    })),
    note: typeof body?.note === 'string' ? body.note : '',
    deliveredAt: ts,
  });

  const logStmt = env.DB.prepare(
    'INSERT INTO character_logs (id, campaign_id, character_id, category, kind, title, detail, source, actor_id, battle_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
  );

  try {
    const [charResult] = await env.DB.batch([
      env.DB
        .prepare('UPDATE characters SET data = ?, name = ?, class = ?, level = ?, race = ?, updated_at = ? WHERE id = ? AND updated_at = ?')
        .bind(
          JSON.stringify(next),
          next.name || '',
          next.profession?.class || next.class || '',
          next.level ?? 1,
          next.race || '',
          ts,
          characterId,
          charRow.updated_at,
        ),
      logStmt.bind(
        crypto.randomUUID(),
        ctx.campaignId,
        characterId,
        'supply',
        'equipment_delivery',
        `装备投送：${resolved.map(r => `${r.name}×${r.quantity}`).join('、')}`,
        JSON.stringify({ items: resolved.map(r => ({ equipmentId: r.equipmentId, quantity: r.quantity })) }),
        'supply',
        auth.sub,
        ts,
      ),
      env.DB.prepare(
        `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, reply_message_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'supply', ?, 'pending', NULL, ?, ?)`,
      ).bind(crypto.randomUUID(), ctx.campaignId, auth.sub, boundUserId, supplyPayload, ts, ts),
    ]);

    if (!charResult?.meta?.changes) {
      return errorResponse(409, '角色卡已被其他操作修改，请刷新后重试');
    }
    return jsonResponse({ success: true, characterId, delivered: resolved.length });
  } catch (e: any) {
    return errorResponse(500, e.message || '装备投送失败');
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
