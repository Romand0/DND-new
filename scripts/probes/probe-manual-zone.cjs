// 探针：区域施法手动落地（manualZone.buildManualZone 纯函数）
// 运行：QUIET=1 node scripts/probes/probe-manual-zone.cjs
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

const BASE = {
  shape: 'sphere',
  sizeFt: 20,
  direction: 'E',
  origin: { col: 12, row: 18 },
  grid: 'medium',
  zoneType: 'custom',
  amount: 5,
  damageType: '火焰',
  magical: true,
  saveAbility: 'dexterity',
  saveDc: 0,
  halfOnSave: true,
  durationRounds: 0,
  movable: false,
  source: '测试',
  isPlayback: false,
  castRound: 0,
};

async function main() {
  const { buildManualZone } = await jiti.import('@/data/manualZone');
  const B = (over) => buildManualZone({ ...BASE, ...over });

  // ---- 球状：原点格包含 + 远处格不包含 ----
  const sphere = B({});
  check('球状 20尺：成功且覆盖格子', sphere.ok === true && sphere.cells.length > 0, sphere);
  if (sphere.ok) {
    check('球状：包含施法者原点格', sphere.cells.includes('12,18'), sphere.cells.slice(0, 8));
    check('球状：不含 12 行外远处格', !sphere.cells.includes('12,30'), null);
    check('球状：zone.type=自定义', sphere.zone.type === 'custom', sphere.zone.type);
    check('球状：cells 与 zone.cells 同源', sphere.zone.cells.length === sphere.cells.length, null);
  }

  // ---- 立方 / 线状 / 锥状：都能成形 ----
  const cube = B({ shape: 'cube', sizeFt: 20 });
  check('立方 20尺：覆盖格子', cube.ok === true && cube.cells.length > 0, cube.ok ? cube.cells.length : cube);
  const line = B({ shape: 'line', sizeFt: 30 });
  check('线状 30尺：覆盖格子', line.ok === true && line.cells.length > 0, line.ok ? line.cells.length : line);
  const cone = B({ shape: 'cone', sizeFt: 30 });
  check('锥状 30尺：覆盖格子', cone.ok === true && cone.cells.length > 0, cone.ok ? cone.cells.length : cone);

  // ---- 伤害与豁免 ----
  const noSave = B({ amount: 5, saveDc: 0 });
  check('伤害：amount=5 且无豁免', noSave.ok === true && noSave.zone.damage && noSave.zone.damage.amount === 5 && noSave.zone.damage.save === undefined, noSave.ok ? noSave.zone.damage : noSave);

  const withSaveHalf = B({ saveDc: 15, halfOnSave: true, saveAbility: 'constitution' });
  check(
    '豁免：DC15 体质 半伤',
    withSaveHalf.ok === true
      && withSaveHalf.zone.damage.save
      && withSaveHalf.zone.damage.save.dc === 15
      && withSaveHalf.zone.damage.save.ability === 'constitution'
      && withSaveHalf.zone.damage.save.onSuccess === 'half',
    withSaveHalf.ok ? withSaveHalf.zone.damage : withSaveHalf,
  );
  const withSaveNone = B({ saveDc: 15, halfOnSave: false });
  check('豁免：halfOnSave=false → onSuccess=none', withSaveNone.ok === true && withSaveNone.zone.damage.save.onSuccess === 'none', withSaveNone.ok ? withSaveNone.zone.damage : withSaveNone);

  const zeroDmg = B({ amount: 0 });
  check('amount=0 → 无 damage 字段', zeroDmg.ok === true && zeroDmg.zone.damage === undefined, zeroDmg.ok ? zeroDmg.zone.damage : zeroDmg);

  // ---- 伤害类型兜底：空文本按区域预设 ----
  const typeFallback = B({ zoneType: 'fire', damageType: '' });
  check('伤害类型兜底：fire 预设=火焰', typeFallback.ok === true && typeFallback.zone.damage.damageType === '火焰', typeFallback.ok ? typeFallback.zone.damage : typeFallback);

  // ---- 持续回合：放映模式换算 expireRound ----
  const playback = B({ isPlayback: true, castRound: 5, durationRounds: 3 });
  check(
    '放映：createdRound=5, 持续3轮 → expireRound=7',
    playback.ok === true && playback.zone.createdRound === 5 && playback.zone.durationRounds === 3 && playback.zone.expireRound === 7,
    playback.ok ? playback.zone : playback,
  );
  const simulate = B({ isPlayback: false, castRound: 5, durationRounds: 3 });
  check('模拟：createdRound=0 且无 expireRound', simulate.ok === true && simulate.zone.createdRound === 0 && simulate.zone.expireRound === undefined, simulate.ok ? simulate.zone : simulate);

  // ---- movable 透传 ----
  const movable = B({ movable: true });
  check('可移动区域透传 movable', movable.ok === true && movable.zone.movable === true, movable.ok ? movable.zone.movable : movable);

  // ---- 非法尺寸 / 越界 ----
  const badSize = B({ sizeFt: 0 });
  check('尺寸 0 → 报错', badSize.ok === false && !!badSize.error, badSize);
  const outOfBounds = B({ origin: { col: -50, row: -50 } });
  check('越界原点 → 覆盖 0 格报错', outOfBounds.ok === false && !!outOfBounds.error, outOfBounds);

  console.log(`=== 区域施法落地探针: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) { console.log('FAILED: ' + failures.join(' | ')); process.exit(1); }
}

main().catch(err => { console.error(err); process.exit(1); });
