// E2E probe: 圆桌物资投送纯函数层（定价换算前后端一致、装备实例构造、商店快照投影、货币结算口径）
// SQL 原子批 / 乐观锁 409 / 广播条数需 wrangler pages dev + 0023 迁移实测，本探针不 mock DB。
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';
const QUIET = process.env.QUIET === '1' || process.argv.includes('--quiet');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; if (!QUIET) console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, extra === undefined ? '' : JSON.stringify(extra)); }
}

const USER = { id: 'e2e', username: 'e2e-dm', role: 'dm', isAdmin: true };

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addInitScript((u) => {
    localStorage.setItem('auth_token', 'e2e-fake-token');
    localStorage.setItem('auth_user', JSON.stringify(u));
  }, USER);
  await ctx.route('**/api/auth/me', r => r.fulfill({ json: { user: USER } }));

  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });

  const result = await page.evaluate(async () => {
    const backend = await import('/functions/api/shops/_shared.ts');
    const pricing = await import('/src/data/shopPricing.ts');
    const { characterStore } = await import('/src/data/characterStore.ts');

    const units = ['pp', 'gp', 'ep', 'sp', 'cp'];
    const priceDrift = units
      .map(unit => ({
        unit,
        backend: backend.priceToCopper({ amount: 3, unit }),
        frontend: pricing.shopPriceToCopper(3, unit),
        store: characterStore.priceToCopper({ amount: 3, unit }),
      }))
      .filter(row => row.backend !== row.frontend || row.backend !== row.store);

    const sample = {
      id: 'tpl-sword',
      name: '长剑',
      category: '武器',
      subtype: '军用近战',
      weight: 3,
      price: { amount: 15, unit: 'gp' },
      description: '测试',
      isCustom: false,
      tags: [],
    };
    const original = JSON.parse(JSON.stringify(sample));
    const a = backend.buildEquipmentInstance('char-1', sample, 2);
    const b = backend.buildEquipmentInstance('char-1', sample, 2);
    const fallback = backend.buildEquipmentInstance('char-2', { ...sample, packSize: 20 }, 0);
    const blank = backend.buildEquipmentInstance('char-3', { id: 'x' }, 1);

    const row = {
      id: 'shop-1',
      campaign_id: 'camp-1',
      title: '铁砧镇杂货铺',
      status: 'open',
      items: JSON.stringify([
        { id: 'it-1', equipmentId: 'tpl-sword', equipmentSnapshot: sample, price: { amount: 120, unit: 'gp' }, stock: null },
      ]),
      created_by: 'dm-1',
      created_at: 1700000000000,
      updated_at: 1700000001000,
    };
    const projected = backend.projectShop(row);
    const brokenRow = { ...row, items: '{not-json' };

    const currency = { pp: 5, gp: 1, ep: 0, sp: 0, cp: 0 };
    return {
      priceDrift,
      a,
      b,
      fallback,
      blank,
      sampleUntouched: JSON.stringify(sample) === JSON.stringify(original),
      projected: {
        title: projected.title,
        status: projected.status,
        itemCount: projected.items.length,
        snapshotName: projected.items[0]?.equipmentSnapshot?.name,
        price: projected.items[0]?.price,
        stock: projected.items[0]?.stock,
      },
      brokenItems: backend.parseShopItems(brokenRow),
      currency: {
        backend: backend.currencyToCopper(currency),
        store: characterStore.currencyToCopper(currency),
        // 1000cp 支出：pp 保留原值，只扣 gp 以下的 100cp
        backendDeduct: backend.deductCurrency(currency, 1000),
        storeDeduct: characterStore.deductCurrency(currency, 1000),
        backendOverspend: backend.deductCurrency(currency, 999999),
      },
    };
  });

  const r = result;
  check('1 定价换算前后端与 characterStore 全单位一致', r.priceDrift.length === 0, r.priceDrift);
  check('2 装备实例 childId 唯一且保留模板 id', r.a.childId !== r.b.childId && r.a.id === 'tpl-sword', { a: r.a.childId, b: r.b.childId });
  check('3 装备实例继承数量与分类字段', r.a.quantity === 2 && r.a.category === '武器' && r.a.subtype === '军用近战', r.a);
  check('4 非法数量回退 packSize', r.fallback.quantity === 20, r.fallback);
  check('5 缺省名称与分类兜底', r.blank.name === '未命名物品' && r.blank.category === '杂项', r.blank);
  check('6 构造实例不修改源快照', r.sampleUntouched === true);
  check('7 商店行投影转驼峰并解析商品', r.projected.title === '铁砧镇杂货铺' && r.projected.itemCount === 1 && r.projected.price.amount === 120, r.projected);
  check('8 商品快照冻结且定价独立于装备快照', r.projected.snapshotName === '长剑' && r.projected.price.unit === 'gp' && r.projected.price.amount !== 15, r.projected);
  check('9 损坏 items 解析为空数组不抛', Array.isArray(r.brokenItems) && r.brokenItems.length === 0, r.brokenItems);
  check('10 货币转铜币前后端一致且 pp 不计入', r.currency.backend === 100 && r.currency.store === 100, r.currency);
  check('11 扣款前后端一致且保留 pp', r.currency.backendDeduct.pp === 5 && JSON.stringify(r.currency.backendDeduct) === JSON.stringify(r.currency.storeDeduct), r.currency);
  check('12 超额扣款原样返回', r.currency.backendOverspend.gp === 1 && r.currency.backendOverspend.pp === 5, r.currency.backendOverspend);

  await browser.close();
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILED'} — pass=${pass} fail=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
