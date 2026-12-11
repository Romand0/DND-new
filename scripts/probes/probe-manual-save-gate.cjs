// 探针：内联豁免门（伤害/状态模板先豁免再决定后果）
// 1) 模板默认值登记 gate 字段；2) resolveManualSave 正确给出成败与豁免后伤害；
// 3) 伤害门「成功减半/免伤、失败全额」、状态门「成功不附加、失败附加」语义一致。
// 运行：QUIET=1 node scripts/probes/probe-manual-save-gate.cjs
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
  const { manualRecordDefaults } = await jiti.import('@/components/combat/manualRecordTemplates');
  const { resolveManualSave } = await jiti.import('@/data/manualSave');

  // ---- 模板默认值：伤害/状态模板登记 gate 字段且默认关闭 ----
  for (const type of ['damage', 'status']) {
    const d = manualRecordDefaults(type);
    check(`${type} 默认 gate 关闭`, d.gateEnabled === false, d.gateEnabled);
    check(`${type} 默认 gateD20 空`, d.gateD20 === '', d.gateD20);
    check(`${type} 默认 gateD20Second 空`, d.gateD20Second === '', d.gateD20Second);
    check(`${type} 默认 gateRollMode=none`, d.gateRollMode === 'none', d.gateRollMode);
  }

  // ---- 其它模板（未启用 gate 区）也回落 BASE 默认，避免 undefined ----
  for (const type of ['attack', 'save', 'range', 'zone', 'recovery']) {
    const d = manualRecordDefaults(type);
    check(`${type} gate 字段回落 false/none`, d.gateEnabled === false && d.gateRollMode === 'none', { g: d.gateEnabled, m: d.gateRollMode });
  }

  // ---- 伤害门：成功减半 ----
  const dmgHalf = resolveManualSave({ d20: [14], saveBonus: 3, dc: 15, mode: 'none', rawDamage: 20, halfOnSave: true });
  check('伤害门 成功→减半(floor(20/2)=10)', dmgHalf.success === true && dmgHalf.damage === 10, dmgHalf);

  // ---- 伤害门：成功免伤 ----
  const dmgNone = resolveManualSave({ d20: [14], saveBonus: 3, dc: 15, mode: 'none', rawDamage: 20, halfOnSave: false });
  check('伤害门 成功且未选减半→免伤(0)', dmgNone.success === true && dmgNone.damage === 0, dmgNone);

  // ---- 伤害门：失败全额 ----
  const dmgFail = resolveManualSave({ d20: [6], saveBonus: 3, dc: 15, mode: 'none', rawDamage: 20, halfOnSave: true });
  check('伤害门 失败→全额(20)', dmgFail.success === false && dmgFail.damage === 20, dmgFail);

  // ---- 状态门：成功=不附加，失败=附加（hook 用 success 决定 skipApply） ----
  const stOk = resolveManualSave({ d20: [16], saveBonus: 0, dc: 15, mode: 'none', rawDamage: 0, halfOnSave: false });
  check('状态门 成功→skipApply=true', stOk.success === true, stOk);
  const stFail = resolveManualSave({ d20: [9], saveBonus: 0, dc: 15, mode: 'none', rawDamage: 0, halfOnSave: false });
  check('状态门 失败→skipApply=false(附加)', stFail.success === false, stFail);

  // ---- 状态门：优势取高 / 劣势取低 ----
  const stAdv = resolveManualSave({ d20: [4, 17], saveBonus: 0, dc: 15, mode: 'advantage', rawDamage: 0, halfOnSave: false });
  check('状态门 优势取高(17)→成功', stAdv.d20 === 17 && stAdv.success === true, stAdv);
  const stDis = resolveManualSave({ d20: [18, 4], saveBonus: 0, dc: 15, mode: 'disadvantage', rawDamage: 0, halfOnSave: false });
  check('状态门 劣势取低(4)→失败', stDis.d20 === 4 && stDis.success === false, stDis);

  console.log(`=== 内联豁免门探针: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) { console.log('FAILED: ' + failures.join(' | ')); process.exit(1); }
}

main().catch(err => { console.error(err); process.exit(1); });
