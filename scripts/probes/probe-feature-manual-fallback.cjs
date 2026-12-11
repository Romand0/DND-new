// 探针：主动技能能力路由（featureCapabilities.resolveFeatureCapability）
// 关注「未接入专用引擎的主动技能」判定口径：未注册 → manual，供 DM 端自动跳转手动记录。
// 运行：QUIET=1 node scripts/probes/probe-feature-manual-fallback.cjs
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
  const { resolveFeatureCapability } = await jiti.import('@/data/featureCapabilities');

  // 未注册特性 → manual（DM 端据此自动跳转手动记录）
  const unknown = resolveFeatureCapability('未注册的测试特性XYZ');
  check('未注册特性 → manual', unknown.channel === 'manual', unknown.channel);
  check('未注册特性无 engineAvailable 标记（视为可用）', unknown.engineAvailable === undefined, unknown.engineAvailable);

  // 已接入引擎的特性仍走专用通道（回归：不能把已接入的误判为 manual）
  const breath = resolveFeatureCapability('吐息武器');
  check('吐息武器 → aoe_save', breath.channel === 'aoe_save', breath.channel);
  const rage = resolveFeatureCapability('狂暴');
  check('狂暴 → status', rage.channel === 'status', rage.channel);
  const reckless = resolveFeatureCapability('鲁莽攻击');
  check('鲁莽攻击 → advantage', reckless.channel === 'advantage', reckless.channel);

  console.log(`=== 主动技能手动兜底路由探针: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) { console.log('FAILED: ' + failures.join(' | ')); process.exit(1); }
}

main().catch(err => { console.error(err); process.exit(1); });
