// functions/api/shops/_shared.ts
// 商店共享类型与工具：货币换算 / 装备实例构造 / 商店读取（与 src/data/characterStore.ts 口径一致）
import type { Env } from '../../_utils';

export type ShopStatus = 'draft' | 'open' | 'closed';
export type ShopPriceUnit = 'pp' | 'gp' | 'ep' | 'sp' | 'cp';

export interface ShopPrice {
  amount: number;
  unit: ShopPriceUnit;
}

export interface ShopItemRow {
  id: string;
  equipmentId: string;
  equipmentSnapshot: Record<string, unknown>;
  price: ShopPrice;
  stock: number | null;
}

export interface ShopRow {
  id: string;
  campaign_id: string;
  title: string;
  status: string;
  items: string;
  created_by: string;
  created_at: number;
  updated_at: number;
}

export interface Currency {
  pp: number;
  gp: number;
  ep: number;
  sp: number;
  cp: number;
}

const PRICE_UNITS: ShopPriceUnit[] = ['pp', 'gp', 'ep', 'sp', 'cp'];
const SHOP_STATUSES: ShopStatus[] = ['draft', 'open', 'closed'];

export function isShopStatus(v: unknown): v is ShopStatus {
  return typeof v === 'string' && SHOP_STATUSES.includes(v as ShopStatus);
}

export function isValidUnit(v: unknown): v is ShopPriceUnit {
  return typeof v === 'string' && PRICE_UNITS.includes(v as ShopPriceUnit);
}

/** 单价 → 铜币（1pp=1000cp, 1gp=100cp, 1ep=20cp, 1sp=10cp），对齐 characterStore.priceToCopper */
export function priceToCopper(price: ShopPrice | undefined): number {
  if (!price) return 0;
  const amount = Math.floor(price.amount || 0);
  switch (price.unit) {
    case 'pp': return amount * 1000;
    case 'gp': return amount * 100;
    case 'ep': return amount * 20;
    case 'sp': return amount * 10;
    default: return amount;
  }
}

/** 货币转铜币总数（pp 不参与，与 characterStore.currencyToCopper 一致） */
export function currencyToCopper(c: Currency): number {
  return Math.floor(c.cp || 0) + Math.floor(c.sp || 0) * 10 + Math.floor(c.ep || 0) * 20 + Math.floor(c.gp || 0) * 100;
}

/** 铜币规范化拆分（gp 优先，不产生 pp） */
export function copperToCurrency(totalCp: number): Currency {
  let t = Math.floor(totalCp);
  if (t < 0) t = 0;
  const gp = Math.floor(t / 100); t -= gp * 100;
  const ep = Math.floor(t / 20); t -= ep * 20;
  const sp = Math.floor(t / 10); t -= sp * 10;
  const cp = t;
  return { pp: 0, gp, ep, sp, cp };
}

/** 扣款：从 gp/ep/sp/cp 扣除，pp 保留原值；不足原样返回 */
export function deductCurrency(c: Currency, totalCp: number): Currency {
  const remain = currencyToCopper(c) - Math.floor(totalCp);
  if (remain < 0) return { ...c };
  return { ...copperToCurrency(remain), pp: c.pp || 0 };
}

export function buildChildId(charId: string): string {
  return `${charId}-${crypto.randomUUID()}`;
}

/** 由冻结快照构造背包实例（保留模板 id，生成唯一 childId） */
export function buildEquipmentInstance(
  charId: string,
  snapshot: Record<string, any>,
  quantity: number,
): Record<string, any> {
  const qty = Number.isFinite(quantity) && quantity > 0
    ? Math.floor(quantity)
    : (typeof snapshot.packSize === 'number' && snapshot.packSize > 0 ? snapshot.packSize : 1);
  const inst: Record<string, any> = {
    ...snapshot,
    id: snapshot.id,
    childId: buildChildId(charId),
    quantity: qty,
  };
  if (typeof inst.name !== 'string' || !inst.name.trim()) inst.name = '未命名物品';
  if (typeof inst.category !== 'string' || !inst.category.trim()) inst.category = '杂项';
  return inst;
}

export async function loadShop(env: Env, id: string): Promise<ShopRow | null> {
  return env.DB
    .prepare('SELECT * FROM shops WHERE id = ?')
    .bind(id)
    .first<ShopRow>();
}

/**
 * 校验并构建商品项：逐件载入装备库快照（冻结）+ 校验 DM 定价。
 * 返回 { items } 或 { error }（首个错误字段）。price 为结算权威。
 */
export async function buildShopItems(
  env: Env,
  rawItems: unknown,
): Promise<{ items: ShopItemRow[] } | { error: string }> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return { error: '至少需要一件商品' };
  const items: ShopItemRow[] = [];
  for (const raw of rawItems as any[]) {
    const equipmentId = typeof raw?.equipmentId === 'string' ? raw.equipmentId : '';
    if (!equipmentId) return { error: '商品缺少 equipmentId' };
    const price = raw?.price;
    if (!price || !Number.isFinite(price.amount) || price.amount < 0 || !isValidUnit(price.unit)) {
      return { error: `商品售价非法（equipmentId: ${equipmentId}）` };
    }
    const tpl = await env.DB
      .prepare('SELECT data FROM equipments WHERE id = ?')
      .bind(equipmentId)
      .first<{ data: string }>();
    if (!tpl) return { error: `装备库中不存在该商品（equipmentId: ${equipmentId}）` };
    let snapshot: Record<string, any>;
    try {
      snapshot = JSON.parse(tpl.data);
    } catch {
      return { error: `商品快照解析失败（equipmentId: ${equipmentId}）` };
    }
    items.push({
      id: typeof raw?.id === 'string' && raw.id ? raw.id : crypto.randomUUID(),
      equipmentId,
      equipmentSnapshot: snapshot,
      price: { amount: Math.floor(price.amount), unit: price.unit },
      stock: null,
    });
  }
  return { items };
}

export function parseShopItems(row: ShopRow): ShopItemRow[] {
  try {
    const parsed = JSON.parse(row.items || '[]');
    return Array.isArray(parsed) ? parsed as ShopItemRow[] : [];
  } catch {
    return [];
  }
}

/** 商店行 → API 形状（items 解析为数组） */
export function projectShop(row: ShopRow) {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    title: row.title,
    status: row.status,
    items: parseShopItems(row),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
