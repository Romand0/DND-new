// 探针：当前帷幕（「现在」= 场景游标）的旧数据迁移与派生视图
// 运行：QUIET=1 node scripts/probes/probe-story-now.cjs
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

const KEY = 'dnd-default:dnd-story-now';
const ARC = {
  id: 'arc-1', campaignId: 'default', title: '暗潮', summary: '',
  status: 'active', kind: 'main', createdBy: 'dm', createdAt: 1, updatedAt: 1,
  chapters: [{
    id: 'ch-1', title: '第一章', summary: '', order: 1, createdAt: 1, updatedAt: 1,
    scenes: [{
      id: 'sc-1', chapterId: 'ch-1', title: '港口', status: 'active',
      time: { order: 1, sessionNo: 3 },
      location: { name: '港口', region: '下城区' },
      roster: { characterIds: [], npcIds: [], absentCharacterIds: [] },
      snippets: [], plannedObjectives: [], plannedReward: {}, dependsOn: [],
      createdAt: 1, updatedAt: 1,
    }],
  }],
};

async function main() {
  const storyNowStore = (await jiti.import('@/data/storyNowStore')).default;
  const { resolveNow, findArcOfScene } = await jiti.import('@/lib/storyModel');

  // 1. 旧数据：sceneId + 冗余 track/label/location/sessionNo → 只保留指针
  localStorage.setItem(KEY, JSON.stringify({
    track: 'main', label: '旧标签', arcId: 'arc-1', sceneId: 'sc-1',
    location: { name: '旧地点' }, sessionNo: 9, updatedAt: 5,
  }));
  const migrated = storyNowStore.get();
  check('迁移保留 sceneId', migrated.sceneId === 'sc-1', migrated);
  check('迁移丢弃冗余 label', migrated.label === undefined, migrated);
  check('迁移丢弃冗余 location', migrated.location === undefined, migrated);
  check('迁移丢弃冗余 track/sessionNo', migrated.track === undefined && migrated.sessionNo === undefined, migrated);

  const resolved = resolveNow(migrated, [ARC]);
  check('派生轨道=主线', resolved.track === 'main', resolved.track);
  check('派生标题=场景', resolved.label === '港口' && resolved.scene?.id === 'sc-1', resolved.label);
  check('派生地点=场景', resolved.location.name === '港口' && resolved.location.region === '下城区', resolved.location);
  check('派生场次=场景', resolved.sessionNo === 3, resolved.sessionNo);
  check('派生进度 1/1', resolved.progress?.index === 1 && resolved.progress?.total === 1, resolved.progress);

  // 2. 旧自由推进：无 sceneId 有 label → freeLabel
  localStorage.setItem(KEY, JSON.stringify({ track: 'free', label: '夜探灰港', location: { name: '' }, sessionNo: 0, updatedAt: 6 }));
  const free = storyNowStore.get();
  check('自由推进迁移为 freeLabel', free.freeLabel === '夜探灰港' && free.sceneId === undefined, free);
  const freeResolved = resolveNow(free, [ARC]);
  check('自由推进轨道=free', freeResolved.track === 'free' && freeResolved.scene === null, freeResolved.track);

  // 3. 悬空 sceneId（场景/弧线被删）降级自由（指针无场景可派生，标签回退空 → 展示「自由推进」）
  localStorage.setItem(KEY, JSON.stringify({ sceneId: 'missing', freeLabel: '残留', updatedAt: 7 }));
  const dangling = storyNowStore.get();
  const danglingResolved = resolveNow(dangling, [ARC]);
  check('悬空 sceneId 降级自由', danglingResolved.track === 'free' && danglingResolved.scene === null, danglingResolved.track);
  check('悬空时标签回退为空', danglingResolved.label === '', danglingResolved.label);

  // 4. 按场景反查剧情线
  check('按场景反查剧情线', findArcOfScene([ARC], 'sc-1')?.id === 'arc-1', null);
  check('未知场景反查为空', findArcOfScene([ARC], 'nope') === null, null);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) console.log('FAILURES: ' + failures.join(', '));
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
