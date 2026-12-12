// 探针：团组规则书集未知（空集）时四库 fail-open，不得整体滤空
// 运行：QUIET=1 node scripts/probes/probe-library-scope-failopen.cjs
// 覆盖点：
//   1) 空规则书集（团组接口失败/迁移未执行）下出版物条目仍可见——怪物图鉴选取窗口不空
//   2) 空规则书集下仍隐藏其它团组的私有条目
//   3) 非空规则书集保持原过滤语义（未选书时隐藏其出版物条目）
const path = require('path');
const { createJiti } = require('jiti');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

const mem = new Map();
global.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  clear: () => mem.clear(),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
mem.set('auth_token', 'probe-token'); // 非访客态，走规则书集过滤分支

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });

async function main() {
  const scope = await jiti.import('@/data/libraryScope');

  const pubMonster = { id: 'pub-m', source: '怪物图鉴 2014', campaignId: null };
  const privSelf = { id: 'priv-self', source: '玩家手册 2014', campaignId: 'campaign-self' };
  const privOther = { id: 'priv-other', source: '玩家手册 2014', campaignId: 'campaign-other' };

  // 1) 空规则书集：出版物条目 fail-open，不得整体滤空（否则怪物图鉴选取为空）
  scope.setRulebookScope([]);
  const emptyView = scope.filterByCampaignScope([pubMonster, privOther]);
  check('空规则书集下出版物条目可见', emptyView.some((x) => x.id === 'pub-m'), emptyView);
  check('空规则书集下其它团组私有条目仍隐藏', !emptyView.some((x) => x.id === 'priv-other'), emptyView);

  // 2) 非空规则书集：只放行已选书，未选书的出版物条目隐藏
  scope.setRulebookScope(['玩家手册 2014']);
  check('选玩家手册时不显示怪物图鉴条目', scope.filterByCampaignScope([pubMonster]).length === 0);
  check('非本团组私有条目仍隐藏', scope.filterByCampaignScope([privSelf]).length === 0); // privSelf 属他团，cid 不匹配

  scope.setRulebookScope(['玩家手册 2014', '怪物图鉴 2014']);
  check('选中怪物图鉴后条目可见', scope.filterByCampaignScope([pubMonster]).length === 1);

  console.log(`\n${fail === 0 ? 'OK' : 'FAIL'} ${pass} pass / ${fail} fail`);
  if (fail > 0) { console.log('failed:', failures.join(', ')); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
