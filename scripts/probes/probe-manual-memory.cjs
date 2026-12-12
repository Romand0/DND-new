// 探针：手动操作记忆库（manualMemoryStore）存取语义（多步声明版）
// 运行：QUIET=1 node scripts/probes/probe-manual-memory.cjs
// 覆盖点：
//   1) 一次声明（含多步）整体写入一条记忆，按团组作用域键落库
//   2) 同技能再次声明覆盖为一条（去重），保留 createdAt 与调用次数，步骤整体替换
//   3) findByFeature 大小写不敏感、命中唯一
//   4) touch 累加调用次数、rename 改展示名、remove/clear 生效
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

  // 1) 一次多步声明整体写入
  const steps1 = [
    { templateType: 'save', fields: baseFields() },
    { templateType: 'damage', fields: baseFields({ damage: '8d6' }) },
  ];
  const a = store.upsert({ featureKey: '火球术', label: '火球术', steps: steps1 });
  check('多步声明写入一条记忆', store.getAll().length === 1, store.getAll());
  check('步骤数正确', store.get(a.id).steps.length === 2, store.get(a.id).steps);
  const scopedRaw = mem.get(scope.scopedKey('dnd-manual-memories'));
  check('按团组作用域键落库', typeof scopedRaw === 'string' && JSON.parse(scopedRaw).length === 1, scopedRaw);

  // 2) 同技能再次声明覆盖（去重），保留 createdAt，步骤整体替换
  const created0 = a.createdAt;
  const b = store.upsert({ featureKey: '火球术', label: '火球术', steps: [{ templateType: 'damage', fields: baseFields({ damage: '10d6' }) }] });
  check('同技能不新增', store.getAll().length === 1, store.getAll());
  check('覆盖后保留首次创建时间', b.createdAt === created0, { created0, created: b.createdAt });
  check('覆盖后步骤整体替换为 1 步', store.get(b.id).steps.length === 1, store.get(b.id).steps);
  check('覆盖后字段更新', store.get(b.id).steps[0].fields.damage === '10d6', store.get(b.id).steps[0].fields);

  // 3) 大小写不敏感 + 唯一命中
  check('findByFeature 大小写不敏感', store.findByFeature('  火球术 ').length === 1, store.findByFeature('  火球术 '));

  // 4) touch / rename / remove / clear
  store.touch(b.id);
  check('touch 累加调用次数', store.get(b.id).useCount === 1, store.get(b.id).useCount);
  store.rename(b.id, '火球术（改）');
  check('rename 改展示名', store.get(b.id).label === '火球术（改）', store.get(b.id).label);

  // 不同技能各自成条
  store.upsert({ featureKey: '擒抱', label: '擒抱', steps: [{ templateType: 'status', fields: baseFields({ statusKey: 'grappled' }) }] });
  check('不同技能各自成条', store.getAll().length === 2, store.getAll());

  store.remove(b.id);
  check('remove 生效', store.get(b.id) === null && store.getAll().length === 1, store.getAll());
  store.clear();
  check('clear 清空', store.getAll().length === 0, store.getAll());

  console.log(`\n${fail === 0 ? 'OK' : 'FAIL'} ${pass} pass / ${fail} fail`);
  if (fail > 0) { console.log('failed:', failures.join(', ')); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
