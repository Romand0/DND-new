// 探针：特殊规则管理界面的分区/状态纯函数——5E 基础清单 + 分区归类 + 整本接入 id 集合
// 运行：QUIET=1 node scripts/probes/probe-rule-sections.cjs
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
  const base = await jiti.import('@/data/baseRules');
  const sections = await jiti.import('@/data/ruleVariantSections');
  const catalog = await jiti.import('@/data/ruleVariants');

  // ---- 1) 5E 基础规则清单 ----
  const rules = base.BASE_RULES;
  check('基础规则非空', Array.isArray(rules) && rules.length > 0, rules.length);
  const missing = rules.filter((r) => ['id', 'name', 'nameEn', 'summary', 'source'].some((k) => !r[k]));
  check('基础规则字段齐全', missing.length === 0, missing.map((r) => r.id));
  const ids = rules.map((r) => r.id);
  check('基础规则 id 唯一', new Set(ids).size === ids.length, ids);
  check('含死亡豁免/力竭/休息/专注', ['base-death-save', 'base-exhaustion', 'base-rest', 'base-concentration'].every((i) => ids.includes(i)), ids);

  // ---- 2) 分区归类 ----
  const exp = new Set(['塔莎的万事坩埚']);
  check('城主指南 2014 归三宝书补丁', sections.classifyRuleSource('城主指南 2014', exp) === 'core');
  check('玩家手册 2024 归三宝书补丁', sections.classifyRuleSource('玩家手册 2024', exp) === 'core');
  check('塔莎归拓展', sections.classifyRuleSource('塔莎的万事坩埚', exp) === 'expansion');
  check('剑湾归其他出版物', sections.classifyRuleSource('剑湾冒险者指南', exp) === 'other');
  check('自创归其他出版物', sections.classifyRuleSource('自创（社区经验）', exp) === 'other');

  // ---- 3) 状态判定 ----
  const find = (id) => catalog.resolveRuleVariant(id);
  check('火焰照明=可挂载', sections.ruleMountStatus(find('homebrew-fire-lighting')) === 'mountable');
  check('剑歌=可挂载（可选拓展规则）', sections.ruleMountStatus(find('tce-bladesong')) === 'mountable');
  check('夹击=待接入', sections.ruleMountStatus(find('dmg-flanking')) === 'planned');

  // ---- 4) buildRuleSections 分区 + 整本 id ----
  const built = sections.buildRuleSections(catalog.RULE_VARIANTS, exp);
  check('分区顺序 core→expansion→other', built.map((s) => s.key).join(',') === 'core,expansion,other', built.map((s) => s.key));
  check('无空分区', built.every((s) => s.groups.length > 0), built.map((s) => [s.key, s.groups.length]));

  const core = built.find((s) => s.key === 'core');
  const dmgGroup = core.groups.find((g) => g.source === '城主指南 2014');
  check('城主指南组含夹击', dmgGroup && dmgGroup.rules.some((r) => r.id === 'dmg-flanking'), dmgGroup && dmgGroup.rules.map((r) => r.id));
  check('城主指南组无可挂载（全部未接入）', dmgGroup && dmgGroup.mountableIds.length === 0, dmgGroup && dmgGroup.mountableIds);

  const other = built.find((s) => s.key === 'other');
  const homeGroup = other.groups.find((g) => g.source === '自创（社区经验）');
  check('自创组整本 id 含火焰照明', homeGroup && homeGroup.mountableIds.includes('homebrew-fire-lighting'), homeGroup && homeGroup.mountableIds);

  const expSection = built.find((s) => s.key === 'expansion');
  const tceGroup = expSection.groups.find((g) => g.source === '塔莎的万事坩埚');
  check('塔莎组含剑歌', tceGroup && tceGroup.rules.some((r) => r.id === 'tce-bladesong'), tceGroup && tceGroup.rules.map((r) => r.id));
  check('塔莎组整本 id 含剑歌', tceGroup && tceGroup.mountableIds.includes('tce-bladesong'), tceGroup && tceGroup.mountableIds);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log('FAILURES: ' + failures.join(' | ')); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
