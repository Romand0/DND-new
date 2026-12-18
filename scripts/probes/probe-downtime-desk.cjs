// 探针：休整桌（downtime-desk）— 邀请投送/收回、条目日记账编号、今日剩余可用时间、
// 午夜跨日结算（进度/扣费/欠费/完成产出/休养触发）与 DM 提前结算（settleCharacterEarly）
// 运行：QUIET=1 node scripts/probes/probe-downtime-desk.cjs
const path = require('path');
const { createJiti } = require('jiti');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
// 探针无后端环境：结算通知投递必然失败（引擎按尽力而为吞错），静默该日志避免刷屏
if (QUIET) console.error = () => {};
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

function makePlan(overrides) {
  return {
    activityId: 'a1', kind: 'crafting', targetText: '银匕首',
    workdayCost: 5, dailyCostGp: 2, progressWorkdays: 0,
    recuperationCounter: 0, recuperationPending: false,
    declaredAt: Date.now(), status: 'active',
    ...overrides,
  };
}
function makeIsoState(characterId, overrides) {
  return { characterId, isolated: true, timerDays: 0, entries: [], ...overrides };
}

async function main() {
  const { setCurrentCampaignId } = await jiti.import('@/data/campaignScope');
  const budget = await jiti.import('@/data/downtimeBudget');
  const runtimeStore = (await jiti.import('@/data/downtimeRuntimeStore')).default;
  const { characterStore } = await jiti.import('@/data/characterStore');
  const restService = await jiti.import('@/data/restService');
  const gameTimeStore = (await jiti.import('@/data/gameTimeStore')).default;
  const apply = await jiti.import('@/lib/downtimeSettlementApply');

  setCurrentCampaignId('probe-desk-camp');
  localStorage.clear();

  const {
    remainingUsableMinutes, formatHoursMinutes, currentDowntimeDay,
    todayNonDowntimeMinutes, recordTimeEntry,
  } = budget;
  const { settleGameDays, settleCharacterEarly } = apply;

  // ============ 一、今日剩余可用时间（纯函数边界） ============
  check('0:00 整点 = min(1440, 960) = 960（预算上限先到）', remainingUsableMinutes(0, 0, 0) === 960, remainingUsableMinutes(0, 0, 0));
  check('12:00 = min(720, 960) = 720', remainingUsableMinutes(12, 0, 0) === 720, remainingUsableMinutes(12, 0, 0));
  check('20:00 = min(240, 960) = 240', remainingUsableMinutes(20, 0, 0) === 240, remainingUsableMinutes(20, 0, 0));
  check('23:59 = 1 分钟', remainingUsableMinutes(23, 59, 0) === 1, remainingUsableMinutes(23, 59, 0));
  check('超 16h 预算归 0', remainingUsableMinutes(0, 0, 1000) === 0, remainingUsableMinutes(0, 0, 1000));
  check('预算先耗尽（960−100=860 > 剩余时钟）', remainingUsableMinutes(22, 0, 100) === 120, remainingUsableMinutes(22, 0, 100));
  check('负数已记分钟钳 0', remainingUsableMinutes(12, 0, -50) === 720, remainingUsableMinutes(12, 0, -50));
  check('formatHoursMinutes 125 → 2 时 5 分', formatHoursMinutes(125) === '2 时 5 分', formatHoursMinutes(125));
  check('formatHoursMinutes 0 → 0 时 0 分', formatHoursMinutes(0) === '0 时 0 分', formatHoursMinutes(0));

  // ============ 二、条目日记账编号（ongoing 日 = timerDays + 1） ============
  check('currentDowntimeDay timerDays=0 → 第 1 天', currentDowntimeDay({ timerDays: 0 }) === 1);
  check('currentDowntimeDay timerDays=2 → 第 3 天', currentDowntimeDay({ timerDays: 2 }) === 3);
  const diary0 = makeIsoState('c-diary');
  const diary1 = budget.advanceTimer(diary0, 2);
  const diary2 = recordTimeEntry(diary1, 'dm_manual', 120, '骑马');
  check('recordTimeEntry 记在 ongoing 日 3', diary2.entries[0].downtimeDay === 3, diary2.entries);
  check('todayNonDowntimeMinutes 只算 ongoing 日',
    todayNonDowntimeMinutes({ timerDays: 2, entries: [{ downtimeDay: 3, minutes: 120 }, { downtimeDay: 2, minutes: 999 }] }) === 120);

  // ============ 三、邀请投送 / 收回 ============
  runtimeStore.setInvitation('c-inv', { characterId: 'c-inv', dispatchedAt: 111 });
  check('投送邀请落运行态', runtimeStore.get().invitations['c-inv']?.dispatchedAt === 111, runtimeStore.get().invitations);
  runtimeStore.setInvitation('c-inv', null);
  check('收回邀请移除', !runtimeStore.get().invitations['c-inv'], runtimeStore.get().invitations);

  // ============ 四、午夜跨日结算 settleGameDays ============
  // 4.1 跨 0 次 / 负数：无变化
  const noopState = makeIsoState('c-noop', { plan: makePlan() });
  runtimeStore.update({ isolations: { 'c-noop': noopState } });
  await settleGameDays(0);
  check('跨 0 次不结算', runtimeStore.get().isolations['c-noop'].timerDays === 0, runtimeStore.get().isolations['c-noop']);
  await settleGameDays(-3);
  check('负数（回拨）不结算', runtimeStore.get().isolations['c-noop'].timerDays === 0, runtimeStore.get().isolations['c-noop']);

  // 4.2 两天结算：进度 +2、扣 4gp、逐日通知、timerDays +2
  const workChar = characterStore.add({
    name: '探针工匠', level: 3, profession: { class: '战士' }, maxHp: 30, currentHp: 30,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 100, pp: 0 },
  });
  runtimeStore.update({
    isolations: { [workChar.id]: makeIsoState(workChar.id, { plan: makePlan() }) },
  });
  const r2d = await settleGameDays(2);
  const iso2d = runtimeStore.get().isolations[workChar.id];
  check('两天结算 timerDays=2', iso2d.timerDays === 2, iso2d);
  check('两天结算进度 +2', iso2d.plan?.progressWorkdays === 2, iso2d.plan);
  check('两天结算扣 4gp', characterStore.get(workChar.id).currency.gp === 96, characterStore.get(workChar.id).currency);
  check('逐日通知 2 条', r2d.notices.length === 2, r2d.notices);
  check('通知事件类型 downtime_settled', r2d.notices.every(n => n.eventType === 'downtime_settled'), r2d.notices);
  check('通知含第 1/2 天编号', r2d.notices[0].summary.includes('第 1 天') && r2d.notices[1].summary.includes('第 2 天'), r2d.notices.map(n => n.summary));
  check('通知带玩家链接', r2d.notices.every(n => n.link === '/player/table'), r2d.notices);
  check('DM 摘要含工日统计', r2d.summaries.some(s => s.includes('+2/2 工日')), r2d.summaries);
  check('结算落账 saved', r2d.saved === true, r2d);

  // 4.3 逐日扣费 + 欠费：gp=5、每日 2gp、跨 3 天 → 第 3 天欠费 0 进度
  const poorChar = characterStore.add({
    name: '探针穷人', level: 1, profession: { class: '平民' }, maxHp: 10, currentHp: 10,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 },
  });
  runtimeStore.update({
    isolations: { [poorChar.id]: makeIsoState(poorChar.id, { plan: makePlan({ activityId: 'a2', targetText: '练剑' }) }) },
  });
  const rPoor = await settleGameDays(3);
  const isoPoor = runtimeStore.get().isolations[poorChar.id];
  check('欠费序列总扣 4gp（第 3 天 0）', characterStore.get(poorChar.id).currency.gp === 1, characterStore.get(poorChar.id).currency);
  check('欠费序列进度 2', isoPoor.plan?.progressWorkdays === 2, isoPoor.plan);
  check('欠费通知标注欠费', rPoor.notices[2].summary.includes('欠费'), rPoor.notices.map(n => n.summary));

  // 4.4 完成即停 + 归档：cost 3、跨 4 天 → 第 3 天完成，第 4 天仅扣费
  const doneChar = characterStore.add({
    name: '探针完人', level: 2, profession: { class: '吟游诗人' }, maxHp: 20, currentHp: 20,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 100, pp: 0 },
  });
  runtimeStore.update({
    isolations: { [doneChar.id]: makeIsoState(doneChar.id, { plan: makePlan({ activityId: 'a3', workdayCost: 3, targetText: '银匕首·完' }) }) },
  });
  const rDone = await settleGameDays(4);
  const isoDone = runtimeStore.get().isolations[doneChar.id];
  check('完成后计划清空', isoDone.plan === undefined, isoDone);
  check('完成计划入 planHistory', isoDone.planHistory?.length === 1 && isoDone.planHistory[0].status === 'completed', isoDone.planHistory);
  check('完成进度封顶 3', isoDone.planHistory[0].progressWorkdays === 3, isoDone.planHistory[0]);
  check('完成后剩余日仅扣费（4×2=8gp）', characterStore.get(doneChar.id).currency.gp === 92, characterStore.get(doneChar.id).currency);
  check('完成通知在第 3 天', rDone.notices[2].summary.includes('计划完成'), rDone.notices.map(n => n.summary));
  check('完成产出摘要（无自动产出兜底）', rDone.summaries.some(s => s.includes('无自动产出')), rDone.summaries);
  check('通知仍为逐日 4 条', rDone.notices.length === 4, rDone.notices.length);

  // 4.5 休养触发（持续型 ongoing 计划）：3 工日 → pending + 通用检定提示摘要
  const recuChar = characterStore.add({
    name: '探针伤员', level: 1, profession: { class: '平民' }, maxHp: 10, currentHp: 5,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  });
  runtimeStore.update({
    isolations: { [recuChar.id]: makeIsoState(recuChar.id, {
      plan: makePlan({ kind: 'recuperation', targetText: '养伤静养', ongoing: true, workdayCost: 0, dailyCostGp: undefined }),
    }) },
  });
  const rRecu = await settleGameDays(3);
  const isoRecu = runtimeStore.get().isolations[recuChar.id];
  check('3 工日触发休养 pending', isoRecu.plan?.recuperationPending === true, isoRecu.plan);
  check('休养 counter 归零', isoRecu.plan?.recuperationCounter === 0, isoRecu.plan);
  check('休养摘要含通用检定提示', rRecu.summaries.some(s => s.includes('休养满 3 工日') && s.includes('检定')), rRecu.summaries);
  check('持续型休养计划未完成继续保留', isoRecu.plan?.status === 'active' && isoRecu.plan?.progressWorkdays === 3, isoRecu.plan);

  // 4.6 持续型（profession）：progress 不封顶、永不完成
  const profChar = characterStore.add({
    name: '探针职工', level: 1, profession: { class: '平民' }, maxHp: 10, currentHp: 10,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  });
  runtimeStore.update({
    isolations: { [profChar.id]: makeIsoState(profChar.id, {
      plan: makePlan({ kind: 'profession', targetText: '专业实践', ongoing: true, workdayCost: 0, dailyCostGp: undefined }),
    }) },
  });
  const rProf = await settleGameDays(5);
  const isoProf = runtimeStore.get().isolations[profChar.id];
  check('持续型进度不封顶（5 工日）', isoProf.plan?.progressWorkdays === 5, isoProf.plan);
  check('持续型永不完成（保持 active）', isoProf.plan?.status === 'active' && isoProf.plan?.ongoing === true, isoProf.plan);
  check('持续型无完成产出摘要', !rProf.summaries.some(s => s.includes('完成「')), rProf.summaries);
  check('持续型通知 5 条', rProf.notices.length === 5, rProf.notices.length);

  // 4.7 非隔离 / 无活跃计划：仅推进 timerDays，无通知
  const idleChar = characterStore.add({
    name: '探针闲人', level: 1, profession: { class: '平民' }, maxHp: 10, currentHp: 10,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  });
  runtimeStore.update({
    isolations: { [idleChar.id]: makeIsoState(idleChar.id, { isolated: false }) },
  });
  const rIdle = await settleGameDays(2);
  check('非隔离角色不结算', runtimeStore.get().isolations[idleChar.id].timerDays === 0 && rIdle.notices.length === 0, {
    state: runtimeStore.get().isolations[idleChar.id], notices: rIdle.notices,
  });
  runtimeStore.update({
    isolations: { [idleChar.id]: makeIsoState(idleChar.id, { plan: makePlan({ status: 'pendingApproval' }) }) },
  });
  const rPend = await settleGameDays(2);
  check('待审批计划只推天数不计进度', runtimeStore.get().isolations[idleChar.id].timerDays === 2
    && runtimeStore.get().isolations[idleChar.id].plan?.progressWorkdays === 0 && rPend.notices.length === 0, {
    state: runtimeStore.get().isolations[idleChar.id], notices: rPend.notices,
  });

  // ============ 五、DM 提前结算 settleCharacterEarly ============
  // 5.1 超预算 ongoing 日：撤回不计进度、支出照扣、隔离释放、邀请删除、planHistory 保留
  const overChar = characterStore.add({
    name: '探针忙人', level: 3, profession: { class: '战士' }, maxHp: 30, currentHp: 30,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 100, pp: 0 },
  });
  runtimeStore.update({
    invitations: { [overChar.id]: { characterId: overChar.id, dispatchedAt: 1 } },
    isolations: { [overChar.id]: makeIsoState(overChar.id, {
      timerDays: 2,
      entries: [{ id: 'e1', downtimeDay: 3, minutes: 961, source: 'dm_manual' }],
      plan: makePlan({ progressWorkdays: 2 }),
    }) },
  });
  const rOver = await settleCharacterEarly(overChar.id);
  const isoOver = runtimeStore.get().isolations[overChar.id];
  check('提前结算释放隔离', isoOver.isolated === false, isoOver);
  check('提前结算删除邀请', !runtimeStore.get().invitations[overChar.id], runtimeStore.get().invitations);
  check('超预算日不计进度（保留 2/5）', isoOver.planHistory?.[0]?.status === 'revoked' && isoOver.planHistory[0].progressWorkdays === 2, isoOver.planHistory);
  check('超预算日支出照扣（100−2=98）', characterStore.get(overChar.id).currency.gp === 98, characterStore.get(overChar.id).currency);
  check('撤回通知 downtime_recalled', rOver.notices[0].eventType === 'downtime_recalled' && rOver.notices[0].summary.includes('计划撤回'), rOver.notices);
  check('撤回摘要标注超预算', rOver.summaries.some(s => s.includes('当日超 16h 未计入')), rOver.summaries);

  // 5.2 欠费 ongoing 日：0 扣费
  const brokeChar = characterStore.add({
    name: '探针赤贫', level: 1, profession: { class: '平民' }, maxHp: 10, currentHp: 10,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  });
  runtimeStore.update({
    isolations: { [brokeChar.id]: makeIsoState(brokeChar.id, { plan: makePlan({ targetText: '练剑·贫' }) }) },
  });
  const rBroke = await settleCharacterEarly(brokeChar.id);
  check('欠费提前结算 0 扣费', characterStore.get(brokeChar.id).currency.gp === 0, characterStore.get(brokeChar.id).currency);
  check('欠费撤回摘要标注', rBroke.summaries.some(s => s.includes('欠费未计入')), rBroke.summaries);

  // 5.3 收回时恰好完成：training 熟练项落账 + completed 归档
  const trainChar = characterStore.add({
    name: '探针学徒', level: 3, profession: { class: '战士' }, maxHp: 30, currentHp: 30,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 100, pp: 0 },
  });
  runtimeStore.update({
    isolations: { [trainChar.id]: makeIsoState(trainChar.id, {
      plan: makePlan({ kind: 'training', workdayCost: 1, dailyCostGp: undefined, targetText: '学龙语',
        targetProficiencyName: '龙语', targetProficiencyKind: 'languages' }),
    }) },
  });
  const rTrain = await settleCharacterEarly(trainChar.id);
  const isoTrain = runtimeStore.get().isolations[trainChar.id];
  check('收回完成 → completed 归档', isoTrain.planHistory?.[0]?.status === 'completed', isoTrain.planHistory);
  check('训练熟练项落账', (characterStore.get(trainChar.id).proficiencies.languages ?? []).includes('龙语'), characterStore.get(trainChar.id).proficiencies);
  check('完成通知', rTrain.notices[0].summary.includes('计划完成'), rTrain.notices);

  // 5.4 无进行中计划：仅释放 + 收回通知
  const bareChar = characterStore.add({
    name: '探针裸人', level: 1, profession: { class: '平民' }, maxHp: 10, currentHp: 10,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  });
  runtimeStore.update({
    invitations: { [bareChar.id]: { characterId: bareChar.id, dispatchedAt: 2 } },
    isolations: { [bareChar.id]: makeIsoState(bareChar.id) },
  });
  const rBare = await settleCharacterEarly(bareChar.id);
  check('无计划仅释放隔离', runtimeStore.get().isolations[bareChar.id].isolated === false, runtimeStore.get().isolations[bareChar.id]);
  check('无计划删除邀请', !runtimeStore.get().invitations[bareChar.id], runtimeStore.get().invitations);
  check('无计划通知', rBare.notices[0].summary.includes('无进行中活动'), rBare.notices);

  // 5.5 无隔离态角色：仅删邀请 + 通知
  const ghostId = 'c-ghost';
  runtimeStore.update({ invitations: { [ghostId]: { characterId: ghostId, dispatchedAt: 3 } } });
  const rGhost = await settleCharacterEarly(ghostId);
  check('无状态角色仅删邀请', !runtimeStore.get().invitations[ghostId], runtimeStore.get().invitations);
  check('无状态角色仍发收回通知', rGhost.notices.length === 1 && rGhost.notices[0].eventType === 'downtime_recalled', rGhost.notices);

  // ============ 六、advanceGameMinutes 午夜挂钩（集成） ============
  // 23:00 + 120min → 跨 1 个午夜 → 自动结算 1 天
  const hookChar = characterStore.add({
    name: '探针守夜', level: 2, profession: { class: '牧师' }, maxHp: 20, currentHp: 20,
    proficiencies: { armor: [], weapons: [], tools: [], languages: [], savingThrows: [] },
    currency: { cp: 0, sp: 0, ep: 0, gp: 50, pp: 0 },
  });
  runtimeStore.update({
    isolations: { [hookChar.id]: makeIsoState(hookChar.id, { plan: makePlan({ activityId: 'a9', targetText: '守夜手作', dailyCostGp: undefined }) }) },
  });
  gameTimeStore.set(23, 0);
  restService.advanceGameMinutes(120);
  const isoHook = runtimeStore.get().isolations[hookChar.id];
  check('跨午夜自动结算 timerDays=1', isoHook.timerDays === 1, isoHook);
  check('跨午夜自动结算进度 +1', isoHook.plan?.progressWorkdays === 1, isoHook.plan);
  const tAfter = gameTimeStore.get();
  check('时钟推进到 1:00', tAfter.hour === 1 && tAfter.minute === 0, tAfter);

  // 12:00 + 60min → 无跨午夜 → 不结算
  runtimeStore.update({
    isolations: { [hookChar.id]: { ...isoHook, plan: makePlan({ activityId: 'a9', targetText: '守夜手作', dailyCostGp: undefined, progressWorkdays: 1 }) } },
  });
  gameTimeStore.set(12, 0);
  restService.advanceGameMinutes(60);
  check('无跨午夜不结算', runtimeStore.get().isolations[hookChar.id].timerDays === 1, runtimeStore.get().isolations[hookChar.id]);
  check('无跨午夜进度不变', runtimeStore.get().isolations[hookChar.id].plan?.progressWorkdays === 1, runtimeStore.get().isolations[hookChar.id].plan);

  console.log('');
  console.log(`=== probe-downtime-desk: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) {
    console.log('FAILED: ' + failures.join(' | '));
    process.exit(1);
  }
}

main().catch(e => {
  console.error('PROBE ERROR', e);
  process.exit(1);
});
