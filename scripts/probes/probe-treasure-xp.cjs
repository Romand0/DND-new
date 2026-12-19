#!/usr/bin/env node
const path = require('node:path');
const { buildSync } = require('esbuild');

const QUIET = process.env.QUIET === '1' || process.argv.includes('--quiet');
let pass = 0;
let fail = 0;

function check(name, cond, extra) {
  if (cond) {
    pass += 1;
    if (!QUIET) console.log(`PASS ${name}`);
  } else {
    fail += 1;
    console.log(`FAIL ${name}`);
    if (extra !== undefined) console.log('  ', extra);
  }
}

const root = path.resolve(__dirname, '../..');
const bundle = buildSync({
  entryPoints: [path.join(root, 'src/lib/treasureXp.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  write: false,
});
const moduleRef = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(moduleRef, moduleRef.exports, require);
const { getTreasureXpPlans, resolveTreasureXp, splitXpEvenly } = moduleRef.exports;

const base = {
  id: 't-1',
  title: '测试宝藏',
  currency: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 },
  items: [],
  experience: 150,
  createdAt: 1,
  updatedAt: 1,
};
const plan200 = { id: 'plan-200', name: '和平解决', experience: 200 };
const plan0 = { id: 'plan-0', name: '无经验', experience: 0 };
const withPlans = { ...base, experiencePlans: [plan200, plan0] };

const defaultOnly = resolveTreasureXp(withPlans, null);
const applied = resolveTreasureXp(withPlans, 'plan-200');
const appliedZero = resolveTreasureXp(withPlans, 'plan-0');
const missingPlan = resolveTreasureXp(withPlans, 'plan-missing');
const legacyPlans = getTreasureXpPlans(base);
const legacyResolve = resolveTreasureXp(base, null);
const fiveOf150 = splitXpEvenly(150, 5);
const fiveOf151 = splitXpEvenly(151, 5);
const threeOf100 = splitXpEvenly(100, 3);
const noParticipants = splitXpEvenly(150, 0);
const noXp = splitXpEvenly(0, 5);

check('1 未选方案时使用默认经验值', defaultOnly.total === 150 && defaultOnly.plan === null, defaultOnly);
check('2 应用可选方案时以方案经验值为准', applied.total === 200 && applied.plan?.name === '和平解决', applied);
check('3 方案经验为 0 时仍覆盖默认值', appliedZero.total === 0 && appliedZero.plan?.id === 'plan-0', appliedZero);
check('4 方案 id 不存在时回退默认经验值', missingPlan.total === 150 && missingPlan.plan === null, missingPlan);
check('5 旧宝藏缺 experiencePlans 字段时返回空数组且默认值可用', legacyPlans.length === 0 && legacyResolve.total === 150, { plans: legacyPlans, resolve: legacyResolve });
check('6 150 XP 平分给 5 人每人 30 无余数', fiveOf150.share === 30 && fiveOf150.remainder === 0, fiveOf150);
check('7 151 XP 平分给 5 人每人 30 余 1', fiveOf151.share === 30 && fiveOf151.remainder === 1, fiveOf151);
check('8 100 XP 平分给 3 人每人 33 余 1', threeOf100.share === 33 && threeOf100.remainder === 1, threeOf100);
check('9 无参与分配角色时平分结果为 0', noParticipants.share === 0 && noParticipants.remainder === 0, noParticipants);
check('10 总额为 0 时平分结果为 0', noXp.share === 0 && noXp.remainder === 0, noXp);

console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILED'} — pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);
