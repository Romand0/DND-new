// 探针：手动记录豁免判定（manualSave 纯函数：总值≥DC、成功减半/免伤、失败全额、优劣势取高取低）
// 运行：QUIET=1 node scripts/probes/probe-manual-save.cjs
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
  const { resolveManualSave } = await jiti.import('@/data/manualSave');

  const S = (o) => resolveManualSave(o);

  // ---- 单骰：失败全额 ----
  const failRoll = S({ d20: [8], saveBonus: 3, dc: 15, mode: 'none', rawDamage: 10, halfOnSave: true });
  check('失败：8+3=11 < 15，全额 10', failRoll.success === false && failRoll.total === 11 && failRoll.damage === 10, failRoll);

  // ---- 单骰：成功减半 ----
  const okHalf = S({ d20: [14], saveBonus: 3, dc: 15, mode: 'none', rawDamage: 10, halfOnSave: true });
  check('成功减半：14+3=17 ≥ 15，floor(10/2)=5', okHalf.success === true && okHalf.total === 17 && okHalf.damage === 5, okHalf);

  // ---- 成功减半：奇数向下取整 ----
  const odd = S({ d20: [12], saveBonus: 5, dc: 15, mode: 'none', rawDamage: 7, halfOnSave: true });
  check('成功减半奇数：floor(7/2)=3', odd.success === true && odd.damage === 3, odd);

  // ---- 成功免伤（halfOnSave=false） ----
  const okNone = S({ d20: [15], saveBonus: 5, dc: 15, mode: 'none', rawDamage: 12, halfOnSave: false });
  check('成功免伤：15+5=20 ≥ 15，伤害 0', okNone.success === true && okNone.damage === 0, okNone);

  // ---- 边界：总值恰等于 DC 视为成功 ----
  const edge = S({ d20: [12], saveBonus: 3, dc: 15, mode: 'none', rawDamage: 8, halfOnSave: true });
  check('边界：12+3=15 = DC → 成功', edge.success === true && edge.damage === 4, edge);

  // ---- 优势取高 ----
  const adv = S({ d20: [5, 18], saveBonus: 0, dc: 15, mode: 'advantage', rawDamage: 10, halfOnSave: true });
  check('优势取高：18 ≥ 15 → 成功', adv.d20 === 18 && adv.success === true && adv.damage === 5, adv);

  // ---- 劣势取低 ----
  const dis = S({ d20: [16, 5], saveBonus: 0, dc: 15, mode: 'disadvantage', rawDamage: 10, halfOnSave: true });
  check('劣势取低：5 < 15 → 失败全额', dis.d20 === 5 && dis.success === false && dis.damage === 10, dis);

  // ---- 负加值 ----
  const neg = S({ d20: [12], saveBonus: -4, dc: 15, mode: 'none', rawDamage: 6, halfOnSave: true });
  check('负加值：12-4=8 < 15 → 失败', neg.total === 8 && neg.success === false && neg.damage === 6, neg);

  // ---- 非法骰值降级 ----
  const bad = S({ d20: [NaN, 10], saveBonus: 0, dc: 15, mode: 'none', rawDamage: 10, halfOnSave: true });
  check('非法骰值过滤：取有效 10 → 失败', bad.d20 === 10 && bad.success === false, bad);

  console.log(`=== 手动豁免判定探针: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) { console.log('FAILED: ' + failures.join(' | ')); process.exit(1); }
}

main().catch(err => { console.error(err); process.exit(1); });
