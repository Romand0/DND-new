// 探针：拓展规则书接入 + 机制覆盖默认——纯引擎断言，无 UI
// 运行：QUIET=1 node scripts/probes/probe-expansion-override.cjs
// 覆盖点：
//   1) 拓展书登记为 expansion 分类，进入「拓展」分区
//   2) 规则书集只影响可见性：未选塔莎时其条目被滤掉，选中后可见
//   3) 塔莎·剑歌把「AC +智力调整值（至少+1）」以 status 通道接入引擎（覆盖无甲 AC 默认公式）
//   4) 属性→AC 加值纯函数（智力 +3 → +3，-2 → 保底 +1，缺卡 → 保底 +1）
const path = require('path');
const { createJiti } = require('jiti');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

// node 环境 localStorage 兜底：多个 store / statusLibrary 在导入或读取时访问它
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
  // ---- 1) 拓展书登记 ----
  const pubs = await jiti.import('@/data/publications');
  const tasha = pubs.resolvePublication('塔莎的万事坩埚');
  check('塔莎归拓展分类', tasha.category === 'expansion', tasha);
  const cats = pubs.listPublicationsByCategory();
  check('拓展分区含塔莎', cats.expansion.some((p) => p.source === '塔莎的万事坩埚'), cats.expansion.map((p) => p.source));
  check('模组分区不含塔莎', !cats.module.some((p) => p.source === '塔莎的万事坩埚'));

  // ---- 2) 规则书集只影响可见性 ----
  const scope = await jiti.import('@/data/libraryScope');
  const item = { id: 'tce-probe', name: '探针条目', source: '塔莎的万事坩埚', campaignId: null };
  scope.setRulebookScope(['玩家手册 2014']);
  check('未选塔莎时隐藏其条目', scope.filterByCampaignScope([item]).length === 0);
  scope.setRulebookScope(['玩家手册 2014', '塔莎的万事坩埚']);
  check('选中塔莎后条目可见', scope.filterByCampaignScope([item]).length === 1);

  // ---- 3) 剑歌机制接入（覆盖 AC 默认） ----
  const caps = await jiti.import('@/data/featureCapabilities');
  const cap = caps.resolveFeatureCapability('剑歌');
  check('剑歌走 status 通道', cap.channel === 'status', cap);
  check('绑定 bladesong 状态', cap.status?.statusKey === 'bladesong', cap.status);
  check('AC 取智力调整值、保底 +1', cap.status?.acFromAbility === 'intelligence' && cap.status?.acMin === 1, cap.status);
  check('剑歌声明可选拓展规则门控', cap.status?.requiresRuleVariant === 'tce-bladesong', cap.status);

  // 门控行为：未挂载 tce-bladesong 时，通道执行器拒绝激活（不落 status 实例）
  const variantScope = await jiti.import('@/data/ruleVariantScope');
  const runner = await jiti.import('@/data/featureChannelRunner');
  const fakeRecord = { id: 'probe-record', combatants: [], mode: 'simulation' };
  const fakeCombatant = { id: 'probe-swordsinger', name: '剑咏', isPc: false, isDead: false };
  variantScope.setRuleVariantScope([]);
  const offResult = runner.executeFeatureChannel(fakeRecord, fakeCombatant, '剑歌', 0);
  check(
    '未挂载剑歌：拒绝激活并提示未启用',
    /未启用/.test(offResult.note || '') && !offResult.statusInstanceId,
    offResult,
  );
  variantScope.setRuleVariantScope(null);

  const statusLibModule = await jiti.import('@/data/statusLibrary');
  const bladesong = statusLibModule.default.get('bladesong');
  check('状态库登记 bladesong', !!bladesong, !!bladesong);
  check(
    'bladesong 携带 ac_modifier 效果',
    !!bladesong?.effects?.some((e) => e.type === 'ac_modifier'),
    bladesong?.effects,
  );

  // ---- 4) 属性→AC 加值纯函数 ----
  const { abilityAcBonus } = await jiti.import('@/data/featureAcBonus');
  const mkChar = (mod) => ({
    abilities: {
      strength: { score: 10, modifier: 0 },
      dexterity: { score: 10, modifier: 0 },
      constitution: { score: 10, modifier: 0 },
      intelligence: { score: 10, modifier: mod },
      wisdom: { score: 10, modifier: 0 },
      charisma: { score: 10, modifier: 0 },
    },
  });
  check('智力 +3 → AC +3', abilityAcBonus(mkChar(3), 'intelligence', 1) === 3, abilityAcBonus(mkChar(3), 'intelligence', 1));
  check('智力 -2 → 保底 +1', abilityAcBonus(mkChar(-2), 'intelligence', 1) === 1, abilityAcBonus(mkChar(-2), 'intelligence', 1));
  check('缺角色卡 → 保底 +1', abilityAcBonus(null, 'intelligence', 1) === 1, abilityAcBonus(null, 'intelligence', 1));

  console.log(`\n${fail === 0 ? 'OK' : 'FAIL'} ${pass} pass / ${fail} fail`);
  if (fail > 0) { console.log('failed:', failures.join(', ')); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
