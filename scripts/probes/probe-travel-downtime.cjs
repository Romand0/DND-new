// 探针：旅行/休整日预算引擎 + 角色隔离态自动采集（休息/小时级施法）+ 投送幂等纯逻辑
// 运行：QUIET=1 node scripts/probes/probe-travel-downtime.cjs
const path = require('path');
const { createJiti } = require('jiti');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}
if (typeof globalThis.window === 'undefined') {
  globalThis.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });

async function main() {
  const budget = await jiti.import('@/data/downtimeBudget');
  const isolation = await jiti.import('@/data/downtimeIsolation');
  const storyStore = (await jiti.import('@/data/storyStore')).default;
  const storyNowStore = (await jiti.import('@/data/storyNowStore')).default;
  const storyModel = await jiti.import('@/lib/storyModel');
  const restService = await jiti.import('@/data/restService');
  const dispatchMod = await jiti.import('@/lib/storyDispatch');
  const { setCurrentCampaignId } = await jiti.import('@/data/campaignScope');

  setCurrentCampaignId('probe-downtime-camp');
  localStorage.clear();

  // ---------- 1. 日预算引擎 ----------
  const entries1 = [
    { id: 'a', downtimeDay: 1, minutes: 960, source: 'rest_long' },
    { id: 'b', downtimeDay: 2, minutes: 961, source: 'spell_hourly' },
  ];
  const day1 = budget.evaluateDayBudget(entries1, 1);
  const day2 = budget.evaluateDayBudget(entries1, 2);
  check('daybudget 960min credits 1', day1.creditedWorkdays === 1 && !day1.overBudget, day1);
  check('daybudget 961min credits 0', day2.creditedWorkdays === 0 && day2.overBudget, day2);
  // day1 记 1、day2 记 0；无条目天默认整天休整也记 1
  check('daybudget total derived', budget.totalCreditedWorkdays(entries1, 2) === 1, budget.totalCreditedWorkdays(entries1, 2));
  check('daybudget empty day credits 1', budget.evaluateDayBudget([], 3).creditedWorkdays === 1, budget.evaluateDayBudget([], 3));

  // ---------- 2. recordTimeEntry / advanceTimer / 隔离状态 ----------
  const st0 = budget.createDowntimeState('c1', true);
  const st1 = budget.recordTimeEntry(st0, 'rest_long', 480, '长休');
  check('recordTimeEntry appends day1', st1.entries.length === 1 && st1.entries[0].downtimeDay === 1 && st1.entries[0].minutes === 480, st1.entries);
  const st2 = budget.advanceTimer(st1, 2);
  const st3 = budget.recordTimeEntry(st2, 'dm_manual', 30, '骑马');
  check('recordTimeEntry uses timer day', st3.entries[1].downtimeDay === 2, st3.entries);
  const st4 = budget.recordTimeEntry(st3, 'dm_manual', 0);
  check('recordTimeEntry ignores <=0', st4.entries.length === 2 && st4 === st3 || st4.entries.length === 2, st4.entries.length);
  check('setIsolated toggles copy', budget.setIsolated(st4, false).isolated === false && st4.isolated === true, null);

  // ---------- 3. parseCastingTimeMinutes ----------
  check('casting 1h', budget.parseCastingTimeMinutes('1 小时') === 60, budget.parseCastingTimeMinutes('1 小时'));
  check('casting 10min', budget.parseCastingTimeMinutes('10 分钟') === 10, budget.parseCastingTimeMinutes('10 分钟'));
  check('casting action = 0', budget.parseCastingTimeMinutes('1 动作') === 0, budget.parseCastingTimeMinutes('1 动作'));
  check('casting bonus = 0', budget.parseCastingTimeMinutes('1 附赠动作') === 0, budget.parseCastingTimeMinutes('1 附赠动作'));
  check('casting unknown = 0', budget.parseCastingTimeMinutes('未知') === 0, budget.parseCastingTimeMinutes('未知'));

  // ---------- 4. 隔离态自动采集：休整场景 + 隔离角色 ----------
  const { characterStore } = await jiti.import('@/data/characterStore');
  const isoChar = characterStore.add({ name: '隔离者', level: 5, maxHp: 20, currentHp: 10 });
  let arc = storyModel.createStoryArc('probe-downtime-camp', 'dm', '探针剧情线');
  const ch = storyModel.createStoryChapter(1);
  arc = storyModel.addChapter(arc, ch);
  const dtScene = { ...storyModel.createStoryScene(ch.id, 1), title: '冬歇村', sceneType: 'downtime' };
  const iso0 = budget.createDowntimeState(isoChar.id, true);
  iso0.timerDays = 2;
  dtScene.downtimeInfo = { days: 10, activities: [], isolations: { [isoChar.id]: iso0, 'char-free': budget.createDowntimeState('char-free', false) } };
  const stdScene = storyModel.createStoryScene(ch.id, 2);
  arc = storyModel.addScene(arc, ch.id, dtScene);
  arc = storyModel.addScene(arc, ch.id, stdScene);
  await storyStore.saveArc(arc);
  storyNowStore.update({ sceneId: dtScene.id });

  const wrote1 = isolation.recordIsolatedTimeEntry(isoChar.id, 'rest_long', 480, '长休');
  const arcLocal = storyStore.getAll().find(a => a.id === arc.id);
  const isoAfter = arcLocal?.chapters[0].scenes[0].downtimeInfo?.isolations?.[isoChar.id];
  check('isolated rest entry written', wrote1 === true && isoAfter?.entries?.length === 1
    && isoAfter.entries[0].source === 'rest_long' && isoAfter.entries[0].downtimeDay === 2, isoAfter?.entries);

  isolation.recordIsolatedTimeEntry(isoChar.id, 'spell_hourly', 60, '施法：异次元传送');
  const arcLocal2 = storyStore.getAll().find(a => a.id === arc.id);
  const isoAfter2 = arcLocal2?.chapters[0].scenes[0].downtimeInfo?.isolations?.[isoChar.id];
  check('isolated spell entry written', isoAfter2?.entries?.length === 2 && isoAfter2.entries[1].source === 'spell_hourly', isoAfter2?.entries);

  const wroteFree = isolation.recordIsolatedTimeEntry('char-free', 'rest_long', 480, '长休');
  check('non-isolated not written', wroteFree === false, wroteFree);
  const wroteUnknown = isolation.recordIsolatedTimeEntry('char-ghost', 'dm_manual', 30);
  check('unknown character not written', wroteUnknown === false, wroteUnknown);

  // 非休整场景不写
  storyNowStore.update({ sceneId: stdScene.id });
  const wroteStd = isolation.recordIsolatedTimeEntry(isoChar.id, 'dm_manual', 30);
  check('non-downtime scene not written', wroteStd === false, wroteStd);
  storyNowStore.update({ sceneId: dtScene.id });

  // ---------- 5. restService：显式指定隔离角色休息 → 自动入 entries；advanceTime:false 不入 ----------
  const before = storyStore.getAll().find(a => a.id === arc.id).chapters[0].scenes[0].downtimeInfo.isolations[isoChar.id].entries.length;
  restService.performRest('long', { characterIds: [isoChar.id] });
  const afterRest = storyStore.getAll().find(a => a.id === arc.id).chapters[0].scenes[0].downtimeInfo.isolations[isoChar.id];
  check('performRest writes rest_long entry', afterRest.entries.length === before + 1
    && afterRest.entries[afterRest.entries.length - 1].source === 'rest_long'
    && afterRest.entries[afterRest.entries.length - 1].minutes === 480, afterRest.entries);

  const before2 = afterRest.entries.length;
  restService.performRest('short', { characterIds: [isoChar.id], advanceTime: false });
  const afterRest2 = storyStore.getAll().find(a => a.id === arc.id).chapters[0].scenes[0].downtimeInfo.isolations[isoChar.id];
  check('performRest advanceTime:false skips entry', afterRest2.entries.length === before2, afterRest2.entries.length);

  // ---------- 6. 投送幂等（纯逻辑：skipped 分支不触网） ----------
  const activity = { id: 'act1', label: '抄写卷轴', assigneeCharacterIds: [isoChar.id], costDays: 2, taskMessageIds: ['m1', 'm2'] };
  const skippedRes = await dispatchMod.dispatchDowntimeActivity(
    storyStore.getAll().find(a => a.id === arc.id).chapters[0].scenes[0],
    activity,
  );
  check('dispatch idempotent skip', skippedRes.skipped === true && skippedRes.dispatched.length === 0, skippedRes);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) {
    console.log('FAILURES: ' + failures.join(' | '));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('PROBE ERROR', e);
  process.exit(1);
});
