#!/usr/bin/env node
// 数据级探针：制品同步（列表 diff 不依赖对象引用 + 拉取对账补传本地存量）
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
  entryPoints: [path.join(root, 'src/data/artifactSync.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  write: false,
  alias: { '@': path.join(root, 'src') },
});

const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};
globalThis.window = {
  setTimeout: () => 0,
  clearTimeout: () => {},
  addEventListener: () => {},
};

const calls = [];
const cloud = {};
function okResponse(body) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
    clone() { return this; },
  };
}
globalThis.fetch = async (url, opts = {}) => {
  const method = opts.method || 'GET';
  const m = String(url).match(/\/api\/artifacts\/([^/?]+)(?:\/([^/?]+))?/);
  const kind = m ? m[1] : '';
  const id = m && m[2] ? decodeURIComponent(m[2]) : undefined;
  const bodyText = opts.body ? String(opts.body) : '';
  const body = bodyText ? JSON.parse(bodyText) : null;
  calls.push({ method, kind, id, body });
  if (method === 'GET') return okResponse(cloud[kind] ?? []);
  if (method === 'PUT') {
    cloud[kind] = (cloud[kind] ?? []).filter((x) => x.id !== body.id);
    cloud[kind].push(body);
    return okResponse(body);
  }
  if (method === 'DELETE') {
    cloud[kind] = (cloud[kind] ?? []).filter((x) => x.id !== id);
    return okResponse({});
  }
  return okResponse({});
};

localStorage.setItem('auth_token', 'probe-token');

const moduleRef = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(moduleRef, moduleRef.exports, require);
const { syncListDiff, flush, reconcileArtifactList, pullArtifactsOnce } = moduleRef.exports;

const ops = (kind, method) => calls.filter((c) => c.kind === kind && c.method === method);

(async () => {
  // 1. 首次写入发出 PUT
  const k1 = 'combat-probe';
  const list = [{ id: 'r1', title: 'v1', updatedAt: 1 }];
  syncListDiff(k1, list, list, (x) => x.id);
  await flush();
  check('1 首次写入发出 PUT', ops(k1, 'PUT').length === 1 && ops(k1, 'PUT')[0].body.title === 'v1', ops(k1, 'PUT'));

  // 2. 原地修改同一数组/对象（store 写法）后仍能识别为变更并再次 PUT
  list[0].title = 'v2';
  list[0].updatedAt = 2;
  syncListDiff(k1, list, list, (x) => x.id);
  await flush();
  check('2 原地修改条目再次 PUT', ops(k1, 'PUT').length === 2 && ops(k1, 'PUT')[1].body.title === 'v2', ops(k1, 'PUT'));

  // 3. 内容未变不重复上传
  syncListDiff(k1, list, list, (x) => x.id);
  await flush();
  check('3 未变更条目不重复 PUT', ops(k1, 'PUT').length === 2, ops(k1, 'PUT'));

  // 4. 原地 push 新条目可被识别
  list.push({ id: 'r2', title: '新增', updatedAt: 3 });
  syncListDiff(k1, list, list, (x) => x.id);
  await flush();
  const puts4 = ops(k1, 'PUT');
  check('4 原地新增条目 PUT', puts4.length === 3 && puts4[2].id === 'r2', puts4);

  // 5. 删除走新数组：按 oldList/基线识别 DELETE，且不重复 PUT 剩余条目
  const oldList = list;
  const removed = list.filter((x) => x.id !== 'r1');
  syncListDiff(k1, oldList, removed, (x) => x.id);
  await flush();
  check('5 删除条目发 DELETE', ops(k1, 'DELETE').some((c) => c.id === 'r1'), calls.filter((c) => c.kind === k1));
  check('6 删除时不重复 PUT 剩余条目', ops(k1, 'PUT').length === 3, ops(k1, 'PUT'));

  // 7. 从空基线删除（刷新后场景）：oldList 仍含被删条目也可发 DELETE
  const k2 = 'treasure-probe-delete-fresh';
  const prevList = [{ id: 't1', updatedAt: 1 }, { id: 't2', updatedAt: 1 }];
  const nextList = [prevList[0]];
  syncListDiff(k2, prevList, nextList, (x) => x.id);
  await flush();
  check('7 空基线首写删除条目仍发 DELETE', ops(k2, 'DELETE').some((c) => c.id === 't2'), calls.filter((c) => c.kind === k2));

  // 8. 拉取对账：云端空 → 本地存量补 PUT 且合并结果保留本地
  const k3 = 'treasure-probe-backfill';
  const localLegacy = [{ id: 'legacy-1', title: '存量', updatedAt: 10 }];
  const merged3 = reconcileArtifactList(k3, localLegacy, [], (x) => x.id, (x) => x.updatedAt);
  await flush();
  check('8 本地存量补传 PUT', ops(k3, 'PUT').some((c) => c.id === 'legacy-1'), ops(k3, 'PUT'));
  check('9 拉取合并保留本地存量', merged3.length === 1 && merged3[0].title === '存量', merged3);

  // 10. 拉取对账：云端更新（updatedAt 较新）→ 云端胜，不重复 PUT
  const k4 = 'combat-probe-cloud-newer';
  const merged4 = reconcileArtifactList(
    k4,
    [{ id: 'c1', title: '旧', updatedAt: 100 }],
    [{ id: 'c1', title: '新', updatedAt: 200 }],
    (x) => x.id,
    (x) => x.updatedAt,
  );
  await flush();
  check('10 云端较新时云端胜', merged4[0]?.title === '新', merged4);
  check('11 云端较新时不重复 PUT', ops(k4, 'PUT').length === 0, ops(k4, 'PUT'));

  // 12. 拉取对账：本地更新（updatedAt 较新）→ 本地胜并补 PUT
  const k5 = 'combat-probe-local-newer';
  const merged5 = reconcileArtifactList(
    k5,
    [{ id: 'l1', title: '本地新', updatedAt: 300 }],
    [{ id: 'l1', title: '云端旧', updatedAt: 100 }],
    (x) => x.id,
    (x) => x.updatedAt,
  );
  await flush();
  check('12 本地较新时本地胜', merged5[0]?.title === '本地新', merged5);
  check('13 本地较新时补 PUT', ops(k5, 'PUT').some((c) => c.id === 'l1'), ops(k5, 'PUT'));

  // 14. 云端空列表也触发回调（供 store 触发存量补传）
  const k6 = 'combat-probe-pull-empty';
  let callbackList = null;
  const pulled = await pullArtifactsOnce(k6, (arr) => { callbackList = arr; });
  check('14 云端空列表触发拉取回调', Array.isArray(callbackList) && callbackList.length === 0, { callbackList, pulled });

  // 15. 对账写入基线后，同会话 save 未变更不再重复 PUT
  reconcileArtifactList(k3, merged3, [{ id: 'legacy-1', title: '存量', updatedAt: 10 }], (x) => x.id, (x) => x.updatedAt);
  await flush();
  check('15 对账后未变更不重复 PUT', ops(k3, 'PUT').length === 1, ops(k3, 'PUT'));

  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILED'} — pass=${pass} fail=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
})();
