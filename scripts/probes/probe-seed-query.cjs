// 探针：种子查询层 + 校验门禁自检——纯引擎断言，无 UI
// 运行：QUIET=1 node scripts/probes/probe-seed-query.cjs
const path = require('path');
const { execFileSync } = require('child_process');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

const SEED_ROOT = path.resolve(__dirname, '..');
const seed = require(path.join(SEED_ROOT, 'lib/seedQuery.cjs'));

function runCli(...args) {
  return execFileSync('node', [path.join(SEED_ROOT, 'seed.cjs'), ...args], { encoding: 'utf8', cwd: SEED_ROOT });
}

async function main() {
  // ---- 库加载 ----
  const monsters = seed.loadMonsters();
  const options = seed.loadOptions();
  const spells = seed.loadSpells();
  check('怪物库 474 条（含模组书）', monsters.length === 474, monsters.length);
  check('选项库三分类', options.classes.length === 12 && options.races.length === 9 && options.backgrounds.length === 13, { c: options.classes.length, r: options.races.length, b: options.backgrounds.length });
  check('法术库 17 条', spells.length === 17, spells.length);

  // ---- 装备库（含模组书出版物） ----
  const equipments = seed.loadEquipments();
  check('装备库 454 条（含模组书）', equipments.length === 454, equipments.length);
  const saltItems = equipments.filter(e => e.source === '盐沼幽魂');
  const lmopItems = equipments.filter(e => e.source === '凡达林的失落矿坑');
  check('盐沼幽魂装备 6 条', saltItems.length === 6, saltItems.length);
  check('凡达林装备 13 条', lmopItems.length === 13, lmopItems.length);
  check('模组装备 id 均带书前缀（防跨书撞名）', [...saltItems, ...lmopItems].every(e => e.id.startsWith('saltmarsh-magic-') || e.id.startsWith('lmop-magic-')), [...saltItems, ...lmopItems].map(e => e.id));
  check('模组装备 id 全局唯一', new Set(equipments.map(e => e.id)).size === equipments.length, equipments.length);

  // ---- findMonster：ID / 中文名 / 未知 ----
  const byId = seed.findMonster('werewolf');
  check('按 templateId 精确查怪', byId && byId.name === '狼人', byId && byId.name);
  const byName = seed.findMonster('狼人');
  check('按中文名查怪', byName && byName.templateId === 'werewolf', byName && byName.templateId);
  check('未知 → null', seed.findMonster('不存在的东西') === null);

  // ---- searchMonsters：子串 / 组合筛选 / has / 投影 ----
  const goblins = seed.searchMonsters({ name: '地精' });
  check('名称子串 9 条（地精家族，含海地精）', goblins.length === 9, goblins.length);
  const lowCr = seed.searchMonsters({ cr: '1/2', size: '小型' });
  check('CR+体型组合筛选全命中', lowCr.length === 7 && lowCr.every(m => m.cr === '1/2' && m.size === '小型'), lowCr.length);
  const elements = seed.searchMonsters({ type: '元素生物' });
  check('类型筛选全命中', elements.length === 23 && elements.every(m => m.type === '元素生物'), elements.length);
  const multi = seed.searchMonsters({ has: 'multiattack' });
  check('has 过滤 = multiattack 非空', multi.length === 199 && multi.every(m => Array.isArray(m.multiattack) && m.multiattack.length > 0), multi.length);
  const proj = seed.searchMonsters({ name: '狼人', fields: ['name', 'size', 'cr'] });
  check('字段投影仅含指定键', proj.length === 1 && JSON.stringify(proj[0]) === JSON.stringify({ name: '狼人', size: '中型', cr: '3' }), proj[0]);
  const limited = seed.searchMonsters({ limit: 5 });
  check('limit 截断', limited.length === 5, limited.length);

  // ---- size 修复回归：中形 不复现 ----
  const badSizes = monsters.filter(m => !seed.SIZE_VALUES.includes(m.size));
  check('size 值域全部合法（中形 已修复）', badSizes.length === 0, badSizes.map(m => m.name + ':' + m.size));

  // ---- searchOptions / searchSpells ----
  const fighter = seed.searchOptions({ kind: 'class', name: '战士' });
  check('选项库：职业战士 1 条含 features 数组', fighter.length === 1 && Array.isArray(fighter[0].features) && fighter[0].features.length > 0, fighter.length);
  const elves = seed.searchOptions({ kind: 'race', name: '精灵' });
  check('选项库：种族精灵 2 条', elves.length === 2, elves.map(o => o.name));
  const allOptions = seed.searchOptions({});
  check('无 kind 时跨三库查询', allOptions.length === 34, allOptions.length);
  const fireball = seed.searchSpells({ name: '火球', fields: ['name', 'level'] });
  check('法术查询+投影', fireball.length === 1 && fireball[0].level === 3, fireball[0]);
  const wiz3 = seed.searchSpells({ level: 3, forClass: '法师' });
  check('环阶+职业适配筛选', wiz3.length > 0 && wiz3.every(s => s.level === 3 && s.classes.includes('法师')), wiz3.length);

  // ---- stats ----
  const stats = seed.seedStats();
  check('统计概览总数一致', stats.monsters.total === 474 && stats.monsters.withMultiattack === 199 && stats.options.classes === 12, stats.monsters);

  // ---- 多重攻击解析漏斗（特质 → 结构化回填）----
  const traitMA = monsters.filter(m => (m.traits || []).some(t => /^多重攻击/.test(t.name || '')));
  check('多重攻击特质 204 条', traitMA.length === 204, traitMA.length);
  check('结构化配方 199 条（剩 5 条非机械可译）', traitMA.filter(m => m.multiattack).length === 199,
    traitMA.filter(m => !m.multiattack).map(m => m.name));
  const maOf = (n) => monsters.find(m => m.name === n)?.multiattack;
  check('罪魔 3 击（泛化「三次攻击」）', JSON.stringify(maOf('罪魔')) === '[{"count":3,"name":"攻击"}]', maOf('罪魔'));
  check('蛛化卓尔 3 击', JSON.stringify(maOf('蛛化卓尔')) === '[{"count":3,"name":"攻击"}]', maOf('蛛化卓尔'));
  check('噬脑怪 1 击', JSON.stringify(maOf('噬脑怪')) === '[{"count":1,"name":"攻击"}]', maOf('噬脑怪'));
  check('野猪人 2 击', JSON.stringify(maOf('野猪人')) === '[{"count":2,"name":"攻击"}]', maOf('野猪人'));
  check('鼠人 2 击', JSON.stringify(maOf('鼠人')) === '[{"count":2,"name":"攻击"}]', maOf('鼠人'));
  check('狼人 2 击（多形态只取通用击数）', JSON.stringify(maOf('狼人')) === '[{"count":2,"name":"攻击"}]', maOf('狼人'));
  check('熊人多形态不同攻击 → 留 DM（不误译）', maOf('熊人') === undefined, maOf('熊人'));
  check('多头蛇动态头数 → 留 DM', maOf('多头蛇') === undefined, maOf('多头蛇'));

  // ---- CLI 冒烟（grep 约定退出码）----
  const cnt = runCli('monster', '--cr', '1/2', '--size', '小型', '--count').trim();
  check('CLI --count 输出数字', cnt === '7', cnt);
  let cliExit1 = false;
  try { runCli('monster', '-n', '绝不存在的怪', '--count'); } catch (e) { cliExit1 = e.status === 1; }
  check('CLI 无匹配退出码 1', cliExit1);
  const compactOut = runCli('monster', '-n', '狼人', '--fields', 'name,size', '--compact').trim().split('\n');
  check('CLI --compact 单行 JSON', compactOut.length === 1 && JSON.parse(compactOut[0]).size === '中型', compactOut[0]);

  // ---- 校验门禁冒烟 ----
  const validateOut = execFileSync('node', [path.join(SEED_ROOT, 'validate-seed.cjs')], { encoding: 'utf8', cwd: SEED_ROOT });
  check('校验器 0 错误通过', /错误 0/.test(validateOut), validateOut.split('\n')[0]);

  console.log(`\n=== 种子查询探针: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) { console.log('FAILED: ' + failures.join(', ')); process.exit(1); }
}

main().catch(e => { console.error(e); process.exit(1); });
