// P1 探针：战斗外施法成本引擎（客户端/服务端同口径 + 扣费纯函数）
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';
const QUIET = process.env.QUIET === '1' || process.argv.includes('--quiet');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; if (!QUIET) console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, extra === undefined ? '' : JSON.stringify(extra)); }
}

const USER = { id: 'e2e', username: 'e2e-dm', role: 'dm', isAdmin: true };

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addInitScript((u) => {
    localStorage.setItem('auth_token', 'e2e-fake-token');
    localStorage.setItem('auth_user', JSON.stringify(u));
  }, USER);
  await ctx.route('**/api/auth/me', r => r.fulfill({ json: { user: USER } }));

  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });

  const result = await page.evaluate(async () => {
    const client = await import('/src/lib/outOfCombatCast.ts');
    const server = await import('/functions/api/table/_spellCost.ts');
    const settle = await import('/functions/api/table/_spellSettle.ts');

    const scroll = { childId: 'scroll-1', name: '火球术卷轴', category: '卷轴', scrollSpellId: 'spell-fireball', scrollSpellName: '火球术', scrollSpellLevel: 3, quantity: 1 };
    const batWool = { childId: 'mat-bat', name: '蝙蝠毛', category: '法术材料', materialKey: '蝙蝠毛', materialName: '蝙蝠毛', quantity: 3 };
    const pouch = { childId: 'pouch-1', name: '材料包', category: '法器', subtype: '材料袋', quantity: 1 };
    const focus = { childId: 'focus-1', name: '奥术法器', category: '法器', subtype: '奥术法器', quantity: 1 };
    const diamond = { childId: 'gem-1', name: '钻石', category: '法术材料', materialKey: '钻石', materialName: '钻石', materialCostGp: 150, materialConsumed: true, quantity: 1 };
    const lowDiamond = { ...diamond, childId: 'gem-low', materialCostGp: 50 };

    const makeChar = (over = {}) => ({
      id: 'ch-spell', name: '施法探针', level: 5,
      profession: { class: '法师' }, class: '法师',
      spells: {
        cantrips: ['火焰箭'], custom: ['火球术', '仪式召唤', '钻石法术', '硫磺法术'],
        spellSlots: { level1: { max: 4, used: 1 }, level3: { max: 2, used: 0 } },
      },
      equipment: [scroll, batWool, pouch, focus],
      ...over,
    });

    const fireball = { id: 'spell-fireball', name: '火球术', level: 3, castingTime: '1 动作', range: '150 尺', duration: '瞬时', concentration: false, components: { verbal: true, somatic: true, material: true }, materials: [{ name: '蝙蝠毛', consumed: false }] };
    const ritual = { id: 'ritual-1', name: '仪式召唤', level: 1, castingTime: '1 分钟', range: '10 尺', duration: '1 小时', ritual: true, components: { verbal: true, somatic: true, material: true }, materialInfo: '一小块羊毛' };
    const diamondSpell = { id: 'diamond-1', name: '钻石法术', level: 1, components: { material: true }, materialInfo: '价值 100 gp 的钻石作为耗材' };
    const sulfurSpell = { id: 'sulfur-1', name: '硫磺法术', level: 1, components: { material: true }, materialInfo: '一小撮硫磺' };
    const nonRitual = { id: 'non-ritual', name: '非仪式', level: 1, components: { verbal: true } };
    const unknownScrollSpell = { id: 'scroll-only', name: '卷轴专属术', level: 2, components: {} };
    const cantrip = { id: 'cantrip-fire', name: '火焰箭', level: 0, components: { somatic: true } };

    const char = makeChar();
    const quoteBoth = (label, input) => {
      const c = client.quoteOutOfCombatCast(input);
      const s = server.quoteSpellCast(input);
      return { label, c, s };
    };
    const fireSlot = quoteBoth('fire-slot', { character: char, spell: fireball, method: 'slot', slotLevel: 3 });
    const fireScroll = quoteBoth('fire-scroll', { character: char, spell: fireball, method: 'scroll', scrollChildId: 'scroll-1' });
    const unknownScroll = quoteBoth('unknown-scroll', { character: makeChar({ spells: { cantrips: [], custom: [], spellSlots: {} } }), spell: fireball, method: 'scroll' });
    const lowSlot = quoteBoth('low-slot', { character: char, spell: fireball, method: 'slot', slotLevel: 1 });
    const emptySlot = quoteBoth('empty-slot', { character: char, spell: fireball, method: 'slot', slotLevel: 2 });
    const unknown = quoteBoth('unknown', { character: char, spell: unknownScrollSpell, method: 'slot', slotLevel: 2 });
    const ritualQuote = quoteBoth('ritual', { character: char, spell: ritual, method: 'ritual' });
    const nonRitualQuote = quoteBoth('non-ritual', { character: char, spell: nonRitual, method: 'ritual' });
    const cantripQuote = quoteBoth('cantrip', { character: char, spell: cantrip, method: 'slot' });
    const sulfurPouch = quoteBoth('sulfur-pouch', { character: char, spell: sulfurSpell, method: 'slot', slotLevel: 1 });
    const focusOnly = quoteBoth('sulfur-focus', { character: makeChar({ equipment: [focus] }), spell: sulfurSpell, method: 'slot', slotLevel: 1 });
    const wrongFocus = quoteBoth('sulfur-wrong-focus', { character: makeChar({ profession: { class: '牧师' }, equipment: [focus] }), spell: sulfurSpell, method: 'slot', slotLevel: 1 });
    const diamondHigh = quoteBoth('diamond-high', { character: makeChar({ equipment: [diamond] }), spell: diamondSpell, method: 'slot', slotLevel: 1 });
    const diamondLow = quoteBoth('diamond-low', { character: makeChar({ equipment: [lowDiamond] }), spell: diamondSpell, method: 'slot', slotLevel: 1 });
    const diamondMissing = quoteBoth('diamond-missing', { character: makeChar({ equipment: [] }), spell: diamondSpell, method: 'slot', slotLevel: 1 });
    const fireNoScrollNoMaterial = quoteBoth('fire-no-scroll-no-mat', { character: makeChar({ equipment: [] }), spell: fireball, method: 'slot', slotLevel: 3 });
    const fireSlotIgnoresScroll = quoteBoth('fire-slot-ignore-scroll', { character: makeChar({ equipment: [scroll] }), spell: fireball, method: 'slot', slotLevel: 3 });

    const slotCost = fireSlot.s.ok ? fireSlot.s.cost : null;
    const diamondCost = diamondHigh.s.ok ? diamondHigh.s.cost : null;
    const scrollCost = fireScroll.s.ok ? fireScroll.s.cost : null;
    const appliedSlot = slotCost ? settle.applySpellCost(makeChar(), slotCost).character : null;
    const waiveDiamond = diamondCost ? settle.applySpellCost(makeChar({ equipment: [diamond] }), diamondCost, { waiveMaterials: true }) : null;
    const consumeDiamond = diamondCost ? settle.applySpellCost(makeChar({ equipment: [diamond] }), diamondCost) : null;
    const waiveScroll = scrollCost ? settle.applySpellCost(makeChar(), scrollCost, { waiveMaterials: true }) : null;
    const summaries = {
      ritual: ritualQuote.s.ok ? settle.summarizeSpellCast(ritualQuote.s.cost) : '',
      scroll: scrollCost ? settle.summarizeSpellCast(scrollCost) : '',
      slot: slotCost ? settle.summarizeSpellCast(slotCost) : '',
    };
    const meta = client.buildSpellCastMeta(fireball);

    const parity = (pair) => JSON.stringify(pair.c) === JSON.stringify(pair.s);
    return {
      pairs: {
        fireSlot, fireScroll, unknownScroll, lowSlot, emptySlot, unknown, ritualQuote, nonRitualQuote,
        cantripQuote, sulfurPouch, focusOnly, wrongFocus, diamondHigh, diamondLow, diamondMissing,
        fireNoScrollNoMaterial, fireSlotIgnoresScroll,
      },
      parity: Object.fromEntries(Object.entries({
        fireSlot, fireScroll, unknownScroll, lowSlot, emptySlot, unknown, ritualQuote, nonRitualQuote,
        cantripQuote, sulfurPouch, focusOnly, wrongFocus, diamondHigh, diamondLow, diamondMissing,
        fireNoScrollNoMaterial, fireSlotIgnoresScroll,
      }).map(([key, pair]) => [key, parity(pair)])),
      applied: {
        slot: appliedSlot ? { used: appliedSlot.spells.spellSlots.level3.used, equipment: appliedSlot.equipment.length } : null,
        waiveDiamond: waiveDiamond ? { equipment: waiveDiamond.character.equipment.map((item) => item.childId), changes: waiveDiamond.changes } : null,
        consumeDiamond: consumeDiamond ? { equipment: consumeDiamond.character.equipment.map((item) => item.childId), changes: consumeDiamond.changes } : null,
        waiveScroll: waiveScroll ? { equipment: waiveScroll.character.equipment.map((item) => item.childId), changes: waiveScroll.changes } : null,
      },
      summaries,
      meta,
    };
  });

  const failure = (name, pair) => ({ name, c: pair.c, s: pair.s });
  check('A1 法术位施法：3 环位 0→1，材料不消耗', result.pairs.fireSlot.s.ok && result.pairs.fireSlot.s.cost.slotLevel === 3 && result.pairs.fireSlot.s.cost.slotUsedBefore === 0 && result.pairs.fireSlot.s.cost.slotUsedAfter === 1 && result.pairs.fireSlot.s.cost.consumption.length === 0, failure('fireSlot', result.pairs.fireSlot));
  check('A2 法术位施法忽略背包同法术卷轴（不误扣）', result.pairs.fireSlotIgnoresScroll.s.ok && result.pairs.fireSlotIgnoresScroll.s.cost.satisfied === false && result.pairs.fireSlotIgnoresScroll.s.cost.consumption.length === 0, failure('ignoreScroll', result.pairs.fireSlotIgnoresScroll));
  check('A3 卷轴施法：成本指向卷轴实例', result.pairs.fireScroll.s.ok && result.pairs.fireScroll.s.cost.scrollChildId === 'scroll-1' && result.pairs.fireScroll.s.cost.consumption[0].childId === 'scroll-1', failure('fireScroll', result.pairs.fireScroll));
  check('A4 未知法术可凭卷轴施放', result.pairs.unknownScroll.s.ok === true, failure('unknownScroll', result.pairs.unknownScroll));
  check('A5 环级低于法术环级拒绝', result.pairs.lowSlot.s.ok === false && result.pairs.lowSlot.s.code === 422, failure('lowSlot', result.pairs.lowSlot));
  check('A6 没有对应法术位拒绝', result.pairs.emptySlot.s.ok === false && result.pairs.emptySlot.s.code === 422, failure('emptySlot', result.pairs.emptySlot));
  check('A7 未习得且无卷轴拒绝', result.pairs.unknown.s.ok === false && result.pairs.unknown.s.code === 422, failure('unknown', result.pairs.unknown));
  check('A8 仪式施法不占法术位且提示时间', result.pairs.ritualQuote.s.ok && result.pairs.ritualQuote.s.cost.method === 'ritual' && result.pairs.ritualQuote.s.cost.slotLevel === undefined && result.pairs.ritualQuote.s.cost.warnings.some((w) => w.includes('10 分钟')), failure('ritual', result.pairs.ritualQuote));
  check('A9 无仪式标记不能仪式施法', result.pairs.nonRitualQuote.s.ok === false && result.pairs.nonRitualQuote.s.code === 422, failure('nonRitual', result.pairs.nonRitualQuote));
  check('A10 戏法不占法术位', result.pairs.cantripQuote.s.ok && result.pairs.cantripQuote.s.cost.slotLevel === undefined && result.pairs.cantripQuote.s.cost.satisfied, failure('cantrip', result.pairs.cantripQuote));
  check('A11 材料包替代普通材料', result.pairs.sulfurPouch.s.ok && result.pairs.sulfurPouch.s.cost.satisfied && result.pairs.sulfurPouch.s.cost.materials[0].status === 'pouch', failure('pouch', result.pairs.sulfurPouch));
  check('A12 职业匹配法器替代普通材料', result.pairs.focusOnly.s.ok && result.pairs.focusOnly.s.cost.satisfied && result.pairs.focusOnly.s.cost.materials[0].status === 'focus', failure('focus', result.pairs.focusOnly));
  check('A13 职业不匹配法器不可替代', result.pairs.wrongFocus.s.ok && !result.pairs.wrongFocus.s.cost.satisfied && result.pairs.wrongFocus.s.cost.materials[0].status === 'missing', failure('wrongFocus', result.pairs.wrongFocus));
  check('A14 价值型耗材达标记入消耗列表', result.pairs.diamondHigh.s.ok && result.pairs.diamondHigh.s.cost.satisfied && result.pairs.diamondHigh.s.cost.consumption[0].childId === 'gem-1', failure('diamondHigh', result.pairs.diamondHigh));
  check('A15 价值不足视为缺失', result.pairs.diamondLow.s.ok && !result.pairs.diamondLow.s.cost.satisfied && result.pairs.diamondLow.s.cost.consumption.length === 0, failure('diamondLow', result.pairs.diamondLow));
  check('A16 缺失耗材视为缺失', result.pairs.diamondMissing.s.ok && !result.pairs.diamondMissing.s.cost.satisfied, failure('diamondMissing', result.pairs.diamondMissing));
  check('A17 无材料无卷轴时法术位施法不满足', result.pairs.fireNoScrollNoMaterial.s.ok && !result.pairs.fireNoScrollNoMaterial.s.cost.satisfied, failure('fireNoMat', result.pairs.fireNoScrollNoMaterial));
  const parityFailures = Object.entries(result.parity).filter(([, ok]) => !ok).map(([key]) => key);
  check('A18 客户端与服务端成本口径一致', parityFailures.length === 0, parityFailures);
  check('A19 扣法术位：3 环 used 0→1', result.applied.slot && result.applied.slot.used === 1, result.applied.slot);
  check('A20 豁免材料：钻石保留、法术位仍扣', result.applied.waiveDiamond && result.applied.waiveDiamond.equipment.includes('gem-1') && result.applied.waiveDiamond.changes.some((c) => c.includes('豁免')), result.applied.waiveDiamond);
  check('A21 不豁免：耗材钻石被移除', result.applied.consumeDiamond && !result.applied.consumeDiamond.equipment.includes('gem-1'), result.applied.consumeDiamond);
  check('A22 卷轴施法即使豁免材料也消耗卷轴', result.applied.waiveScroll && !result.applied.waiveScroll.equipment.includes('scroll-1'), result.applied.waiveScroll);
  check('A23 摘要：仪式/卷轴/法术位文案', result.summaries.ritual.includes('仪式') && result.summaries.scroll.includes('卷轴') && result.summaries.slot.includes('3 环法术位'), result.summaries);
  check('A24 法术元信息齐全', result.meta.castingTime === '1 动作' && result.meta.range === '150 尺' && result.meta.componentsText.includes('材料'), result.meta);

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
