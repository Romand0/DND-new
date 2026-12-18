// 探针：休整活动库（活动 CRUD / 投送记录 / 收回清除 / 运行态存读 / 旧场景迁移）
// 运行：QUIET=1 node scripts/probes/probe-downtime-library.cjs
const path = require('path');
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

async function main() {
  const { setCurrentCampaignId } = await jiti.import('@/data/campaignScope');
  const activityStore = (await jiti.import('@/data/downtimeActivityStore')).default;
  const runtimeStore = (await jiti.import('@/data/downtimeRuntimeStore')).default;
  const storyStore = (await jiti.import('@/data/storyStore')).default;
  const storyNowStore = (await jiti.import('@/data/storyNowStore')).default;
  const storyModel = await jiti.import('@/lib/storyModel');
  const budget = await jiti.import('@/data/downtimeBudget');

  setCurrentCampaignId('probe-library-camp');
  localStorage.clear();

  // ---------- 1. 活动库 CRUD ----------
  const a1 = activityStore.create({ label: '制银匕首', kind: 'crafting', costDays: 3, dailyCostGp: 2, assigneeCharacterIds: ['c1'] });
  check('create defaults', a1.id && a1.kind === 'crafting' && a1.costDays === 3 && a1.dailyCostGp === 2, a1);
  const a2 = activityStore.create({ label: '训练龙语', kind: 'training', costDays: 10 });
  check('create second', activityStore.getAll().length === 2, activityStore.getAll().length);

  activityStore.update(a1.id, { label: '制银匕首+1', dc: 15, checkKind: '巧手' });
  const updated = activityStore.get(a1.id);
  check('update persists fields', updated.label === '制银匕首+1' && updated.dc === 15 && updated.checkKind === '巧手', updated);

  activityStore.delete(a2.id);
  check('delete removes entry', activityStore.getAll().length === 1 && activityStore.get(a2.id) === null, activityStore.getAll());

  // 订阅通知
  let notified = 0;
  const unsub = activityStore.subscribe(() => notified++);
  activityStore.update(a1.id, { costDays: 4 });
  unsub();
  check('subscribe notified on save', notified >= 1, notified);

  // ---------- 2. 运行态存读与分项写入 ----------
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

  // ---------- 3. 投送记录写入/收回清除（通过 storyDispatch 的纯逻辑路径，不触网） ----------
  const dispatchMod = await jiti.import('@/lib/storyDispatch');
  const noAssignee = activityStore.create({ label: '无人活动', kind: 'profession', costDays: 1 });
  const dres = await dispatchMod.dispatchDowntimeActivity(noAssignee);
  check('dispatch with no assignee does not write record', dres.dispatched.length === 0 && !runtimeStore.get().dispatches[noAssignee.id], dres);

  // 模拟已投送记录 → 收回空列表（无网络调用）清除记录
  runtimeStore.setDispatch(noAssignee.id, { messageIds: [], dispatchedAt: 1 });
  const rres = await dispatchMod.recallDowntimeActivity(noAssignee.id, []);
  check('recall clears dispatch record when no messages', rres.cancelled.length === 0 && rres.failed.length === 0
    && !runtimeStore.get().dispatches[noAssignee.id], rres);
  // 收回后允许重新投送（不再有永久幂等锁）：投送返回结构无 skipped 字段
  check('dispatch result has no permanent skip flag', !('skipped' in dres), Object.keys(dres));

  // ---------- 4. 旧场景迁移（首次 get 扫描旧 downtimeInfo） ----------
  // 子进程隔离模块级 migratedChecked：独立进程首次加载运行态 store
  const { execFileSync } = require('child_process');
  const fs = require('fs');
  const os = require('os');
  const childScript = path.join(os.tmpdir(), 'probe-downtime-migration-' + Date.now() + '.cjs');
  const childSrc = [
    "const path = require('path');",
    "const { createJiti } = require(" + JSON.stringify(JITI_PATH) + ");",
    "const store = new Map();",
    "globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); }, clear: () => { store.clear(); } };",
    "globalThis.window = { setTimeout, clearTimeout, addEventListener: () => {}, removeEventListener: () => {} };",
    "globalThis.crypto = { randomUUID: () => 'uuid-' + Math.random().toString(36).slice(2) };",
    "const jiti = createJiti(" + JSON.stringify(childScript) + ", { alias: { '@': " + JSON.stringify(path.resolve(__dirname, '../../src')) + " } });",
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
    "  const legacyScene = { ...storyModel.createStoryScene(ch.id, 1), title: '旧休整场景', sceneType: 'downtime', downtimeInfo: { days: 8, portalOpen: true, activities: [ { id: 'legacy-act', label: '旧手作', kind: 'crafting', costDays: 2, assigneeCharacterIds: ['legacy-char'], taskMessageIds: ['old-m1'] }, { id: 'legacy-act-2', label: '旧休整', kind: 'recuperation', costDays: 3, assigneeCharacterIds: [] } ], isolations: { 'legacy-char': legacyState } } };",
    "  data = storyModel.addScene(data, ch.id, legacyScene);",
    "  localStorage.setItem(scopedKey('dnd-story'), JSON.stringify([data]));",
    "  const storyNowStore = (await jiti.import('@/data/storyNowStore')).default;",
    "  storyNowStore.update({ sceneId: legacyScene.id });",
    "  const runtimeStore = (await jiti.import('@/data/downtimeRuntimeStore')).default;",
    "  const activityStore = (await jiti.import('@/data/downtimeActivityStore')).default;",
    "  const rt = runtimeStore.get();",
    "  const acts = activityStore.getAll();",
    "  const out = { ok: rt.invitations['legacy-char']?.characterId === 'legacy-char' && rt.isolations['legacy-char']?.timerDays === 2 && rt.dispatches['legacy-act']?.messageIds?.[0] === 'old-m1' && acts.length === 2 && acts.some(a => a.id === 'legacy-act' && a.label === '旧手作'), rt, acts, migrated: localStorage.getItem(scopedKey('dnd-downtime-migrated')) };",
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
  check('legacy migration imports activities + runtime', childOk && parsed?.ok === true, { childOk, out: childOut.slice(0, 600) });
  check('legacy migration sets migrated flag', Boolean(parsed?.migrated), parsed?.migrated);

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
