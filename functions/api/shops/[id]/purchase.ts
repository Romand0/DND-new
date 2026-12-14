// 玩家自助购买：校验绑定/在售/定价/余额 → 扣款 + 写背包（服务端原子，乐观锁）
import {
  jsonResponse,
  errorResponse,
  handleOptions,
  authenticateRequest,
  readJsonBody,
  now,
  getCampaignContext,
  decodePathParam,
} from '../../../_utils';
import { isCharacterBoundTo } from '../../table/_shared';
import {
  loadShop,
  parseShopItems,
  priceToCopper,
  currencyToCopper,
  deductCurrency,
  buildEquipmentInstance,
} from '../_shared';

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context;
  const id = decodePathParam(params.id);

  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const body = await readJsonBody<any>(request);
  const characterId = typeof body?.characterId === 'string' ? body.characterId : '';
  const shopItemId = typeof body?.shopItemId === 'string' ? body.shopItemId : '';
  const quantity = Number.isFinite(body?.quantity) ? Math.floor(body.quantity) : 1;
  if (!characterId || !shopItemId) return errorResponse(400, '缺少 characterId 或 shopItemId');
  if (quantity < 1) return errorResponse(400, '购买数量必须 ≥ 1');

  // 归属校验：只能购买写入自己绑定的角色
  if (!(await isCharacterBoundTo(env, auth.sub, characterId))) {
    return errorResponse(403, '无权操作该角色');
  }

  const shop = await loadShop(env, id);
  if (!shop || shop.campaign_id !== ctx.campaignId) return errorResponse(404, '商店不存在');
  if (shop.status !== 'open') return errorResponse(409, '商店未开放或已关闭');

  const item = parseShopItems(shop).find(it => it.id === shopItemId);
  if (!item) return errorResponse(409, '商品已下架');

  const charRow = await env.DB
    .prepare('SELECT data, campaign_id, updated_at FROM characters WHERE id = ?')
    .bind(characterId)
    .first<{ data: string; campaign_id: string | null; updated_at: number }>();
  if (!charRow || charRow.campaign_id !== ctx.campaignId) return errorResponse(404, '角色卡不存在');

  let character: any;
  try {
    character = JSON.parse(charRow.data);
  } catch {
    return errorResponse(500, '角色卡解析失败');
  }

  const costCp = priceToCopper(item.price) * quantity;
  const currency = character.currency ?? { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };
  if (currencyToCopper(currency) < costCp) {
    return errorResponse(409, '余额不足');
  }

  const nextCurrency = deductCurrency(currency, costCp);
  const instance = buildEquipmentInstance(characterId, item.equipmentSnapshot, quantity);
  const next = {
    ...character,
    currency: nextCurrency,
    equipment: [...(Array.isArray(character.equipment) ? character.equipment : []), instance],
  };
  const ts = now();
  next.updatedAt = ts;

  const logStmt = env.DB.prepare(
    'INSERT INTO character_logs (id, campaign_id, character_id, category, kind, title, detail, source, actor_id, battle_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
  );
  const detail = JSON.stringify({
    shopId: shop.id,
    shopItemId: item.id,
    equipmentId: item.equipmentId,
    childId: instance.childId,
    quantity,
    costCp,
    price: item.price,
  });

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
        'trade',
        'purchase',
        `购买：${item.equipmentSnapshot?.name || '物品'} ×${quantity}`,
        detail,
        'shop',
        auth.sub,
        ts,
      ),
    ]);

    if (!charResult?.meta?.changes) {
      return errorResponse(409, '角色卡已被其他操作修改，请刷新后重试');
    }
    return jsonResponse({
      success: true,
      characterId,
      currency: nextCurrency,
      itemName: instance.name,
      quantity,
      costCp,
    });
  } catch (e: any) {
    return errorResponse(500, e.message || '购买失败');
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
