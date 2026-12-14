// 圆桌物资投送·商店类型（与 functions/api/shops/_shared.ts 同构）
import type { EquipmentItem } from './equipment';

export type ShopStatus = 'draft' | 'open' | 'closed';

export interface ShopPrice {
  amount: number;
  unit: 'pp' | 'gp' | 'ep' | 'sp' | 'cp';
}

/** 商店商品项：冻结的装备库快照 + DM 定价（price 为结算权威） */
export interface ShopItem {
  id: string;
  equipmentId: string;
  equipmentSnapshot: EquipmentItem;
  price: ShopPrice;
  /** 首期不追踪库存（恒 null） */
  stock: number | null;
}

export interface Shop {
  id: string;
  campaignId: string;
  title: string;
  status: ShopStatus;
  items: ShopItem[];
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}
