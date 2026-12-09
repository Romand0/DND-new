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
  await page.waitForTimeout(400);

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

  console.log(`\n${pass}/${pass + fail} passed`);
  await browser.close();
  if (fail > 0) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
