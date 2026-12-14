// 商店定价换算（前端展示用）：与服务端 functions/api/shops/_shared.ts 的 priceToCopper 同口径。
// 1pp=1000cp, 1gp=100cp, 1ep=20cp, 1sp=10cp；单列成模块供探针断言前后端一致。
export type ShopPriceUnit = 'pp' | 'gp' | 'ep' | 'sp' | 'cp';

export function shopPriceToCopper(amount: number, unit: ShopPriceUnit): number {
  const value = Math.floor(amount || 0);
  switch (unit) {
    case 'pp': return value * 1000;
    case 'gp': return value * 100;
    case 'ep': return value * 20;
    case 'sp': return value * 10;
    default: return value;
  }
}
