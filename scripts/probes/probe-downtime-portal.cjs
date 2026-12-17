// 探针：休整期入口（计划结算引擎 / 恢复妨碍名单 / 计划状态机 / 产出落账语义）
// 运行：QUIET=1 node scripts/probes/probe-downtime-portal.cjs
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
  const settlement = await jiti.import('@/data/downtimeSettlement');
  const recovery = await jiti.import('@/data/recoveryBlockingRules');
  const statusLibrary = (await jiti.import('@/data/statusLibrary')).default;
  const { characterStore } = await jiti.import('@/data/characterStore');
  const { equipmentStore } = await jiti.import('@/data/equipmentStore');

  const { settlePlanDay, settlePlanDays, RECUPERATION_TRIGGER_WORKDAYS } = settlement;
  const { RECOVERY_BLOCKING_STATUS_IDS, isRecoveryBlockingStatusId } = recovery;

  // ============ 一、恢复妨碍名单与 statusLibrary healing_block 同步 ============
  const healingBlockDefs = [];
  const defs = statusLibrary.definitions ?? statusLibrary;
  const iter = typeof defs.values === 'function' ? defs.values() : [];
  for (const def of iter) {
    if ((def.effects ?? []).some(e => e.type === 'healing_block')) healingBlockDefs.push(def.id);
  }
  check('healing_block 名单同步：库内定义全部在常量名单中', healingBlockDefs.every(id => RECOVERY_BLOCKING_STATUS_IDS.includes(id)), { healingBlockDefs, constants: RECOVERY_BLOCKING_STATUS_IDS });
  check('healing_block 名单同步：常量名单全部在库内', RECOVERY_BLOCKING_STATUS_IDS.every(id => healingBlockDefs.includes(id)), { healingBlockDefs, constants: RECOVERY_BLOCKING_STATUS_IDS });
  check('isRecoveryBlockingStatusId：no_heal 命中', isRecoveryBlockingStatusId('no_heal') === true);
  check('isRecoveryBlockingStatusId：未知 id 不命中', isRecoveryBlockingStatusId('whatever') === false);

  // ============ 二、结算引擎：credit / 扣费 / 欠费 / 完成即停 ============
  const basePlan = {
    activityId: 'a1', kind: 'crafting', targetText: '银匕首',
    workdayCost: 5, dailyCostGp: 2, progressWorkdays: 0,
    recuperationCounter: 0, recuperationPending: false,
    declaredAt: Date.now(), status: 'active',
  };
  // 干净日（无非休整耗时）→ credit 1 + 扣 2gp
  const r1 = settlePlanDay({ entries: [], day: 1, plan: basePlan, characterGp: 100 });
  check('干净日 credit 1', r1.credited === true && r1.reason === null, r1);
  check('干净日扣每日支出 2gp', r1.gpSpent === 2, r1);
  check('进度 +1', r1.plan.progressWorkdays === 1, r1.plan);

  // 超 16h 非休整 → credit 0，但支出照扣
  const over = [{ id: 'e1', downtimeDay: 1, minutes: 961, source: 'dm_manual' }];
  const r2 = settlePlanDay({ entries: over, day: 1, plan: basePlan, characterGp: 100 });
  check('超 16h credit 0 overBudget', r2.credited === false && r2.reason === 'overBudget', r2);
  check('超 16h 支出仍扣', r2.gpSpent === 2, r2);
  check('超 16h 进度不动', r2.plan.progressWorkdays === 0, r2.plan);

  // gp 不足 → credit 0 insufficientFunds，支出 0
  const r3 = settlePlanDay({ entries: [], day: 1, plan: basePlan, characterGp: 1 });
  check('欠费 credit 0 insufficientFunds', r3.credited === false && r3.reason === 'insufficientFunds', r3);
  check('欠费支出 0', r3.gpSpent === 0, r3);
  check('欠费进度 0', r3.plan.progressWorkdays === 0, r3.plan);

  // 0 支出计划不欠费
  const freePlan = { ...basePlan, dailyCostGp: undefined };
  const r4 = settlePlanDay({ entries: [], day: 1, plan: freePlan, characterGp: 0 });
  check('0 支出无欠费 credit 1', r4.credited === true && r4.gpSpent === 0, r4);

  // 完成即停：4 天连推（cost 3）
  const cost3 = { ...basePlan, workdayCost: 3 };
  const multi = settlePlanDays([], 1, 4, cost3, 100);
  check('多日连推第 3 天完成', multi.completed === true, multi);
  check('进度封顶 3', multi.finalPlan.progressWorkdays === 3, multi.finalPlan);
  check('完成后剩余天数仅扣支出（4 天 × 2gp = 8）', multi.totalGpSpent === 8, multi);
  check('完成状态 completed', multi.finalPlan.status === 'completed', multi.finalPlan);

  // ============ 三、休养触发：每 3 工日 ============
  check('休养阈值 = 3', RECUPERATION_TRIGGER_WORKDAYS === 3);
  const recuPlan = { ...basePlan, kind: 'recuperation', workdayCost: 10, dailyCostGp: undefined };
  const rec1 = settlePlanDays([], 1, 3, recuPlan, 100);
  check('3 工日触发休养检定', rec1.needsRecuperationCheck === true, rec1);
  check('触发后 counter 归零', rec1.finalPlan.recuperationCounter === 0, rec1.finalPlan);
  check('触发后 recuperationPending', rec1.finalPlan.recuperationPending === true, rec1.finalPlan);
  const rec2 = settlePlanDays([], 1, 2, recuPlan, 100);
  check('2 工日不触发', rec2.needsRecuperationCheck === false && rec2.finalPlan.recuperationCounter === 2, rec2);
  const rec3 = settlePlanDays([], 1, 7, recuPlan, 100);
  check('7 工日恰好触发 2 次（第二次 pending 保持）', rec3.needsRecuperationCheck === true, rec3);
  check('7 工日 counter = 1', rec3.finalPlan.recuperationCounter === 1, rec3.finalPlan);

  // 非休养计划不累计 counter
  const craftMulti = settlePlanDays([], 1, 3, { ...basePlan, workdayCost: 10 }, 100);
  check('手作计划 counter 不累计', craftMulti.finalPlan.recuperationCounter === 0 && craftMulti.needsRecuperationCheck === false, craftMulti);

  // ============ 四、计划状态机：产出落账语义 ============
  // 训练完成 → 熟练项落库（模拟 StoryNowBar.applyPlanCompletion 的语义）
  const trainer = characterStore.add({
    name: '探针学徒', level: 3, profession: { class: '战士' }, maxHp: 30, currentHp: 30,
    proficiencies: { armor: [], weapons: [], tools: ['铁匠工具'], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 100, pp: 0 },
  });
  const lang = '龙语';
  const list = trainer.proficiencies.languages ?? [];
  if (!list.includes(lang)) {
    characterStore.update(trainer.id, { proficiencies: { ...trainer.proficiencies, languages: [...list, lang] } });
  }
  const afterTrain = characterStore.get(trainer.id);
  check('训练完成落语言熟练', (afterTrain.proficiencies.languages ?? []).includes(lang), afterTrain.proficiencies);
  // 同名去重：调用方语义（applyPlanCompletion 先判 includes 再 append）重复声明不落第二条
  const applyTraining = (charId, name) => {
    const cur = characterStore.get(charId);
    const curList = cur.proficiencies.languages ?? [];
    if (!curList.includes(name)) {
      characterStore.update(charId, { proficiencies: { ...cur.proficiencies, languages: [...curList, name] } });
    }
  };
  applyTraining(trainer.id, lang);
  applyTraining(trainer.id, lang);
  const afterDedupe = characterStore.get(trainer.id);
  check('同名熟练去重（调用方 includes 判定）', (afterDedupe.proficiencies.languages ?? []).filter(l => l === lang).length === 1, afterDedupe.proficiencies.languages);

  // 扣费语义：settle 后调用方按 totalGpSpent 扣减
  const payer = characterStore.add({
    name: '探针雇主', level: 2, profession: { class: '吟游诗人' }, maxHp: 20, currentHp: 20,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 10, pp: 0 },
  });
  const payRes = settlePlanDays([], 1, 3, { ...basePlan, workdayCost: 3 }, payer.currency.gp);
  characterStore.update(payer.id, { currency: { ...payer.currency, gp: Math.max(0, payer.currency.gp - payRes.totalGpSpent) } });
  const afterPay = characterStore.get(payer.id);
  check('结算扣费落账（10 - 6 = 4 gp）', afterPay.currency.gp === 4, afterPay.currency);

  // 欠费序列：gp 不足 → 后续日全部 0 进度
  const poor = characterStore.add({
    name: '探针穷人', level: 1, profession: { class: '平民' }, maxHp: 10, currentHp: 10,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 3, pp: 0 },
  });
  const poorRes = settlePlanDays([], 1, 5, { ...basePlan, workdayCost: 3 }, poor.currency.gp);
  // gp=3：第 1 天扣 2 记 1 工日，第 2 天起欠费 0 进度
  check('欠费序列：总扣 2gp（仅第 1 天）', poorRes.totalGpSpent === 2, poorRes);
  check('欠费序列：进度 1（仅首日）', poorRes.finalPlan.progressWorkdays === 1, poorRes.finalPlan);
  check('欠费序列：未完成', poorRes.completed === false, poorRes);

  // 恢复妨碍候选交集（模拟 RecuperateEffectDialog）
  const sick = characterStore.add({
    name: '探针病患', level: 1, profession: { class: '平民' }, maxHp: 10, currentHp: 5,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    statuses: [
      { instanceId: 'inst-1', definitionId: 'no_heal', name: '无法恢复生命', isActive: true },
      { instanceId: 'inst-2', definitionId: 'poisoned_like', name: '普通中毒（不在名单）', isActive: true },
      { instanceId: 'inst-3', definitionId: 'no_heal', name: '已结束的妨碍', isActive: false },
    ],
  });
  const statusList = Array.isArray(sick.statuses) ? sick.statuses : [];
  const candidates = statusList.filter(s => s.isActive !== false && isRecoveryBlockingStatusId(String(s.definitionId ?? '')));
  check('候选交集：仅活跃且在名单', candidates.length === 1 && candidates[0].instanceId === 'inst-1', candidates);
  // 端点语义：isActive=false 拒绝
  check('已结束实例不在候选', statusList.filter(s => s.instanceId === 'inst-3' && s.isActive !== false).length === 0);

  console.log('');
  console.log(`=== probe-downtime-portal: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) {
    console.log('FAILED: ' + failures.join(' | '));
    process.exit(1);
  }
}

main().catch(e => {
  console.error('PROBE ERROR', e);
  process.exit(1);
});
