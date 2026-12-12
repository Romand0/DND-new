// 探针：手动操作记忆库（manualMemoryStore）存取语义
// 运行：QUIET=1 node scripts/probes/probe-manual-memory.cjs
// 覆盖点：
//   1) 首次声明写入一条记忆，按团组作用域键落库
//   2) 同技能同模板再次声明覆盖为一条（去重），保留 createdAt 与调用次数
//   3) 同技能不同模板各自成条
//   4) findByFeature 大小写不敏感匹配、最近更新优先
//   5) touch 累加调用次数、rename 改展示名、remove/clear 生效
const path = require('path');
const { createJiti } = require('jiti');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

const mem = new Map();
global.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  clear: () => mem.clear(),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });

function baseFields(overrides) {
  return {
    attackMethod: '火球术',
    damage: '8d6',
    isKill: false,
    attackBonus: '0',
    actionCost: 'action',
    attackCount: '1',
    damageType: 'fire',
    attackSource: 'spell',
    weaponTraits: { magical: null, silvered: null, adamantine: null },
    healMethod: '',
    healAmount: '',
    saveAbility: 'dexterity',
    saveDc: '15',
    saveBonusOverride: '',
    halfOnSave: true,
    zoneShape: 'sphere',
    zoneSizeFt: '20',
    zoneDirection: 'E',
    zoneType: 'custom',
    zoneDurationRounds: '0',
    zoneMovable: false,
    zoneMagical: true,
    statusMode: 'apply',
    statusKey: '',
    statusDurationRounds: '0',
    gateEnabled: false,
    ...overrides,
  };
}

async function main() {
  const store = (await jiti.import('@/data/manualMemoryStore')).default;
  const scope = await jiti.import('@/data/campaignScope');

  // 1) 首次声明写入
  const a = store.upsert({ featureKey: '火球术', label: '火球术', templateType: 'damage', fields: baseFields() });
  check('首次声明写入一条', store.getAll().length === 1, store.getAll());
  const scopedRaw = mem.get(scope.scopedKey('dnd-manual-memories'));
  check('按团组作用域键落库', typeof scopedRaw === 'string' && JSON.parse(scopedRaw).length === 1, scopedRaw);

  // 2) 同技能同模板覆盖（去重），保留 createdAt
  const created0 = a.createdAt;
  const b = store.upsert({ featureKey: '火球术', label: '火球术', templateType: 'damage', fields: baseFields({ damage: '10d6' }) });
  check('同技能同模板不新增', store.getAll().length === 1, store.getAll());
  check('覆盖后保留首次创建时间', b.createdAt === created0, { created0, created: b.createdAt });
  check('覆盖后字段更新', store.get(b.id).fields.damage === '10d6', store.get(b.id).fields);

  // 3) 同技能不同模板各自成条
  store.upsert({ featureKey: '火球术', label: '火球术', templateType: 'save', fields: baseFields({ statusKey: '' }) });
  check('同技能不同模板各自成条', store.getAll().length === 2, store.getAll());
  check('findByFeature 命中两条', store.findByFeature('火球术').length === 2, store.findByFeature('火球术'));

  // 4) 大小写不敏感 + 最近更新优先
  check('findByFeature 大小写不敏感', store.findByFeature('  火球术 ').length === 2);
  const firstHit = store.findByFeature('火球术')[0];
  check('findByFeature 最近更新优先(save 后写)', firstHit.templateType === 'save', firstHit.templateType);

  // 5) touch / rename / remove / clear
  store.touch(b.id);
  check('touch 累加调用次数', store.get(b.id).useCount === 1, store.get(b.id).useCount);
  store.rename(b.id, '火球术（改）');
  check('rename 改展示名', store.get(b.id).label === '火球术（改）', store.get(b.id).label);
  store.remove(b.id);
  check('remove 生效', store.get(b.id) === null && store.getAll().length === 1, store.getAll());
  store.clear();
  check('clear 清空', store.getAll().length === 0, store.getAll());

  console.log(`\n${fail === 0 ? 'OK' : 'FAIL'} ${pass} pass / ${fail} fail`);
  if (fail > 0) { console.log('failed:', failures.join(', ')); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
