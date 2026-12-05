// battle-master P3-P6 数据级探针：诡诈 pending 优势 / 突刺 reach / 横扫 rider+副目标入账 /
// 灵巧步法 AC 加值 / 玩家端 rider 选项 / P6 反应机会广播。
// 只做数据级断言，UI 交互链保留人工验收。
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';

let pass = 0, fail = 0;
const QUIET = process.env.QUIET === '1';
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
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

  await page.evaluate(async () => {
    const { characterStore } = await import('/src/data/characterStore.ts');
    const combatStore = (await import('/src/data/combatStore.ts')).default;
    const battlegroundStore = (await import('/src/data/battlegroundStore.ts')).default;
    for (const c of characterStore.getAll().filter(c => c.name.startsWith('BM探针'))) {
      characterStore.delete(c.id);
    }
    characterStore.add({
      name: 'BM探针·战斗大师', level: 5, experience: 6500, proficiencyBonus: 3,
      profession: { class: '战士', subclass: 'battle_master' },
      abilities: {
        strength: { score: 16, modifier: 3 }, dexterity: { score: 14, modifier: 2 },
        constitution: { score: 14, modifier: 2 }, intelligence: { score: 10, modifier: 0 },
        wisdom: { score: 10, modifier: 0 }, charisma: { score: 10, modifier: 0 },
      },
      features: [],
    });
    const card = characterStore.getAll().find(c => c.name === 'BM探针·战斗大师');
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
    const picked = ['诡诈攻击', '突刺攻击', '横扫攻击', '灵巧步法']
      .map(name => group.members.find(m => m.name === name)).filter(Boolean);
    characterStore.update(card.id, { features: [...containers, ...picked.map(createSystemMemberFeature)] });
    const rec = combatStore.getAll().find(r => r.isProvingGround);
    combatStore.update(rec.id, {
      mode: 'simulation',
      resourceConsumption: true,
      featureUses: {},
      combatants: [
        { id: 'bm-atk', name: '战技武者', isPc: true, characterId: card.id, character: null, initiative: 10, actions: 1, bonusActions: 1, currentHp: 30, maxHp: 30, movementUsed: 0, heldLeft: null, heldRight: null, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [], pendingReactions: [], reactionUsed: false },
        { id: 'bm-tgt', name: '主目标', isPc: false, initiative: 6, actions: 1, bonusActions: 1, currentHp: 20, maxHp: 20, movementUsed: 0, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [], pendingReactions: [], reactionUsed: false },
        { id: 'bm-sec', name: '副目标', isPc: false, initiative: 5, actions: 1, bonusActions: 1, currentHp: 20, maxHp: 20, movementUsed: 0, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [], pendingReactions: [], reactionUsed: false },
      ],
      rounds: [{ 'bm-atk': '', 'bm-tgt': '', 'bm-sec': '' }, { 'bm-atk': '', 'bm-tgt': '', 'bm-sec': '' }],
      updatedAt: Date.now(),
    });
    battlegroundStore.getOrCreate(rec.id);
    battlegroundStore.setTokens(rec.id, [
      { combatantId: 'bm-atk', col: 2, row: 2 },
      { combatantId: 'bm-tgt', col: 3, row: 2 },
      { combatantId: 'bm-sec', col: 3, row: 3 },
    ]);
  });
  await page.reload();
  await page.waitForTimeout(1200);

  const r = await page.evaluate(async () => {
    const { characterStore } = await import('/src/data/characterStore.ts');
    const combatStore = (await import('/src/data/combatStore.ts')).default;
    const { getStatusAcBonus, computeCombatantAc } = await import('/src/data/combatStore.ts');
    const { resolveFeatureCapability } = await import('/src/data/featureCapabilities.ts');
    const { executeFeatureChannel } = await import('/src/data/featureChannelRunner.ts');
    const { getAttackRiders, getAttackRidersForPlayer, applyAttackRiders } = await import('/src/data/attackRiders.ts');
    const { superiorityDamage } = await import('/src/data/battleMaster.ts');
    const { globalStatusManager } = await import('/src/data/statusManager.ts');
    const { buildCombatDelta } = await import('/src/hooks/combat/useCombatBroadcast.ts');
    const { applyTurnCommit } = await import('/src/lib/turnCommitApply.ts');
    const card = characterStore.getAll().find(c => c.name === 'BM探针·战斗大师');
    const rec0 = combatStore.getAll().find(r => r.isProvingGround);

    // ---- A. 能力注册 ----
    const capPierce = resolveFeatureCapability('突刺攻击');
    const capTrick = resolveFeatureCapability('诡诈攻击');
    const capSweep = resolveFeatureCapability('横扫攻击');
    const capEvasive = resolveFeatureCapability('灵巧步法');

    // ---- B. 诡诈：写自身针对主目标的 pending 优势 ----
    let trick = { note: null, match: 0 };
    {
      const atk = combatStore.get(rec0.id).combatants.find(c => c.id === 'bm-atk');
      const res = executeFeatureChannel(combatStore.get(rec0.id), atk, '诡诈攻击', 0, { targetId: 'bm-tgt' });
      trick.note = res.note;
      const after = combatStore.get(rec0.id).combatants.find(c => c.id === 'bm-atk');
      trick.match = (after.pendingAdvantageSources ?? []).filter(s => s.reason === '诡诈攻击' && s.targetId === 'bm-tgt').length;
    }

    // ---- C. 灵巧步法：卓越骰骰值转 AC 加值 ----
    let evasive = { bonus: 0, acDelta: 0 };
    {
      globalStatusManager.getActiveStatuses('bm-atk', 'combat').forEach(i => globalStatusManager.declareEnd(i.instanceId));
      const before = getStatusAcBonus('bm-atk');
      const atk = combatStore.get(rec0.id).combatants.find(c => c.id === 'bm-atk');
      const res = executeFeatureChannel(combatStore.get(rec0.id), atk, '灵巧步法', 0, { rolledDice: 6 });
      const fresh = combatStore.get(rec0.id).combatants.find(c => c.id === 'bm-atk');
      evasive.bonus = getStatusAcBonus('bm-atk');
      const acNoStatus = computeCombatantAc({ ...fresh, pendingAdvantageSources: [] }, card, null);
      evasive.acDelta = evasive.bonus - before;
      evasive.acWithStatus = acNoStatus;
      evasive.note = res.note;
      // 清理，避免污染后续
      globalStatusManager.getActiveStatuses('bm-atk', 'combat').forEach(i => globalStatusManager.declareEnd(i.instanceId));
    }

    // ---- D. 横扫 rider 选项（DM 构建 + 玩家投影） ----
    let sweep = { dm: null, player: null, expectDice: superiorityDamage(card).dice };
    {
      const atk = combatStore.get(rec0.id).combatants.find(c => c.id === 'bm-atk');
      const dmRiders = getAttackRiders(combatStore.get(rec0.id), atk);
      const dmSweep = dmRiders.find(x => x.featureName === '横扫攻击');
      sweep.dm = dmSweep?.sweep ?? null;
      const playerRiders = getAttackRidersForPlayer(card, [
        { name: '横扫攻击', description: '', activation: 'free', resource: 'pool', poolKey: 'feature:卓越战技', poolLeft: 4, poolMax: 4, cost: 1 },
      ]);
      sweep.player = playerRiders.find(x => x.featureName === '横扫攻击')?.sweep ?? null;
    }

    // ---- E. 横扫命中记行 + 池扣 ----
    let sweepApply = { line: '', poolDelta: 0 };
    {
      combatStore.update(rec0.id, { featureUses: {} });
      const atk = combatStore.get(rec0.id).combatants.find(c => c.id === 'bm-atk');
      const tgt = combatStore.get(rec0.id).combatants.find(c => c.id === 'bm-tgt');
      const lines = applyAttackRiders(combatStore.get(rec0.id), atk, tgt, [
        { featureName: '横扫攻击', secondaryTargetId: 'bm-sec', secondaryDamage: 4, secondaryDamageType: '挥砍' },
      ], 0, { targetAlive: true });
      sweepApply.line = lines.join(' | ');
      sweepApply.poolDelta = combatStore.get(rec0.id).featureUses?.['bm-atk']?.['feature:卓越战技'] ?? 0;
    }

    // ---- F. turnCommitApply：副目标独立入账 ----
    let commit = { calls: [], ok: false };
    {
      combatStore.update(rec0.id, { featureUses: {} });
      const record = combatStore.get(rec0.id);
      const calls = [];
      const res = applyTurnCommit({
        record,
        request: {
          combatantId: 'bm-atk', round: 0,
          action: { ops: [{
            kind: 'attack', targetId: 'bm-tgt', targetName: '主目标', hit: true,
            damage: { amount: 5, type: '挥砍' }, weaponName: '长剑', roundText: '攻击主目标',
            riders: [{ featureName: '横扫攻击', secondaryTargetId: 'bm-sec', secondaryDamage: 4, secondaryDamageType: '挥砍' }],
          }] },
        },
        currentRound: 0,
        applyDamage: (n) => { calls.push({ targetId: n.targetId, amount: n.amount, damageType: n.damageType }); return { damage: n.amount, oldHp: 20, newHp: 20 - n.amount }; },
        consumeAction: () => {}, consumeBonusAction: () => {},
        advanceTurn: () => {}, beginConcentration: () => {},
      });
      commit.ok = res.ok === true;
      commit.calls = calls;
    }

    // ---- G. P6 反应机会广播 ----
    let broadcast = { rosterCount: 0, consumedFiltered: 0 };
    {
      combatStore.update(rec0.id, {
        combatants: combatStore.get(rec0.id).combatants.map(c =>
          c.id === 'bm-atk'
            ? { ...c, pendingReactions: [
                { id: 'rx-1', ownerId: 'bm-atk', definitionId: 'builtin:opportunity_attack', trigger: 'move_leave_reach', round: 0, consumed: false },
                { id: 'rx-2', ownerId: 'bm-atk', definitionId: 'builtin:opportunity_attack', trigger: 'move_leave_reach', round: 0, consumed: true },
              ] }
            : c),
      });
      const delta = buildCombatDelta(combatStore.get(rec0.id));
      const entry = delta.roster.find(x => x.id === 'bm-atk');
      broadcast.rosterCount = entry?.pendingReactions?.length ?? -1;
      broadcast.consumedFiltered = (entry?.pendingReactions ?? []).every(p => p.consumed === false) ? 1 : 0;
    }

    return { capPierce, capTrick, capSweep, capEvasive, trick, evasive, sweep, sweepApply, commit, broadcast };
  });

  check('A1 突刺 reachBonus=5', r.capPierce.channel === 'attack_rider' && r.capPierce.attackRider?.reachBonus === 5, r.capPierce.attackRider?.reachBonus);
  check('A2 诡诈 selfAdvantageOnUse 5尺', r.capTrick.attackRider?.selfAdvantageOnUse?.rangeFeet === 5, r.capTrick.attackRider?.selfAdvantageOnUse);
  check('A3 横扫 sweep 5尺', r.capSweep.attackRider?.sweep?.rangeFeet === 5, r.capSweep.attackRider?.sweep);
  check('A4 灵巧 status.acFromDie', r.capEvasive.status?.acFromDie === true, r.capEvasive.status);
  check('B1 诡诈发动写入自身 pending 优势', r.trick.match === 1, r.trick);
  check('C1 灵巧卓越骰 6 → 状态 AC +6', r.evasive.bonus === 6 && r.evasive.acDelta === 6, r.evasive);
  check('D1 DM 横扫 rider 骰面随等级', r.sweep.dm && r.sweep.dm.dice === r.sweep.expectDice, r.sweep);
  check('D2 玩家横扫 rider 含 sweep', r.sweep.player && r.sweep.player.rangeFeet === 5 && r.sweep.player.dice === r.sweep.expectDice, r.sweep);
  check('E1 横扫记行含副目标伤害', /副目标.*4 点挥砍伤害/.test(r.sweepApply.line), r.sweepApply);
  check('E2 横扫扣 1 卓越骰', r.sweepApply.poolDelta === 1, r.sweepApply.poolDelta);
  check('F1 玩家提交 attack op 入账成功', r.commit.ok === true, r.commit);
  check('F2 副目标独立 applyDamage 4 挥砍', r.commit.calls.some(c => c.targetId === 'bm-sec' && c.amount === 4 && c.damageType === '挥砍'), r.commit.calls);
  check('G1 roster 广播未决反应机会', r.broadcast.rosterCount === 1, r.broadcast);
  check('G2 已消费机会被过滤', r.broadcast.consumedFiltered === 1, r.broadcast);

  await browser.close();
  console.log(`\n=== battle-master-forms: ${pass} pass / ${fail} fail ===`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
