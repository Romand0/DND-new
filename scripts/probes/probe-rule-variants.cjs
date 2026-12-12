// 探针：拓展规则目录（provenance）+ 团组层选集（子集挂载）+ 引擎查询钩子——纯数据断言，无 UI
// 运行：QUIET=1 node scripts/probes/probe-rule-variants.cjs
// 覆盖点：
//   1) 目录每条规则都带来源/分类/作用域；剑歌标源塔莎且 implemented
//   2) 默认空集：全部规则不启用（行为保持 5e 默认）
//   3) 注入子集后只启用所选；脏 id / 未登记 id 被忽略
//   4) 按来源分组供 UI「特殊规则」分区
const path = require('path');
const { createJiti } = require('jiti');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });

async function main() {
  const catalog = await jiti.import('@/data/ruleVariants');
  const scope = await jiti.import('@/data/ruleVariantScope');
  const list = catalog.RULE_VARIANTS;

  // ---- 1) 目录 provenance 完整 ----
  check('目录非空', Array.isArray(list) && list.length > 0, list.length);
  const required = ['id', 'name', 'nameEn', 'source', 'category', 'domain', 'summary'];
  const missing = list.filter((r) => required.some((k) => !r[k]));
  check('每条规则字段齐全', missing.length === 0, missing.map((r) => r.id));
  const cats = new Set(['grafted', 'optional', 'variant', 'subsystem']);
  check('分类均在枚举内', list.every((r) => cats.has(r.category)), list.map((r) => r.id + ':' + r.category));

  const bladesong = catalog.resolveRuleVariant('tce-bladesong');
  check('剑歌标源塔莎', bladesong && bladesong.source === '塔莎的万事坩埚', bladesong && bladesong.source);
  check('剑歌已接入引擎', bladesong && bladesong.implemented === true, bladesong && bladesong.implemented);
  check('剑歌归类 optional（可选拓展规则）', bladesong && bladesong.category === 'optional', bladesong && bladesong.category);
  check('剑歌可挂载（非内嵌常开）', bladesong && bladesong.mountable === true, bladesong && bladesong.mountable);

  const flank = catalog.resolveRuleVariant('dmg-flanking');
  check('夹击归类 optional 且未接入', flank && flank.category === 'optional' && flank.implemented === false, flank);

  // ---- 1b) 已内嵌的三处嫁接规则 + AoE 网格 ----
  const fire = catalog.resolveRuleVariant('homebrew-fire-lighting');
  check('火焰照明标源自创且已接入', fire && fire.source === '自创（社区经验）' && fire.implemented === true, fire);
  check('火焰照明带回溯 codeRef', fire && /visionRules\.ts/.test(fire.codeRef || ''), fire && fire.codeRef);

  const scroll = catalog.resolveRuleVariant('dmg2024-spell-scroll-price');
  check('卷轴价格标源城主指南2024且已接入', scroll && scroll.source === '城主指南 2024' && scroll.implemented === true, scroll);
  check('卷轴价格标注 5R 口径', scroll && /5R/.test(scroll.note || ''), scroll && scroll.note);

  const harptos = catalog.resolveRuleVariant('scag-harptos-festivals');
  check('哈普托斯历标源剑湾且已接入', harptos && harptos.source === '剑湾冒险者指南' && harptos.implemented === true, harptos);

  const aoe = catalog.resolveRuleVariant('dmg-xge-aoe-grid');
  check('效应范围转格已接入', aoe && aoe.category === 'variant' && aoe.implemented === true, aoe);
  check('效应范围附带 XGtE 说明', aoe && /XGtE/.test(aoe.note || ''), aoe && aoe.note);

  // ---- 2) 未配置 → 回落默认；显式空集 → 全部关闭 ----
  check('未配置：火焰照明默认开启', scope.isRuleVariantEnabled('homebrew-fire-lighting') === true);
  check('未配置：剑歌默认不启用', scope.isRuleVariantEnabled('tce-bladesong') === false);
  scope.setRuleVariantScope([]);
  check('显式空集：火焰照明关闭', scope.isRuleVariantEnabled('homebrew-fire-lighting') === false);
  check('显式空集：已启用列表为空', scope.getEnabledRuleVariants().length === 0, scope.getEnabledRuleVariants());

  // ---- 3) 子集挂载 + 脏 id 过滤 ----
  scope.setRuleVariantScope(['tce-bladesong']);
  check('注入子集：剑歌启用', scope.isRuleVariantEnabled('tce-bladesong') === true);
  check('注入子集：未选规则不启用', scope.isRuleVariantEnabled('dmg-flanking') === false);
  check('注入子集：已启用列表只含所选', scope.getEnabledRuleVariants().length === 1, scope.getEnabledRuleVariants().map((r) => r.id));

  scope.setRuleVariantScope(['tce-bladesong', 'not-a-real-id', '', null]);
  const enabledIds = scope.getEnabledRuleVariants().map((r) => r.id);
  check('未登记/空 id 被目录解析过滤', enabledIds.length === 1 && enabledIds[0] === 'tce-bladesong', enabledIds);

  scope.setRuleVariantScope(null);
  check('null 回落默认：火焰照明开启', scope.isRuleVariantEnabled('homebrew-fire-lighting') === true);

  // ---- 3b) 引擎门控：火焰区域照明随团组开关生效 ----
  const vision = await jiti.import('@/data/visionRules');
  const fireBg = { ambientLight: 'darkness', zones: [{ type: 'fire', cells: ['0,0'] }] };
  scope.setRuleVariantScope([]);
  check('火焰关闭：火区不提供光照', vision.getLightTierAt(fireBg, '1,0').tier === 'darkness', vision.getLightTierAt(fireBg, '1,0'));
  scope.setRuleVariantScope(['homebrew-fire-lighting']);
  check('火焰开启：4 格内明亮', vision.getLightTierAt(fireBg, '1,0').tier === 'bright', vision.getLightTierAt(fireBg, '1,0'));
  check('火焰开启：5 格微光', vision.getLightTierAt(fireBg, '5,0').tier === 'dim', vision.getLightTierAt(fireBg, '5,0'));
  scope.setRuleVariantScope(null);
  check('回落默认：火焰照明开启', vision.getLightTierAt(fireBg, '1,0').tier === 'bright', vision.getLightTierAt(fireBg, '1,0'));

  // ---- 4) 按来源分组 ----
  const groups = catalog.listRuleVariantsBySource();
  check('按来源分组：塔莎组含剑歌', (groups.get('塔莎的万事坩埚') || []).some((r) => r.id === 'tce-bladesong'), [...groups.keys()]);
  check('按来源分组：城主指南组非空', (groups.get('城主指南 2014') || []).length > 0, [...groups.keys()]);
  check('按来源分组：自创组含火焰照明', (groups.get('自创（社区经验）') || []).some((r) => r.id === 'homebrew-fire-lighting'), [...groups.keys()]);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log('FAILURES: ' + failures.join(' | ')); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
