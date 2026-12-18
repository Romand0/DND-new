// 探针：休整活动库停用（纠偏版回归）— 运行态存读、旧场景迁移不再导入活动库、
// 以及 UI/结算/后端不再依赖活动库与投送通道的源码级断言。
// 运行：QUIET=1 node scripts/probes/probe-downtime-library.cjs
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createJiti } = require('jiti');
const JITI_PATH = require.resolve('jiti');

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
if (typeof globalThis.crypto === 'undefined') {
  globalThis.crypto = { randomUUID: () => 'uuid-' + Math.random().toString(36).slice(2) };
}

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });
const SRC = path.resolve(__dirname, '../../src');
const ROOT = path.resolve(__dirname, '../..');

function readSrc(rel) {
  return fs.readFileSync(path.join(SRC, rel), 'utf8');
}

async function main() {
  const { setCurrentCampaignId } = await jiti.import('@/data/campaignScope');
  const runtimeStore = (await jiti.import('@/data/downtimeRuntimeStore')).default;
  const budget = await jiti.import('@/data/downtimeBudget');

  setCurrentCampaignId('probe-library-camp');
  localStorage.clear();

  // ---------- 1. 运行态存读与分项写入（活动库无关，纠偏后仍为核心通道） ----------
  runtimeStore.setInvitation('c1', { characterId: 'c1', dispatchedAt: 123 });
  check('runtime setInvitation', runtimeStore.get().invitations['c1']?.dispatchedAt === 123, runtimeStore.get().invitations);
  runtimeStore.setInvitation('c1', null);
  check('runtime clears invitation', !runtimeStore.get().invitations['c1'], runtimeStore.get().invitations);
  runtimeStore.setDispatch('act-x', { messageIds: ['m1', 'm2'], dispatchedAt: 123 });
  check('runtime setDispatch', runtimeStore.get().dispatches['act-x']?.messageIds.length === 2, runtimeStore.get().dispatches);
  runtimeStore.clearDispatch('act-x');
  check('runtime clearDispatch', !runtimeStore.get().dispatches['act-x'], runtimeStore.get().dispatches);

  const iso = budget.createDowntimeState('c1', true);
  runtimeStore.patchIsolations({ c1: iso });
  check('runtime patchIsolations', runtimeStore.get().isolations.c1?.isolated === true, runtimeStore.get().isolations);
  runtimeStore.patchIsolations({ c1: undefined });
  check('runtime patchIsolations delete', !runtimeStore.get().isolations.c1, runtimeStore.get().isolations);

  // ---------- 2. 旧场景迁移（首次 get 扫描旧 downtimeInfo）：只搬运行态，不导入活动库 ----------
  // 子进程隔离模块级 migratedChecked：独立进程首次加载运行态 store
  const { execFileSync } = require('child_process');
  const childScript = path.join(os.tmpdir(), 'probe-downtime-migration-' + Date.now() + '.cjs');
  const childSrc = [
    "const path = require('path');",
    "const { createJiti } = require(" + JSON.stringify(JITI_PATH) + ");",
    "const store = new Map();",
    "globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); }, clear: () => { store.clear(); } };",
    "globalThis.window = { setTimeout, clearTimeout, addEventListener: () => {}, removeEventListener: () => {} };",
    "globalThis.crypto = { randomUUID: () => 'uuid-' + Math.random().toString(36).slice(2) };",
    "const jiti = createJiti(" + JSON.stringify(childScript) + ", { alias: { '@': " + JSON.stringify(SRC) + " } });",
    "(async () => {",
    "  const { setCurrentCampaignId, scopedKey } = await jiti.import('@/data/campaignScope');",
    "  setCurrentCampaignId('migrate-camp');",
    "  const storyModel = await jiti.import('@/lib/storyModel');",
    "  const budget = await jiti.import('@/data/downtimeBudget');",
    "  const arc = storyModel.createStoryArc('migrate-camp', 'dm', '迁移测试');",
    "  const ch = storyModel.createStoryChapter(1);",
    "  let data = storyModel.addChapter(arc, ch);",
    "  const legacyState = budget.createDowntimeState('legacy-char', true);",
    "  legacyState.timerDays = 2;",
    "  const legacyScene = { ...storyModel.createStoryScene(ch.id, 1), title: '旧休整场景', sceneType: 'downtime', downtimeInfo: { days: 8, portalOpen: true, activities: [ { id: 'legacy-act', label: '旧手作', kind: 'crafting', costDays: 2, assigneeCharacterIds: ['legacy-char'], taskMessageIds: ['old-m1'] } ], isolations: { 'legacy-char': legacyState } } };",
    "  data = storyModel.addScene(data, ch.id, legacyScene);",
    "  localStorage.setItem(scopedKey('dnd-story'), JSON.stringify([data]));",
    "  const storyNowStore = (await jiti.import('@/data/storyNowStore')).default;",
    "  storyNowStore.update({ sceneId: legacyScene.id });",
    "  const runtimeStore = (await jiti.import('@/data/downtimeRuntimeStore')).default;",
    "  const rt = runtimeStore.get();",
    "  const out = { ok: rt.invitations['legacy-char']?.characterId === 'legacy-char' && rt.isolations['legacy-char']?.timerDays === 2 && rt.dispatches['legacy-act']?.messageIds?.[0] === 'old-m1', migrated: localStorage.getItem(scopedKey('dnd-downtime-migrated')) };",
    "  console.log(JSON.stringify(out));",
    "  process.exit(out.ok ? 0 : 1);",
    "})().catch(e => { console.error(e); process.exit(2); });",
  ].join('\n');
  fs.writeFileSync(childScript, childSrc);
  let childOut = '';
  let childOk = false;
  try {
    childOut = execFileSync(process.execPath, [childScript], { encoding: 'utf8', timeout: 30000 });
    childOk = true;
  } catch (e) {
    childOut = String(e.stdout || '') + String(e.stderr || '');
  }
  let parsed = null;
  try { parsed = JSON.parse(childOut.trim().split('\n').pop()); } catch { parsed = null; }
  check('legacy migration imports runtime only (no activities)', childOk && parsed?.ok === true, { childOk, out: childOut.slice(0, 600) });
  check('legacy migration sets migrated flag', Boolean(parsed?.migrated), parsed?.migrated);

  // ---------- 3. 源码级停用断言：活动库/投送通道/旧弹窗文件已删除，UI/结算/后端零残留 ----------
  const removedFiles = [
    'data/downtimeActivityStore.ts',
    'lib/storyDispatch.ts',
    'components/downtime/DeclareDialog.tsx',
    'components/downtime/DowntimeCloseDialog.tsx',
  ];
  for (const f of removedFiles) {
    check(`停用文件已删除 ${f}`, !fs.existsSync(path.join(SRC, f)), f);
  }
  const settlementApplySrc = readSrc('lib/downtimeSettlementApply.ts');
  check('结算编排不再依赖活动库', !settlementApplySrc.includes('downtimeActivityStore'), 'downtimeSettlementApply.ts');
  const panelSrc = readSrc('components/downtime/DowntimePanel.tsx');
  check('DM 面板不再依赖活动库/投送通道', !panelSrc.includes('downtimeActivityStore') && !panelSrc.includes('storyDispatch'), 'DowntimePanel.tsx');
  const runtimeStoreSrc = readSrc('data/downtimeRuntimeStore.ts');
  check('运行态迁移不再导入活动库', !runtimeStoreSrc.includes("from '@/data/downtimeActivityStore'"), 'downtimeRuntimeStore.ts');
  const playerDowntimeSrc = readSrc('pages/PlayerDowntime.tsx');
  check('玩家休整页不再消费 activities 投影', !playerDowntimeSrc.includes('data.activities'), 'PlayerDowntime.tsx');
  const planEndpointSrc = fs.readFileSync(path.join(ROOT, 'functions/api/story/downtime-plan.ts'), 'utf8');
  check('声明端点不再校验活动库', !planEndpointSrc.includes('snapshot.activities'), 'functions/api/story/downtime-plan.ts');
  const portalEndpointSrc = fs.readFileSync(path.join(ROOT, 'functions/api/story/downtime-portal.ts'), 'utf8');
  check('portal 投影不再读活动库', !portalEndpointSrc.includes('projectActivityForPortal') && portalEndpointSrc.includes('activities: []'), 'functions/api/story/downtime-portal.ts');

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
