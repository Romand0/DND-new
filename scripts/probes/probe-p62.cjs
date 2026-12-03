// P6-2 战技 rider 豁免探针：5 条战技选项构建 + 豁免失败挂状态/位移 + 池扣 + 行记录
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';

let pass = 0, fail = 0;
const failures = [];
const QUIET = process.env.QUIET === '1';
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

async function main() {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const USER = { id: 'e2e', username: 'e2e-dm', role: 'dm', isAdmin: true };
  await ctx.addInitScript((u) => {
    localStorage.setItem('auth_token', 'e2e-fake-token');
    localStorage.setItem('auth_user', JSON.stringify(u));
  }, USER);
  await ctx.route('**/api/auth/me', r => r.fulfill({ json: { user: USER } }));
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/combat', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.click('button[title*="沙盒试验场"]');
  await page.waitForTimeout(800);

  // setup：战斗大师战士卡（力 2 敏 2 → DC 8+2+2=12）+ 目标棋子 (4,2)，攻击者 (1,2)
  await page.evaluate(async () => {
    const { characterStore } = await import('/src/data/characterStore.ts');
    const combatStore = (await import('/src/data/combatStore.ts')).default;
    const battlegroundStore = (await import('/src/data/battlegroundStore.ts')).default;
    for (const c of characterStore.getAll().filter(c => c.name.startsWith('P6探针'))) {
      characterStore.delete(c.id);
    }
    characterStore.add({
      name: 'P6探针·战斗大师', level: 5, experience: 6500, proficiencyBonus: 3,
      profession: { class: '战士', subclass: 'battle_master' },
      abilities: { strength: { score: 14, modifier: 2 }, dexterity: { score: 14, modifier: 2 } },
      features: [],
    });
    characterStore.add({
      name: 'P6探针·散打宗', level: 5, proficiencyBonus: 3,
      profession: { class: '武僧', subclass: 'way_of_the_open_hand' },
      abilities: { strength: { score: 14, modifier: 2 }, wisdom: { score: 14, modifier: 2 } },
      features: [
        { name: '散打技巧', description: '疾风连击命中时三选一' },
        { name: '神圣打击', description: '武器攻击额外造成 1d8 光耀伤害（探针变体：光耀）' },
      ],
    });
    const card = characterStore.getAll().find(c => c.name === 'P6探针·战斗大师');
    const monkCard = characterStore.getAll().find(c => c.name === 'P6探针·散打宗');
    const { collectOptionFeatureEntries } = await import('/src/data/optionFeatures.ts');
    const { collectSystemGroups } = await import('/src/data/systemView.ts');
    const { createSystemMemberFeature } = await import('/src/lib/systemSelection.ts');
    const containers = collectOptionFeatureEntries(card)
      .filter(e => e.system === '卓越战技' && e.systemKind === 'container')
      .map(e => ({
        id: crypto.randomUUID(), name: e.name, description: e.description, category: '职业特性',
        source: e.source, level: e.level, role: e.role, system: e.system, systemKind: e.systemKind,
        activation: e.activation, resource: e.resource, poolFormula: e.poolFormula, pool: e.pool, cost: e.cost,
      }));
    const group = collectSystemGroups(card).find(g => g.system === '卓越战技');
    const picked = ['摔绊攻击', '恐吓攻击', '挑衅攻击', '缴械攻击', '推撞攻击', '精准攻击', '重整旗鼓', '格挡']
      .map(name => group.members.find(m => m.name === name)).filter(Boolean);
    characterStore.update(card.id, { features: [...containers, ...picked.map(createSystemMemberFeature)] });
    const rec = combatStore.getAll().find(r => r.isProvingGround);
    combatStore.update(rec.id, {
      resourceConsumption: true,
      featureUses: {},
      combatants: [
        { id: 'p62-atk', name: '战技攻击者', isPc: true, characterId: card.id, initiative: 10, actions: 1, bonusActions: 1, currentHp: 20, maxHp: 20, movementUsed: 0, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [] },
        { id: 'p62-mnk', name: '散打攻击者', isPc: true, characterId: monkCard.id, initiative: 8, actions: 1, bonusActions: 1, currentHp: 20, maxHp: 20, movementUsed: 0, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [] },
        { id: 'p62-tgt', name: '战技目标', isPc: false, initiative: 5, actions: 1, bonusActions: 1, currentHp: 20, maxHp: 20, movementUsed: 0, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [] },
      ],
      rounds: [{ 'p62-atk': '', 'p62-mnk': '', 'p62-tgt': '' }, { 'p62-atk': '', 'p62-mnk': '', 'p62-tgt': '' }],
      updatedAt: Date.now(),
    });
    battlegroundStore.getOrCreate(rec.id);
    battlegroundStore.setTokens(rec.id, [
      { combatantId: 'p62-atk', col: 1, row: 2 },
      { combatantId: 'p62-tgt', col: 4, row: 2 },
    ]);
  });
  await page.reload();
  await page.waitForTimeout(1200);

  const wire = await page.evaluate(async () => {
    const { characterStore } = await import('/src/data/characterStore.ts');
    const combatStore = (await import('/src/data/combatStore.ts')).default;
    const battlegroundStore = (await import('/src/data/battlegroundStore.ts')).default;
    const { getAttackRiders, applyAttackRiders } = await import('/src/data/attackRiders.ts');
    const { globalStatusManager } = await import('/src/data/statusManager.ts');
    const { detectAdvantage } = await import('/src/data/advantageRules.ts');
    const { resolveFeatureCapability } = await import('/src/data/featureCapabilities.ts');
    const { planHealAmount } = await import('/src/data/engines/healEngine.ts');
    const { superiorityDie, parryAbilityBonus } = await import('/src/data/battleMaster.ts');
    const { detectReactions } = await import('/src/data/reactionRules.ts');
    const rec = combatStore.getAll().find(r => r.isProvingGround);
    const atk = combatStore.get(rec.id).combatants.find(c => c.id === 'p62-atk');
    const tgt = combatStore.get(rec.id).combatants.find(c => c.id === 'p62-tgt');

    // A 组：选项构建（进战合并已把战技写上卡）
    const riders = getAttackRiders(combatStore.get(rec.id), atk);
    const names = riders.map(r => r.featureName).sort();
    const trip = riders.find(r => r.featureName === '摔绊攻击');
    const pushOpt = riders.find(r => r.featureName === '推撞攻击');
    const poolView = combatStore.getFeaturePoolView(rec.id, 'p62-atk');
    const pool = (poolView ?? []).find(p => p.name === '卓越战技');

    // B 组：各战技豁免失败落地（每次重置池账 + 目标状态，防相互污染）
    const statesOf = (id) => globalStatusManager.getActiveStatuses(id, 'combat').map(s => s.definitionId);
    async function runOne(name, saveResult) {
      combatStore.update(rec.id, { featureUses: {} });
      globalStatusManager.getActiveStatuses('p62-tgt').forEach(i => globalStatusManager.declareEnd(i.instanceId));
      combatStore.get(rec.id).turnTodos?.forEach(t => combatStore.removeTurnTodo(rec.id, t.id));
      const lines = applyAttackRiders(combatStore.get(rec.id), atk, tgt, [{ featureName: name, saveResult }], 0, { targetAlive: true });
      const states = statesOf(tgt.id);
      const todos = combatStore.get(rec.id).turnTodos ?? [];
      const after = combatStore.get(rec.id).featureUses?.['p62-atk']?.[`feature:${name === '摔绊攻击' || name === '恐吓攻击' || name === '挑衅攻击' || name === '推撞攻击' || name === '缴械攻击' ? '卓越战技' : name}`] ?? 0;
      const tok = battlegroundStore.get(rec.id)?.tokens.find(t => t.combatantId === 'p62-tgt');
      return { lines, states, todos: todos.map(t => t.name), poolDelta: after, tgtCol: tok?.col, tgtRow: tok?.row };
    }
    const armTarget = () => {
      const cur = combatStore.get(rec.id);
      combatStore.update(rec.id, {
        equipmentChanges: {
          ...(cur.equipmentChanges || {}),
          'p62-tgt': {
            added: [{ childId: 'p62-sword', equipment: { id: 'p62-sword', childId: 'p62-sword', name: '训练长剑', category: '武器', damageDice: '1d8', quantity: 1 } }],
            removedChildIds: [], quantityDeltas: {},
          },
        },
      });
      combatStore.setCombatantHandSlot(rec.id, 'p62-tgt', 'right', { state: 'ready', equipmentId: 'p62-sword' });
    };
    armTarget();
    const tripFail = await runOne('摔绊攻击', 'fail');
    globalStatusManager.declareAllEnd ? globalStatusManager.declareAllEnd() : null;
    const scareFail = await runOne('恐吓攻击', 'fail');
    const goadFail = await runOne('挑衅攻击', 'fail');
    const disarmFail = await runOne('缴械攻击', 'fail');
    const pushFail = await runOne('推撞攻击', 'fail');
    battlegroundStore.setTokens(rec.id, [
        { combatantId: 'p62-atk', col: 1, row: 2 },
        { combatantId: 'p62-tgt', col: 4, row: 2 },
      ]);
    const pushOk = await runOne('推撞攻击', 'success');
    const tripOk = await runOne('摔绊攻击', 'success');

    // C 组：散打技巧（choice 三选一，WIS 2 → DC 13）+ 神圣打击（perRound + damage 函数）
    const mnk = combatStore.get(rec.id).combatants.find(c => c.id === 'p62-mnk');
    const monkRiders = getAttackRiders(combatStore.get(rec.id), mnk);
    const monkNames = monkRiders.map(r => r.featureName).sort();
    const openHand = monkRiders.find(r => r.featureName === '散打技巧');
    const divine = monkRiders.find(r => r.featureName === '神圣打击');
    const resetTgt = () => {
      globalStatusManager.getActiveStatuses('p62-tgt').forEach(i => globalStatusManager.declareEnd(i.instanceId));
      combatStore.get(rec.id).turnTodos?.forEach(t => combatStore.removeTurnTodo(rec.id, t.id));
      battlegroundStore.setTokens(rec.id, [
        { combatantId: 'p62-atk', col: 1, row: 2 },
        { combatantId: 'p62-mnk', col: 2, row: 2 },
        { combatantId: 'p62-tgt', col: 4, row: 2 },
      ]);
    };
    const applyM = (sel) => applyAttackRiders(combatStore.get(rec.id), mnk, tgt, [sel], 0, { targetAlive: true });
    resetTgt();
    const proneFail = applyM({ featureName: '散打技巧', choiceKey: 'prone', choiceSaveResult: 'fail' });
    const proneStates = statesOf(tgt.id);
    const proneTodos = (combatStore.get(rec.id).turnTodos ?? []).map(t => t.name);
    resetTgt();
    const push15 = applyM({ featureName: '散打技巧', choiceKey: 'push', choiceSaveResult: 'fail' });
    const push15Pos = battlegroundStore.get(rec.id)?.tokens.find(t => t.combatantId === 'p62-tgt');
    resetTgt();
    const push15Ok = applyM({ featureName: '散打技巧', choiceKey: 'push', choiceSaveResult: 'success' });
    const push15OkPos = battlegroundStore.get(rec.id)?.tokens.find(t => t.combatantId === 'p62-tgt');
    resetTgt();
    const noRx = applyM({ featureName: '散打技巧', choiceKey: 'no_reactions' });
    const noRxStates = globalStatusManager.getActiveStatuses('p62-tgt', 'combat').map(s => s.definitionId);
    const noRxTodos = (combatStore.get(rec.id).turnTodos ?? []).map(t => t.name);
    resetTgt();
    const divineApply = applyM({ featureName: '神圣打击' });
    const perRoundAfter = combatStore.get(rec.id).perRoundFeatureUsed?.['p62-mnk'] ?? [];
    const divineRidersAgain = getAttackRiders(combatStore.get(rec.id), mnk).map(r => r.featureName);
    combatStore.resetTurnTodosForRound(rec.id, 1);
    const perRoundAfterReset = combatStore.get(rec.id).perRoundFeatureUsed?.['p62-mnk'] ?? [];
    const divineRidersAfterReset = getAttackRiders(combatStore.get(rec.id), mnk).map(r => r.featureName);
    const monkCardId = characterStore.getAll().find(c => c.name === 'P6探针·散打宗')?.id;
    characterStore.update(monkCardId, { experience: 140000 });
    const divine14 = getAttackRiders(combatStore.get(rec.id), mnk).find(r => r.featureName === '神圣打击');
    characterStore.update(monkCardId, { experience: 6500 });
    const bmCardId = characterStore.getAll().find(c => c.name === 'P6探针·战斗大师')?.id;
    combatStore.update(rec.id, { featureUses: {} });
    characterStore.update(bmCardId, { experience: 64000 });
    const trip10 = getAttackRiders(combatStore.get(rec.id), atk).find(r => r.featureName === '摔绊攻击');
    characterStore.update(bmCardId, { experience: 265000 });
    const trip18 = getAttackRiders(combatStore.get(rec.id), atk).find(r => r.featureName === '摔绊攻击');
    characterStore.update(bmCardId, { experience: 6500 });

    // E 组：状态来源感知（恐惧/挑衅只对来源或近身来源生效）
    const clearTgt = () => globalStatusManager.getActiveStatuses('p62-tgt').forEach(i => globalStatusManager.declareEnd(i.instanceId));
    const posNear = { 'p62-tgt': { col: 4, row: 2 }, 'p62-atk': { col: 4, row: 1 }, 'p62-mnk': { col: 6, row: 2 } };
    const posFar = { 'p62-tgt': { col: 4, row: 2 }, 'p62-atk': { col: 1, row: 2 }, 'p62-mnk': { col: 6, row: 2 } };
    const condDisadv = (targetId, positions) => {
      const live = combatStore.get(rec.id);
      const auto = detectAdvantage({ scene: 'attack_melee', attacker: live.combatants.find(c => c.id === 'p62-tgt'), attackerCharacter: null, target: live.combatants.find(c => c.id === targetId), recordId: rec.id, combatantPositions: positions });
      return auto.disadvantage.some(r => r.kind === 'condition');
    };
    clearTgt();
    globalStatusManager.applyEffect('p62-tgt', 'frightened', 'combat', rec.id, { metadata: { sourceId: 'p62-atk', sourceName: '战技攻击者' }, durationRounds: 2, combatMode: 'simulation' });
    const frightVsSource = condDisadv('p62-atk', posFar);
    const frightVsOther = condDisadv('p62-mnk', posFar);
    clearTgt();
    globalStatusManager.applyEffect('p62-tgt', 'goaded', 'combat', rec.id, { metadata: { sourceId: 'p62-atk', sourceName: '战技攻击者' }, durationRounds: 2, combatMode: 'simulation' });
    const goadNearOther = condDisadv('p62-mnk', posNear);
    const goadFarOther = condDisadv('p62-mnk', posFar);
    const goadVsSource = condDisadv('p62-atk', posNear);
    clearTgt();

    // F 组：缴械落地（清手持 + 移除账 + 地面物品），无武器时兜底
    for (const it of battlegroundStore.get(rec.id)?.itemTokens ?? []) battlegroundStore.removeItemToken(rec.id, it.id);
    armTarget();
    const disarmDrop = await runOne('缴械攻击', 'fail');
    const afterDrop = combatStore.get(rec.id);
    const dropHeld = afterDrop.combatants.find(c => c.id === 'p62-tgt')?.heldRight?.equipmentId ?? null;
    const dropTokens = battlegroundStore.get(rec.id)?.itemTokens ?? [];
    const dropAdded = (afterDrop.equipmentChanges?.['p62-tgt']?.added ?? []).map(a => a.childId);
    const disarmEmpty = await runOne('缴械攻击', 'fail');
    const emptyTokens = battlegroundStore.get(rec.id)?.itemTokens ?? [];

    // G 组：起身入口（消耗半速移动力，移动力不足则拒绝）
    const setMov = (mv) => {
      const cur = combatStore.get(rec.id);
      combatStore.update(rec.id, { combatants: cur.combatants.map(c => c.id === 'p62-tgt' ? { ...c, movementUsed: mv, speed: 30 } : c) });
    };
    clearTgt();
    globalStatusManager.applyEffect('p62-tgt', 'prone', 'combat', rec.id, { durationRounds: 2, combatMode: 'simulation' });
    setMov(0);
    const stand1 = combatStore.standUpFromProne(rec.id, 'p62-tgt', 'simulation', false);
    const proneAfterStand = statesOf('p62-tgt').includes('prone');
    clearTgt();
    globalStatusManager.applyEffect('p62-tgt', 'prone', 'combat', rec.id, { durationRounds: 2, combatMode: 'simulation' });
    setMov(30);
    const stand2 = combatStore.standUpFromProne(rec.id, 'p62-tgt', 'simulation', false);
    clearTgt();

    // H 组：P2 主动通道（精准攻击加值 / 重整旗鼓临时生命+魅力 / 格挡 reaction 机会）
    const bmChar = characterStore.get(bmCardId);
    const precCap = resolveFeatureCapability('精准攻击');
    const rallyCap = resolveFeatureCapability('重整旗鼓');
    const parryCap = resolveFeatureCapability('格挡');
    const precInRiders = getAttackRiders(combatStore.get(rec.id), atk).map(r => r.featureName).includes('精准攻击');
    const rallyPlan = planHealAmount(rallyCap.heal, 5, 5, 3);
    const rallyPlanNoMod = planHealAmount(rallyCap.heal, 5, 5, 0);
    const supDie = superiorityDie(bmChar);
    const parryBonus = parryAbilityBonus(bmChar);
    const dmgRx = detectReactions(combatStore.get(rec.id), { kind: 'damage', targetId: 'p62-atk', attackerId: 'p62-tgt', amount: 12, damageType: '挥砍' });
    const parryRx = dmgRx.find(m => m.ownerId === 'p62-atk' && (m.definitionName === '格挡' || m.definitionId === 'feature:格挡'));
    combatStore.addTempHp(rec.id, 'p62-mnk', rallyPlan.amount);
    const allyTemp = combatStore.get(rec.id).combatants.find(c => c.id === 'p62-mnk')?.tempHp ?? 0;

    return {
      names, tripDc: trip?.save?.dc, pushDc: pushOpt?.save?.dc,
      tripDamage: trip?.damage?.dice, tripFailLabel: trip?.save?.failLabel,
      tripAbility: trip?.save?.abilityLabel, pushAbility: pushOpt?.save?.abilityLabel,
      disarmAbility: riders.find(r => r.featureName === '缴械攻击')?.save?.abilityLabel,
      tripHint: trip?.hint, trip10Dice: trip10?.damage?.dice, trip18Dice: trip18?.damage?.dice,
      trip10Hint: trip10?.hint,
      poolMax: pool?.max, poolAvail: pool?.available,
      tripFail, scareFail, goadFail, disarmFail, pushFail, pushOk, tripOk,
      monkNames,
      openHandChoice: openHand?.choice?.map(o => ({ key: o.key, dc: o.dc, ability: o.abilityLabel })),
      openHandKind: openHand?.kind,
      divineDice: divine?.damage?.dice, divineType: divine?.damage?.damageType,
      proneLines: proneFail, proneStates, proneTodos, push15, push15Pos, push15Ok, push15OkPos, noRx, noRxStates, noRxTodos,
      divineApply, perRoundAfter, divineRidersAgain, perRoundAfterReset, divineRidersAfterReset,
      divine14Dice: divine14?.damage?.dice,
      frightVsSource, frightVsOther, goadNearOther, goadFarOther, goadVsSource,
      disarmDrop, dropHeld, dropTokens: dropTokens.map(t => t.name), dropAdded,
      disarmEmpty, emptyTokenCount: emptyTokens.length, dropTokenCount: dropTokens.length,
      stand1, stand2, proneAfterStand,
      precChannel: precCap.channel, precSource: precCap.attackRider?.attackRollBonus?.source, precInRiders,
      rallyChannel: rallyCap.channel, rallyTarget: rallyCap.heal?.target, rallySup: rallyCap.heal?.superiorityDice, rallyMod: rallyCap.heal?.abilityMod,
      rallyAmount: rallyPlan.amount, rallyAmountNoMod: rallyPlanNoMod.amount, rallyDetail: rallyPlan.detail,
      parryChannel: parryCap.channel, parryAbility: parryCap.parry?.ability, supSides: supDie.sides, parryBonus,
      parryRx: parryRx ? { ownerId: parryRx.ownerId, trigger: parryRx.trigger, name: parryRx.definitionName } : null,
      allyTemp,
    };
  });

  check('B1 getAttackRiders 出 5 条战技选项', ['缴械攻击', '恐吓攻击', '摔绊攻击', '推撞攻击', '挑衅攻击'].every(n => wire.names.includes(n)), wire.names);
  check('B2 战技 DC = 13（8+熟练3+力敏高2）', wire.tripDc === 13 && wire.pushDc === 13, { tripDc: wire.tripDc, pushDc: wire.pushDc });
  check('B3 战技骰 = 1d8 + 失败提示「倒地」', wire.tripDamage === '1d8' && wire.tripFailLabel === '倒地', { d: wire.tripDamage, l: wire.tripFailLabel });
  check('B4 卓越骰池视图 max 4', wire.poolMax === 4 && wire.poolAvail === 4, wire.poolMax);
  check('B5 摔绊 fail → 倒地状态 + TurnTodo + 池扣 1', wire.tripFail.states.includes('prone') && wire.tripFail.todos.some(t => t.includes('倒地')) && wire.tripFail.poolDelta === 1, wire.tripFail);
  check('B6 恐吓 fail → 恐惧状态', wire.scareFail.states.includes('frightened'), wire.scareFail);
  check('B7 挑衅 fail → 挑衅状态', wire.goadFail.states.includes('goaded'), wire.goadFail);
  check('B8 缴械 fail → 缴械状态 + 行文本', wire.disarmFail.states.includes('disarmed') && wire.disarmFail.lines.join('').includes('缴械'), wire.disarmFail);
  check('B9 推撞 fail → 目标推 3 格 (4,2)→(7,2) + 不挂状态', wire.pushFail.tgtCol === 7 && wire.pushFail.tgtRow === 2 && !wire.pushFail.states.some(s => s !== ''), wire.pushFail);
  check('B10 推撞成功 → 目标不动', wire.pushOk.tgtCol === 4 && wire.pushOk.tgtRow === 2, wire.pushOk);
  check('B11 摔绊成功 → 无状态挂载', !wire.tripOk.states.includes('prone'), wire.tripOk);
  check('B12 摔绊/缴械/推撞豁免属性 = 力量', wire.tripAbility === '力量' && wire.disarmAbility === '力量' && wire.pushAbility === '力量', { trip: wire.tripAbility, disarm: wire.disarmAbility, push: wire.pushAbility });
  check('B13 L5 战技提示含当前骰面 d8', (wire.tripHint ?? '').includes('d8'), wire.tripHint);
  check('B14 L10/L18 卓越骰 d10/d12 且提示同步', wire.trip10Dice === '1d10' && wire.trip18Dice === '1d12' && (wire.trip10Hint ?? '').includes('d10'), { d10: wire.trip10Dice, d18: wire.trip18Dice, hint: wire.trip10Hint });

  // C 组：散打技巧 choice 三选一 + 神圣打击 perRound
  check('C1 散打技巧 free 型 + choice 3 项（prone/push/no_reactions）', wire.openHandKind === 'free' && wire.openHandChoice?.length === 3 && wire.openHandChoice.map(o => o.key).sort().join() === 'no_reactions,prone,push', wire.openHandChoice);
  check('C2 散打豁免 DC = 13（8+熟练3+双高2）', wire.openHandChoice?.find(o => o.key === 'prone')?.dc === 13 && wire.openHandChoice?.find(o => o.key === 'prone')?.ability === '敏捷' && wire.openHandChoice?.find(o => o.key === 'push')?.ability === '力量', wire.openHandChoice);
  check('C3 choice prone fail → 倒地状态 + Todo + 行文本', wire.proneStates.includes('prone') && wire.proneTodos.some(t => t.includes('倒地')) && wire.proneLines.join('').includes('倒地'), { states: wire.proneStates, todos: wire.proneTodos, lines: wire.proneLines });
  check('C4 choice push fail → 推 3 格 (4,2)→(7,2)', wire.push15Pos?.col === 7 && wire.push15Pos?.row === 2, { pos: wire.push15Pos, lines: wire.push15 });
  check('C5 choice push success → 不动', wire.push15OkPos?.col === 4 && wire.push15OkPos?.row === 2, { pos: wire.push15OkPos, lines: wire.push15Ok });
  check('C6 choice no_reactions → 直挂状态 + Todo（无豁免）', wire.noRxStates.includes('no_reactions') && wire.noRxTodos.some(t => t.includes('无法反应')), { noRxStates: wire.noRxStates, noRxTodos: wire.noRxTodos, lines: wire.noRx });
  check('D1 神圣打击 free + 1d8 光耀（L8 探针卡）', wire.divineDice === '1d8' && wire.divineType === '光耀', { dice: wire.divineDice, type: wire.divineType });
  check('D2 神圣打击落地 → perRoundFeatureUsed 记账 + 行含每回合一次', wire.perRoundAfter.includes('神圣打击') && wire.divineApply.join('').includes('每回合一次'), { used: wire.perRoundAfter, lines: wire.divineApply });
  check('D3 本回合二次 getAttackRiders 隐藏神圣打击', !wire.divineRidersAgain.includes('神圣打击'), wire.divineRidersAgain);
  check('D4 resetTurnTodosForRound 清空 perRound → 选项恢复', wire.perRoundAfterReset.length === 0 && wire.divineRidersAfterReset.includes('神圣打击'), { used: wire.perRoundAfterReset, riders: wire.divineRidersAfterReset });
  check('D5 L14 神圣打击 → 2d8', wire.divine14Dice === '2d8', wire.divine14Dice);
  check('E1 恐惧只对来源劣势', wire.frightVsSource === true && wire.frightVsOther === false, { src: wire.frightVsSource, other: wire.frightVsOther });
  check('E2 挑衅 5 尺内对非来源劣势', wire.goadNearOther === true, wire.goadNearOther);
  check('E3 挑衅 5 尺外不劣势', wire.goadFarOther === false, wire.goadFarOther);
  check('E4 挑衅对来源不劣势', wire.goadVsSource === false, wire.goadVsSource);
  check('F1 缴械 → 卸手持 + 移除账 + 地面物品', wire.disarmDrop.states.includes('disarmed') && wire.dropHeld === null && wire.dropTokens.includes('训练长剑') && !wire.dropAdded.includes('p62-sword'), { states: wire.disarmDrop.states, held: wire.dropHeld, tokens: wire.dropTokens, added: wire.dropAdded });
  check('F2 无武器 → 不挂缴械 + 无新物品 + 提示兜底', !wire.disarmEmpty.states.includes('disarmed') && wire.emptyTokenCount === wire.dropTokenCount && wire.disarmEmpty.lines.join('').includes('没有可缴械'), { states: wire.disarmEmpty.states, tokens: wire.emptyTokenCount, lines: wire.disarmEmpty.lines });
  check('G1 起身 → 消耗半速 15 + 移除倒地', wire.stand1?.ok === true && wire.stand1?.cost === 15 && wire.proneAfterStand === false, wire.stand1);
  check('G2 移动力不足 → 起身拒绝', wire.stand2?.ok === false, wire.stand2);
  check('C7 战士卡仍 5 条战技 + 散打卡含散打/神圣（无串卡）', ['缴械攻击', '恐吓攻击', '摔绊攻击', '推撞攻击', '挑衅攻击'].every(n => wire.names.includes(n)) && wire.monkNames.includes('散打技巧') && wire.monkNames.includes('神圣打击') && !wire.monkNames.includes('摔绊攻击'), wire.monkNames);

  // H 组：P2 主动通道
  check('H1 精准攻击=attack_rider 加值型且不进伤害 rider 列表', wire.precChannel === 'attack_rider' && wire.precSource === 'superiority' && wire.precInRiders === false, { ch: wire.precChannel, src: wire.precSource, inRiders: wire.precInRiders });
  check('H2 重整旗鼓=heal temp 盟友 + 卓越骰 + 魅力', wire.rallyChannel === 'heal' && wire.rallyTarget === 'ally' && wire.rallySup === true && wire.rallyMod === 'charisma', { ch: wire.rallyChannel, tgt: wire.rallyTarget, sup: wire.rallySup, mod: wire.rallyMod });
  check('H3 重整旗鼓恢复量 = 卓越骰5 + 魅力3 = 8（含魅力调整值）', wire.rallyAmount === 8 && wire.rallyAmountNoMod === 5 && (wire.rallyDetail ?? '').includes('魅力'), { amount: wire.rallyAmount, noMod: wire.rallyAmountNoMod, detail: wire.rallyDetail });
  check('H4 重整旗鼓临时生命落到盟友', wire.allyTemp === 8, wire.allyTemp);
  check('H5 格挡=parry 通道 + 敏捷调整值（L5 d8 + 敏捷2）', wire.parryChannel === 'parry' && wire.parryAbility === 'dexterity' && wire.supSides === 8 && wire.parryBonus === 2, { ch: wire.parryChannel, ab: wire.parryAbility, sides: wire.supSides, bonus: wire.parryBonus });
  check('H6 格挡产生 damage_taken 反应机会（parry 通道→减伤）', wire.parryRx?.trigger === 'damage_taken' && wire.parryRx?.name === '格挡' && wire.parryRx?.ownerId === 'p62-atk' && wire.parryChannel === 'parry', wire.parryRx);

  console.log(`\n=== ${pass} pass / ${fail} fail ===`);
  if (failures.length) console.log('FAILED: ' + failures.join(' | '));
  await browser.close();
  if (fail > 0) process.exit(1);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
