// E2E probe: 召唤引擎生命周期纯函数（P0）。数据级断言，不触发任何结算/写库。
// 通过 dev server 动态 import summonLifecycle.ts，覆盖 AC1/2/3/4/6/7。
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';
const QUIET = process.env.QUIET === '1' || process.argv.includes('--quiet');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; if (!QUIET) console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, extra ?? ''); }
}

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const USER = { id: 'e2e', username: 'e2e-dm', role: 'dm', isAdmin: true };
  await ctx.addInitScript((u) => {
    localStorage.setItem('auth_token', 'e2e-fake-token');
    localStorage.setItem('auth_user', JSON.stringify(u));
  }, USER);
  await ctx.route('**/api/auth/me', r => r.fulfill({ json: { user: USER } }));
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/combat', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);

  const r = await page.evaluate(async () => {
    const L = await import('/src/data/summonLifecycle.ts');
    const { flowCompiler } = await import('/src/lib/flowCompiler.ts');

    const template = {
      id: 'faerie', templateId: 'faerie', name: '林地妖精', cr: '1/4',
      strength: 8, dexterity: 16, constitution: 10, intelligence: 12, wisdom: 11, charisma: 14,
      maxHp: 7, speed: 30, ac: 13, attacks: [], traits: [],
      createdAt: 0, updatedAt: 0,
    };
    const summoner = { id: 'summoner-1', name: '法师', initiative: 15, isPc: true, dexterity: 14 };
    const bg = { size: 'medium', tokens: [{ combatantId: 'summoner-1', col: 5, row: 5 }] };
    const lookup = (id) => (id === 'faerie' ? template : null);

    const base = { combatants: [{ id: 'summoner-1', name: '法师', initiative: 15, isPc: true, dexterity: 14 }], rounds: [{ 'summoner-1': '' }], tokens: [...bg.tokens] };

    // AC1 单只 + AC7 锚点
    const one = L.instantiateSummons({
      ...base, summoner,
      plan: { templateId: 'faerie', count: 1, durationRounds: 3, concentration: true, spellId: 'sp-faerie' },
      castRound: 2, templateLookup: lookup, battleground: bg, initiativeD20: 10,
    });
    const c1 = one.created[0];

    // AC1b 多只整组
    const three = L.instantiateSummons({
      ...base, summoner,
      plan: { templateId: 'faerie', count: 3, durationRounds: 2 },
      castRound: 1, templateLookup: lookup, battleground: bg, initiativeD20: 12,
    });
    const threeGroups = new Set(three.created.map(c => c.summonGroupId));

    // AC2 到期（未到 / 到）
    const beforeDue = L.expireSummonsForRound({ combatants: one.combatants, rounds: one.rounds, tokens: one.tokens }, 4);
    const atDue = L.expireSummonsForRound({ combatants: one.combatants, rounds: one.rounds, tokens: one.tokens }, 5);

    // AC3 专注联动（只删联动且对应召唤者）
    const concRecord = {
      combatants: [
        { id: 's1', name: '召唤者甲', initiative: 10, isPc: true },
        { id: 'a', name: '妖精甲', initiative: 9, summonedBy: 's1', summonConcentrationLinked: true, summonGroupId: 'g-a' },
        { id: 'b', name: '妖精乙', initiative: 8, summonedBy: 's1', summonConcentrationLinked: false, summonGroupId: 'g-b' },
        { id: 'c', name: '妖精丙', initiative: 7, summonedBy: 's2', summonConcentrationLinked: true, summonGroupId: 'g-c' },
      ],
      rounds: [{ s1: '', a: '', b: '', c: '' }],
      tokens: [{ combatantId: 'a', col: 1, row: 1 }, { combatantId: 'b', col: 2, row: 2 }, { combatantId: 'c', col: 3, row: 3 }],
    };
    const conc = L.removeSummonsForConcentration(concRecord, 's1');

    // AC4 整组到期：three 组在 castRound=1 duration=2 → 到期 3
    const groupExpire = L.expireSummonsForRound({ combatants: three.combatants, rounds: three.rounds, tokens: three.tokens }, 3);

    // AC6 缺模板/内联
    const missing = L.instantiateSummons({
      ...base, summoner, plan: { count: 1 }, castRound: 1, templateLookup: lookup, battleground: bg,
    });

    // 内联 statblock 兜底
    const inline = L.instantiateSummons({
      ...base, summoner,
      plan: { count: 1, statBlock: { name: '秘法之剑', ac: 17, maxHp: 20, speed: 0, dexterity: 12 } },
      castRound: 1, templateLookup: lookup, battleground: bg, initiativeD20: 8,
    });

    // 手动遣散 / 组移除
    const dismiss = L.dismissSummon({ combatants: three.combatants, rounds: three.rounds, tokens: three.tokens }, three.created[0].id);
    const groupId = three.created[0].summonGroupId;
    const groupRemove = L.removeSummonGroup({ combatants: three.combatants, rounds: three.rounds, tokens: three.tokens }, groupId);

    const roundKeysAdded = one.rounds.every(round => Object.prototype.hasOwnProperty.call(round, c1.id));

    // P1：编译器 summon 分支
    const ctxBase = {
      casterId: 'summoner-1',
      targets: ['summoner-1'],
      results: new Map(),
      stateSnapshot: {},
      log: [],
      combatants: { 'summoner-1': summoner },
      spellId: 'sp-compile',
    };
    const summonNode = {
      id: 'n1', type: 'apply_effect',
      config: { effectType: 'summon', summonTemplateId: 'faerie', summonCount: 2, summonDuration: 3, summonConcentration: 'true', summonController: 'dm', summonFaction: 'enemy' },
    };
    const compiled = await flowCompiler.executeNode(summonNode, { ...ctxBase, results: new Map(), log: [] });
    const compiledOut = compiled.output;

    const missingNode = { id: 'n2', type: 'apply_effect', config: { effectType: 'summon' } };
    const compiledMissing = await flowCompiler.executeNode(missingNode, { ...ctxBase, results: new Map(), log: [] });

    // P3：store 级落账（到期整组移除 / 专注联动 / 单个遣散）
    const { default: combatStore } = await import('/src/data/combatStore.ts');
    const { default: battlegroundStore } = await import('/src/data/battlegroundStore.ts');
    const setupSummonRecord = (linked) => {
      const rec = combatStore.create('P3', [
        { name: '召唤者', initiative: 15, isPc: true },
        { name: '妖精A', initiative: 10 },
        { name: '妖精B', initiative: 9 },
      ]);
      const freshRec = combatStore.get(rec.id);
      const [summoner, sA, sB] = freshRec.combatants;
      combatStore.update(rec.id, {
        combatants: [
          { ...summoner },
          { ...sA, summonedBy: summoner.id, summonConcentrationLinked: linked, summonGroupId: 'gp3', summonExpiresRound: 3 },
          { ...sB, summonedBy: summoner.id, summonConcentrationLinked: linked, summonGroupId: 'gp3', summonExpiresRound: 3 },
        ],
        rounds: [{ [summoner.id]: '', [sA.id]: '', [sB.id]: '' }],
        updatedAt: Date.now(),
      });
      battlegroundStore.getOrCreate(rec.id);
      battlegroundStore.setTokens(rec.id, [
        { combatantId: summoner.id, col: 1, row: 1 },
        { combatantId: sA.id, col: 2, row: 2 },
        { combatantId: sB.id, col: 3, row: 3 },
      ]);
      return { id: rec.id, summonerId: summoner.id, sA: sA.id, sB: sB.id };
    };

    const eRec = setupSummonRecord(true);
    const expiredCount = combatStore.expireSummons(eRec.id, 3);
    const afterExpire = combatStore.get(eRec.id);
    const eTokens = battlegroundStore.get(eRec.id)?.tokens ?? [];

    const pRec = setupSummonRecord(true);
    const purgedCount = combatStore.purgeSummonsBySummoner(pRec.id, pRec.summonerId);
    const afterPurge = combatStore.get(pRec.id);

    const dRec = setupSummonRecord(false);
    const dismissed = combatStore.dismissSummonCombatant(dRec.id, dRec.sA);
    const afterDismiss = combatStore.get(dRec.id);
    const dTokens = battlegroundStore.get(dRec.id)?.tokens ?? [];

    return {
      c1: { summonedBy: c1.summonedBy, spawnExpires: c1.summonExpiresRound, started: c1.summonStartedRound, group: c1.summonGroupId, conc: c1.summonConcentrationLinked, controller: c1.controller, faction: c1.faction, spellId: c1.summonSpellId },
      oneCount: one.created.length,
      oneCombatants: one.combatants.length,
      oneTokens: one.tokens.length,
      roundKeysAdded,
      threeCount: three.created.length,
      threeGroups: threeGroups.size,
      threeTokens: three.tokens.length,
      beforeDue: beforeDue.removedIds.length,
      atDue: atDue.removedIds.length,
      atDueCombatants: atDue.combatants.length,
      atDueRoundsHasKey: atDue.rounds.some(r => Object.prototype.hasOwnProperty.call(r, c1.id)),
      atDueTokens: (atDue.tokens ?? []).length,
      concRemoved: conc.removedIds.sort(),
      concCombatants: conc.combatants.map(c => c.id).sort(),
      concTokens: (conc.tokens ?? []).map(t => t.combatantId).sort(),
      groupExpireRemoved: groupExpire.removedIds.length,
      missingCreated: missing.created.length,
      missingWarnings: missing.warnings.length,
      inlineCreated: inline.created.length,
      inlineName: inline.created[0]?.name,
      dismissRemoved: dismiss.removedIds.length,
      groupRemoveRemoved: groupRemove.removedIds.length,
      compileStatus: compiled.status,
      compileEffectType: compiledOut?.effectType,
      compilePlan: compiledOut?.results?.[0]?.summon ?? null,
      compileCount2: compiledOut?.results?.[0]?.summon?.count,
      compileConcTrue: compiledOut?.results?.[0]?.summon?.concentration,
      compileSpellId: compiledOut?.results?.[0]?.summon?.spellId,
      compileMissingStatus: compiledMissing.status,
      compileMissingError: compiledMissing.output?.error,
      p3ExpiredCount: expiredCount,
      p3ExpireCombatants: afterExpire ? afterExpire.combatants.length : -1,
      p3ExpireRoundsHasSummonKey: afterExpire ? afterExpire.rounds.some(r => Object.prototype.hasOwnProperty.call(r, eRec.sA) || Object.prototype.hasOwnProperty.call(r, eRec.sB)) : true,
      p3ExpireTokens: eTokens.length,
      p3PurgedCount: purgedCount,
      p3PurgeCombatants: afterPurge ? afterPurge.combatants.length : -1,
      p3Dismissed: dismissed,
      p3DismissCombatants: afterDismiss ? afterDismiss.combatants.length : -1,
      p3DismissTokens: dTokens.length,
    };
  });

  // AC1
  check('AC1 单只召唤创建', r.oneCount === 1, r.oneCount);
  check('AC1 参战者数 +1', r.oneCombatants === 2, r.oneCombatants);
  check('AC1 summonedBy 正确', r.c1.summonedBy === 'summoner-1', r.c1.summonedBy);
  check('AC1 组 id 已分配', typeof r.c1.group === 'string' && r.c1.group.startsWith('summon-'), r.c1.group);
  check('AC1 summonSpellId 透传', r.c1.spellId === 'sp-faerie', r.c1.spellId);
  check('AC1 controller 派生=player', r.c1.controller === 'player', r.c1.controller);
  check('AC1 faction 派生=ally', r.c1.faction === 'ally', r.c1.faction);
  check('AC1 专注联动标记', r.c1.conc === true, r.c1.conc);
  check('AC1 落位 token +1', r.oneTokens === 2, r.oneTokens);
  check('AC1 rounds 键已追加', r.roundKeysAdded === true, r.roundKeysAdded);
  // AC7 锚点
  check('AC7 summonStartedRound=施法轮', r.c1.started === 2, r.c1.started);
  check('AC7 summonExpiresRound=施法轮+时长', r.c1.spawnExpires === 5, r.c1.spawnExpires);

  // AC1b
  check('AC1b 多只数量=3', r.threeCount === 3, r.threeCount);
  check('AC1b 整组共享 groupId', r.threeGroups === 1, r.threeGroups);
  check('AC1b 落位 token +3 且不重叠', r.threeTokens === 4, r.threeTokens);

  // AC2
  check('AC2 到期前不移除', r.beforeDue === 0, r.beforeDue);
  check('AC2 到期移除该召唤', r.atDue === 1, r.atDue);
  check('AC2 到期后参战者回落', r.atDueCombatants === 1, r.atDueCombatants);
  check('AC2 到期清 rounds 键', r.atDueRoundsHasKey === false, r.atDueRoundsHasKey);
  check('AC2 到期移除 token', r.atDueTokens === 1, r.atDueTokens);

  // AC3
  check('AC3 仅移除联动且同召唤者的召唤', JSON.stringify(r.concRemoved) === JSON.stringify(['a']), r.concRemoved);
  check('AC3 非联动/他人召唤保留', JSON.stringify(r.concCombatants) === JSON.stringify(['b', 'c', 's1']), r.concCombatants);
  check('AC3 联动移除清 token', JSON.stringify(r.concTokens) === JSON.stringify(['b', 'c']), r.concTokens);

  // AC4
  check('AC4 整组到期全移除=3', r.groupExpireRemoved === 3, r.groupExpireRemoved);

  // AC6
  check('AC6 缺模板不造兵', r.missingCreated === 0, r.missingCreated);
  check('AC6 缺模板有警告', r.missingWarnings >= 1, r.missingWarnings);

  // 内联兜底
  check('内联 statblock 造兵成功', r.inlineCreated === 1, r.inlineCreated);
  check('内联 statblock 名称正确', r.inlineName === '秘法之剑', r.inlineName);

  // 手动遣散 / 组移除
  check('dismissSummon 单只移除', r.dismissRemoved === 1, r.dismissRemoved);
  check('removeSummonGroup 整组移除=3', r.groupRemoveRemoved === 3, r.groupRemoveRemoved);

  // P1 编译器
  check('P1 编译器 summon success', r.compileStatus === 'success', r.compileStatus);
  check('P1 编译器 output.effectType=summon', r.compileEffectType === 'summon', r.compileEffectType);
  check('P1 编译器数量透传=2', r.compileCount2 === 2, r.compileCount2);
  check('P1 编译器 concentration 字符串归一=true', r.compileConcTrue === true, r.compileConcTrue);
  check('P1 编译器 spellId 透传', r.compileSpellId === 'sp-compile', r.compileSpellId);
  check('P1 缺模板编译 failure', r.compileMissingStatus === 'failure', r.compileMissingStatus);
  check('P1 缺模板错误提示', typeof r.compileMissingError === 'string' && r.compileMissingError.includes('模板'), r.compileMissingError);

  // P3 store 级落账
  check('P3 expireSummons 整组移除=2', r.p3ExpiredCount === 2, r.p3ExpiredCount);
  check('P3 expireSummons 后仅剩召唤者', r.p3ExpireCombatants === 1, r.p3ExpireCombatants);
  check('P3 expireSummons 清 rounds 键', r.p3ExpireRoundsHasSummonKey === false, r.p3ExpireRoundsHasSummonKey);
  check('P3 expireSummons 清 token', r.p3ExpireTokens === 1, r.p3ExpireTokens);
  check('P3 purgeSummons 专注联动移除=2', r.p3PurgedCount === 2, r.p3PurgedCount);
  check('P3 purgeSummons 后仅剩召唤者', r.p3PurgeCombatants === 1, r.p3PurgeCombatants);
  check('P3 dismissSummon 单个遣散=true', r.p3Dismissed === true, r.p3Dismissed);
  check('P3 dismissSummon 后剩 2 个', r.p3DismissCombatants === 2, r.p3DismissCombatants);
  check('P3 dismissSummon 清 token', r.p3DismissTokens === 2, r.p3DismissTokens);

  await browser.close();
  console.log(`\n=== ${pass} passed, ${fail} failed ===`);
  if (fail > 0) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
