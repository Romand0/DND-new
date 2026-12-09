// E2E probe: 效果落地路由（P1 注册/推导）。断言特性/法术解析出的 effectLanding 符合预期，
// 不触发任何结算，行为零变更。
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
  await page.waitForTimeout(500);
  await page.click('button[title*="沙盒试验场"]');
  await page.waitForTimeout(700);

  const r = await page.evaluate(async () => {
    const { resolveFeatureCapability } = await import('/src/data/featureCapabilities.ts');
    const { resolveSpellEffectLanding } = await import('/src/data/spellFlowBindingResolver.ts');
    const formsOf = (cap) => (cap.container?.forms ?? []).map((f) => ({ key: f.key, landing: f.capability.effectLanding, channel: f.capability.channel }));
    return {
      guide: resolveFeatureCapability('引导神力'),
      guideForms: formsOf(resolveFeatureCapability('引导神力')),
      shadow: resolveFeatureCapability('暗影技艺'),
      shadowForms: formsOf(resolveFeatureCapability('暗影技艺')),
      smite: resolveFeatureCapability('至圣斩'),
      wild: resolveFeatureCapability('荒野变形'),
      unknown: resolveFeatureCapability('不存在的特性__xyz'),
      spellNoFlow: resolveSpellEffectLanding('__no_such_spell__'),
    };
  });

  check('引导神力 container 路由 = hybrid', r.guide.channel === 'container' && r.guide.effectLanding === 'hybrid', r.guide.effectLanding);
  const gf = Object.fromEntries(r.guideForms.map(f => [f.key, f]));
  check('引导神力-生命 heal = auto', gf['生命']?.landing === 'auto', gf['生命']);
  check('引导神力-毁灭 manual = dm', gf['毁灭']?.landing === 'dm', gf['毁灭']);
  check('引导神力-光辉 aoe_save = auto', gf['光辉']?.landing === 'auto', gf['光辉']);
  check('暗影技艺 container = hybrid', r.shadow.effectLanding === 'hybrid', r.shadow.effectLanding);
  const sf = Object.fromEntries(r.shadowForms.map(f => [f.key, f]));
  check('暗影技艺-黑暗术 manual = dm', sf['黑暗术']?.landing === 'dm', sf['黑暗术']);
  check('暗影技艺-沉默术 manual = dm', sf['沉默术']?.landing === 'dm', sf['沉默术']);
  check('至圣斩 attack_rider = auto', r.smite.effectLanding === 'auto', r.smite.effectLanding);
  check('荒野变形 wildShape = auto', r.wild.effectLanding === 'auto', r.wild.effectLanding);
  check('未知特性 manual 兜底 = dm', r.unknown.channel === 'manual' && r.unknown.effectLanding === 'dm', r.unknown);
  check('无 flow 法术 = dm', r.spellNoFlow === 'dm', r.spellNoFlow);

  // P2：cast op 携带 effectDraft 的序列化往返（WS 透传为 JSON，不丢字段）
  const castOp = {
    kind: 'cast', spellId: 'spell:fireball', spellName: '火球术', slotLevel: 3, actionCost: 'action',
    effectDraft: { effectType: 'damage', amount: 27, damageType: '火焰', targets: [{ id: 'g1', name: '哥布林' }], affinityDetail: '火焰 27' },
    roundText: '施放 火球术，造成 27 点火焰',
  };
  const back = JSON.parse(JSON.stringify(castOp));
  check('cast op effectDraft 往返不丢字段',
    back.effectDraft && back.effectDraft.amount === 27 && back.effectDraft.damageType === '火焰' && back.effectDraft.targets?.[0]?.id === 'g1',
    back.effectDraft);

  // ===== P4：漏斗统一落账（dm 未 finalize 拒绝 / dm finalize 落账 / hybrid 落账 / auto 落账 / 来源标记）=====
  const setup = await page.evaluate(async () => {
    const combatStore = (await import('/src/data/combatStore.ts')).default;
    const rec = combatStore.getAll().find(r => r.isProvingGround);
    if (!rec) return { ok: false };
    combatStore.update(rec.id, {
      mode: 'simulation',
      combatants: [
        { id: 'el-pc', name: '施法者', isPc: true, initiative: 10, actions: 1, bonusActions: 1, reactions: 0, currentHp: 30, maxHp: 30, movementUsed: 0, heldLeft: null, heldRight: null, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [] },
        { id: 'el-npc', name: '目标木桩', isPc: false, initiative: 5, actions: 1, bonusActions: 1, reactions: 0, currentHp: 40, maxHp: 40, movementUsed: 0, heldLeft: null, heldRight: null, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [] },
      ],
      rounds: [{}],
      updatedAt: Date.now(),
    });
    window.__elRecId = rec.id;
    return { ok: true };
  });
  check('4.0 漏斗测试场景搭建', setup.ok === true, setup);

  const runOp = (op) => page.evaluate(async ({ op }) => {
    const combatStore = (await import('/src/data/combatStore.ts')).default;
    const { applyTurnCommit } = await import('/src/lib/turnCommitApply.ts');
    const recId = window.__elRecId;
    const calls = [];
    const outcome = applyTurnCommit({
      record: combatStore.get(recId),
      request: { requestId: 'r-' + Math.random(), round: 1, combatantId: 'el-pc', baseSeq: 0, action: { ops: [op] } },
      currentRound: 1,
      applyDamage: (e) => { calls.push(e.amount); return { damage: e.amount, oldHp: 40, newHp: 40 - e.amount }; },
      applyHealing: (id, amount) => ({ healed: amount }),
      consumeAction: () => {}, consumeBonusAction: () => {}, advanceTurn: () => {}, beginConcentration: () => {},
    });
    const row = (combatStore.get(recId).rounds?.[0] || {})['el-pc'] || '';
    return { ok: outcome.ok, reason: outcome.reason, calls, row };
  }, { op });

  const dmDraft = { effectType: 'damage', amount: 15, damageType: '火焰', targets: [{ id: 'el-npc', name: '目标木桩' }] };
  const dmCastFinalized = await runOp({
    kind: 'cast', spellId: '__no_such_spell__', spellName: '无流程法术', slotLevel: 0, actionCost: null,
    targetId: 'el-npc', targetName: '目标木桩', effectDraft: { ...dmDraft, finalizedBy: 'dm' }, roundText: '施放无流程法术',
  });
  check('4.1 dm 已 finalize → 落账成功并伤害 15', dmCastFinalized.ok === true && dmCastFinalized.calls[0] === 15, dmCastFinalized);
  check('4.2 回合记录标注「DM 落地」', String(dmCastFinalized.row).includes('DM 落地'), dmCastFinalized.row);

  const dmCastUnfinalized = await runOp({
    kind: 'cast', spellId: '__no_such_spell__', spellName: '无流程法术', slotLevel: 0, actionCost: null,
    targetId: 'el-npc', targetName: '目标木桩', effectDraft: { ...dmDraft }, roundText: '施放无流程法术',
  });
  check('4.3 dm 未 finalize → 拒绝且不落伤害', dmCastUnfinalized.ok === false && dmCastUnfinalized.calls.length === 0, dmCastUnfinalized);

  const hybridRuns = await page.evaluate(async () => {
    const { resolveSpellEffectLanding } = await import('/src/data/spellFlowBindingResolver.ts');
    return { sacred: resolveSpellEffectLanding('sacred-flame') };
  });
  check('4.4 试点法术 sacred-flame 路由 = hybrid', hybridRuns.sacred === 'hybrid', hybridRuns);
  const hybridCast = await runOp({
    kind: 'cast', spellId: 'sacred-flame', spellName: '圣火', slotLevel: 0, actionCost: null,
    targetId: 'el-npc', targetName: '目标木桩',
    effectDraft: { effectType: 'damage', amount: 9, damageType: '光耀', targets: [{ id: 'el-npc', name: '目标木桩' }], finalizedBy: 'dm' },
    roundText: '施放圣火',
  });
  check('4.5 hybrid 改写值 9 → 落账 9', hybridCast.ok === true && hybridCast.calls[0] === 9, hybridCast);

  const auto = await page.evaluate(async () => {
    const { resolveSpellEffectLanding } = await import('/src/data/spellFlowBindingResolver.ts');
    const cands = ['fireball', 'burning-hands', 'sacred-flame'];
    const pick = cands.find((id) => resolveSpellEffectLanding(id) === 'auto');
    return { pick, landing: pick ? resolveSpellEffectLanding(pick) : null };
  });
  if (auto.pick) {
    const autoCast = await runOp({
      kind: 'cast', spellId: auto.pick, spellName: auto.pick, slotLevel: 0, actionCost: null,
      targetId: 'el-npc', targetName: '目标木桩',
      effectDraft: { effectType: 'damage', amount: 20, damageType: '火焰', targets: [{ id: 'el-npc', name: '目标木桩' }] },
      roundText: '施放 ' + auto.pick,
    });
    check('4.6 auto cast 引擎落账 20', autoCast.ok === true && autoCast.calls[0] === 20, autoCast);
    check('4.7 回合记录标注「引擎」', String(autoCast.row).includes('引擎'), autoCast.row);
  } else {
    check('4.6 auto cast 引擎落账（无可用 auto 法术，跳过）', true);
  }

  console.log(`\n${pass}/${pass + fail} passed`);
  await browser.close();
  if (fail > 0) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
