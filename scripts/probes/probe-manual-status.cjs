// 探针：手动状态/条件记录数据层（data/manualStatus）
// 覆盖 附加/解除、放映回合过期、模拟永续、力竭等级累积、来源 metadata、未知状态与空解除。
// 运行：QUIET=1 node scripts/probes/probe-manual-status.cjs
const path = require('path');
const { createJiti } = require('jiti');

// Node 环境最小 localStorage 垫片：避免 combatStore 加载日志噪音，且让 persist 走到空库早退
if (typeof global.localStorage === 'undefined') {
  const mem = new Map();
  global.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); },
    clear: () => mem.clear(),
    key: (i) => Array.from(mem.keys())[i] ?? null,
    get length() { return mem.size; },
  };
}

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });
const REC = 'probe-rec-manual-status';

async function main() {
  const { applyManualStatus, removeManualStatus } = await jiti.import('@/data/manualStatus');
  const { globalStatusManager } = await jiti.import('@/data/statusManager');
  const { default: statusLibrary } = await jiti.import('@/data/statusLibrary');

  const active = (targetId, key) =>
    globalStatusManager.getActiveStatuses(targetId, 'combat').filter(i => i.definitionId === key);

  // 1. 附加（模拟模式，永续）
  const t1 = 'probe-t1';
  const r1 = applyManualStatus('poisoned', 0, { recordId: REC, targetId: t1, sourceId: 'src', sourceName: 'DM', sourceLabel: '毒液', isPlayback: false, startRound: 0 });
  check('附加 poisoned 成功', r1.ok === true, r1);
  check('poisoned 实例存活', active(t1, 'poisoned').length === 1, active(t1, 'poisoned'));
  check('模拟模式非回合驱动（永续）', r1.instance?.expirePolicy !== 'rounds', r1.instance?.expirePolicy);
  check('来源 metadata 写入', r1.instance?.metadata?.sourceLabel === '毒液' && r1.instance?.metadata?.manual === true, r1.instance?.metadata);

  // 2. 放映模式按回合过期
  const t2 = 'probe-t2';
  const r2 = applyManualStatus('frightened', 2, { recordId: REC, targetId: t2, isPlayback: true, startRound: 3 });
  check('放映模式 expirePolicy=rounds', r2.instance?.expirePolicy === 'rounds', r2.instance?.expirePolicy);
  check('expiresAtRound = startRound + rounds', r2.instance?.expiresAtRound === 5, r2.instance?.expiresAtRound);
  check('frightened 实例存活', active(t2, 'frightened').length === 1, active(t2, 'frightened'));

  // 3. 解除
  const r3 = removeManualStatus('poisoned', { recordId: REC, targetId: t1 });
  check('解除 poisoned 成功且移除 1 个', r3.ok === true && r3.removed === 1, r3);
  check('poisoned 已无活跃实例', active(t1, 'poisoned').length === 0, active(t1, 'poisoned'));

  // 4. 空解除报错
  const r4 = removeManualStatus('poisoned', { recordId: REC, targetId: t1 });
  check('无状态时解除失败', r4.ok === false && typeof r4.error === 'string', r4);

  // 5. 力竭等级累积（重复施加提升 level，单实例）
  const t5 = 'probe-t5';
  const e1 = applyManualStatus('exhaustion', 0, { recordId: REC, targetId: t5, isPlayback: false, startRound: 0 });
  check('力竭首次 level=1', e1.instance?.metadata?.level === 1, e1.instance?.metadata?.level);
  const e2 = applyManualStatus('exhaustion', 0, { recordId: REC, targetId: t5, isPlayback: false, startRound: 0 });
  check('力竭再次施加 level=2', e2.instance?.metadata?.level === 2, e2.instance?.metadata?.level);
  check('力竭单实例累积', active(t5, 'exhaustion').length === 1, active(t5, 'exhaustion'));

  // 6. 未知状态
  const r6 = applyManualStatus('__unknown_status__', 0, { recordId: REC, targetId: t1, isPlayback: false, startRound: 0 });
  check('未知状态附加失败', r6.ok === false, r6);

  // 7. 状态库可枚举（条件/效果非空，供弹窗下拉）
  check('条件库非空', statusLibrary.listConditions().length >= 14, statusLibrary.listConditions().length);
  check('效果库非空', statusLibrary.listEffects().length > 0, statusLibrary.listEffects().length);

  console.log(`=== 手动状态记录探针: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) { console.log('FAILED: ' + failures.join(' | ')); process.exit(1); }
}

main().catch(err => { console.error(err); process.exit(1); });
