// E2E probe: 流程种子（public/flows-seed.json）载入、spellId 自绑定与本地镜像优先。
// 覆盖 B2a 23 条 + B1 首批 8 条：种子可见/已发布/按 spellId 解析/编译图节点与分支正确。
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';
const QUIET = process.env.QUIET === '1' || process.argv.includes('--quiet');

const EXPECTED = [
  'spell:fireball',
  'spell:sacred-flame',
  'spell:vicious-mockery',
  'spell:poison-spray',
  'spell:dissonant-whispers',
  'spell:arms-of-hadar',
  'spell:hellish-rebuke',
  'spell:burning-hands',
  'spell:thunderwave',
  'spell:shatter',
  'spell:lightning-bolt',
  'spell:wind-wall',
  'spell:blight',
  'spell:cone-of-cold',
  "spell:otiluke's-freezing-sphere",
  'spell:circle-of-death',
  'spell:chain-lightning',
  'spell:fire-storm',
  'spell:ray-of-frost',
  'spell:fire-bolt',
  'spell:produce-flame',
  'spell:shocking-grasp',
  'spell:thorn-whip',
  'spell:chill-touch',
  'spell:guiding-bolt',
  'spell:inflict-wounds',
  'spell:cure-wounds',
  'spell:healing-word',
  'spell:prayer-of-healing',
  'spell:mass-healing-word',
  'spell:mass-cure-wounds',
  'spell:regenerate',
  'spell:heal',
  'spell:false-life',
  'spell:mass-heal',
  'spell:power-word-heal',
  'spell:chromatic-orb',
  'spell:witch-bolt',
  'spell:aura-of-vitality',
  'spell:acid-splash',
  'spell:cordon-of-arrows',
  'spell:conjure-barrage',
  'spell:conjure-volley',
  'spell:tsunami',
  'spell:ice-storm',
  'spell:flame-strike',
  'spell:meteor-swarm',
  'spell:guardian-of-faith',
  'spell:disintegrate',
  'spell:finger-of-death',
  'spell:sunbeam',
  'spell:sunburst',
  'spell:destructive-wave',
  'spell:hail-of-thorns',
  'spell:moonbeam',
  'spell:flaming-sphere',
  'spell:call-lightning',
  'spell:cloudkill',
  'spell:insect-plague',
  'spell:spirit-guardians',
  'spell:incendiary-cloud',
  'spell:wall-of-fire',
  'spell:blade-barrier',
  'spell:wall-of-thorns',
  "spell:evard's-black-tentacles",
  'spell:control-water',
  'spell:phantasmal-killer',
  'spell:wall-of-ice',
  'spell:eldritch-blast',
  'spell:scorching-ray',
  'spell:ray-of-sickness',
  'spell:divine-favor',
  "spell:hunter's-mark",
  'spell:hex',
  'spell:magic-weapon',
  'spell:elemental-weapon',
  "spell:crusader's-mantle",
  'spell:flame-blade',
  'spell:shillelagh',
  'spell:lightning-arrows',
  'spell:ensnaring-strike',
  'spell:wrathful-smite',
  'spell:thunderous-smite',
  'spell:branding-smite',
  'spell:blinding-smite',
  'spell:staggering-smite',
  'spell:banishing-smite',
];

const HEAL_FLOWS = new Set([
  'spell:cure-wounds', 'spell:healing-word', 'spell:prayer-of-healing',
  'spell:mass-healing-word', 'spell:mass-cure-wounds', 'spell:regenerate', 'spell:heal',
  'spell:false-life',
]);

const APPLY_HEAL_FLOWS = new Set(['spell:mass-heal', 'spell:power-word-heal']);

const APPLY_STATUS_FLOWS = new Set(['spell:aura-of-vitality', 'spell:phantasmal-killer']);

// 武器增益类（自身/友军/标记 + apply_effect weapon_buff）；无豁免、无即时伤害
const WEAPON_BUFF_FLOWS = new Set([
  'spell:divine-favor', "spell:hunter's-mark", 'spell:hex',
  'spell:magic-weapon', 'spell:elemental-weapon', "spell:crusader's-mantle",
  'spell:flame-blade', 'spell:shillelagh', 'spell:lightning-arrows',
  'spell:ensnaring-strike', 'spell:wrathful-smite', 'spell:thunderous-smite',
  'spell:branding-smite', 'spell:blinding-smite', 'spell:staggering-smite',
  'spell:banishing-smite',
]);

const ATTACK_FLOWS = new Set([
  'spell:ray-of-frost', 'spell:fire-bolt', 'spell:produce-flame',
  'spell:shocking-grasp', 'spell:thorn-whip', 'spell:chill-touch',
  'spell:guiding-bolt', 'spell:inflict-wounds',
  'spell:chromatic-orb', 'spell:witch-bolt',
  'spell:ray-of-sickness',
]);

// 多段射线：attack_roll（可多段）线性流向 scaled_effect（按命中段数结算），无 ifelse 分支
const MULTIRAY_FLOWS = new Set(['spell:eldritch-blast', 'spell:scorching-ray']);

// 区域落点类（自身 + apply_effect zone）；锥状/柱状豁免伤害类（saving_throw + apply_effect）
const ZONE_FLOWS = new Set([
  'spell:cordon-of-arrows', 'spell:tsunami',
  'spell:moonbeam', 'spell:flaming-sphere', 'spell:call-lightning',
  'spell:cloudkill', 'spell:insect-plague',
  'spell:spirit-guardians', 'spell:incendiary-cloud',
  'spell:wall-of-fire', 'spell:blade-barrier', 'spell:wall-of-thorns',
  "spell:evard's-black-tentacles", 'spell:control-water',
  'spell:wall-of-ice',
]);
const APPLY_DAMAGE_FLOWS = new Set([
  'spell:conjure-barrage', 'spell:conjure-volley',
  'spell:ice-storm', 'spell:flame-strike', 'spell:meteor-swarm',
  'spell:guardian-of-faith', 'spell:finger-of-death',
  'spell:sunbeam', 'spell:sunburst',
  'spell:destructive-wave', 'spell:hail-of-thorns',
]);

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; if (!QUIET) console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, extra === undefined ? '' : JSON.stringify(extra)); }
}

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const USER = { id: 'e2e', username: 'e2e-dm', role: 'dm', isAdmin: true };
  await ctx.addInitScript((u) => {
    localStorage.setItem('auth_token', 'e2e-fake-token');
    localStorage.setItem('auth_user', JSON.stringify(u));
    localStorage.setItem('dnd-current-campaign', 'probe-camp');
  }, USER);
  await ctx.route('**/api/auth/me', (r) => r.fulfill({ json: { user: USER } }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/spells', { waitUntil: 'networkidle' });

  const out = await page.evaluate(async (ids) => {
    const res = { flows: {} };
    const manifest = await fetch('/flows-seed-manifest.json').then((r) => r.json());
    res.manifest = manifest;

    const flowSeed = await import('/src/data/flowSeed.ts');
    const seed = await flowSeed.loadFlowSeed();
    res.seedCount = seed.length;

    const mod = await import('/src/data/flowStore.ts');
    const flowStore = mod.default;

    // 绑定解析依赖法术种子（流程侧按 spellId 反查法术）
    const spellSeed = await import('/src/data/spellSeed.ts');
    await spellSeed.loadSpellSeed();
    const resolver = await import('/src/data/spellFlowBindingResolver.ts');

    for (const id of ids) {
      const flow = flowSeed.getSeedFlow(id);
      const spellId = id.slice('spell:'.length);
      const spellBindings = resolver.resolveSpellBindings(spellId);
      const flowBindings = resolver.resolveFlowBindings(id);
      res.flows[id] = {
        exists: !!flow,
        published: flow?.publishedVersion === manifest.version,
        resolved: flowStore.findPublishedBySpellId(spellId)?.id === id,
        nodeTypes: (flow?.nodes ?? []).map((n) => n.type).sort(),
        edges: (flow?.edges ?? []).map((e) => `${e.from}->${e.to}[${e.trigger}]`),
        tiers: (flow?.nodes ?? []).find((n) => n.type === 'scaled_effect')?.config?.tiers ?? [],
        positioned: (flow?.nodes ?? []).every(
          (n) => typeof n.position?.x === 'number' && typeof n.position?.y === 'number'
        ),
        resolver: {
          spellSeed: spellBindings.some((b) => b.flowId === id && b.source === 'seed'),
          spellCount: spellBindings.length,
          flowSeed: flowBindings.some((b) => b.flowId === id && b.source === 'seed'),
          flowCount: flowBindings.length,
          seedOnly: resolver.isSeedOnlyFlow(id),
        },
      };
    }

    const fire = flowSeed.getSeedFlow('spell:fireball');
    if (fire) {
      flowStore.save({ ...fire, name: 'LOCAL-OVERRIDE' });
      res.localWins = flowStore.getPublished('spell:fireball')?.name === 'LOCAL-OVERRIDE';
      res.noDuplicate = flowStore.getAll().filter((f) => f.id === 'spell:fireball').length === 1;
    }
    return res;
  }, EXPECTED);

  check('manifest has version', typeof out.manifest?.version === 'number', out.manifest);
  check(`manifest count is ${EXPECTED.length}`, out.manifest?.count === EXPECTED.length, out.manifest);
  check(`seed count is ${EXPECTED.length}`, out.seedCount === EXPECTED.length, out.seedCount);

  for (const id of EXPECTED) {
    const f = out.flows[id];
    check(`${id} exists`, f?.exists === true);
    check(`${id} published`, f?.published === true, f?.published);
    check(`${id} resolves by spellId`, f?.resolved === true);
    check(`${id} positioned`, f?.positioned === true);
    check(`${id} resolver spell->seed`, f?.resolver?.spellSeed === true, f?.resolver);
    check(`${id} resolver spell count`, f?.resolver?.spellCount === 1, f?.resolver);
    check(`${id} resolver flow->seed`, f?.resolver?.flowSeed === true, f?.resolver);
    check(`${id} resolver flow count`, f?.resolver?.flowCount === 1, f?.resolver);
    check(`${id} seed-only flow`, f?.resolver?.seedOnly === true, f?.resolver);
    const required = ATTACK_FLOWS.has(id)
      ? ['cast_start', 'select_target', 'attack_roll', 'scaled_effect', 'cast_end']
      : MULTIRAY_FLOWS.has(id)
        ? ['cast_start', 'select_target', 'attack_roll', 'scaled_effect', 'cast_end']
        : HEAL_FLOWS.has(id)
        ? ['cast_start', 'select_target', 'scaled_effect', 'cast_end']
        : ZONE_FLOWS.has(id)
          ? ['cast_start', 'select_target', 'apply_effect', 'cast_end']
          : WEAPON_BUFF_FLOWS.has(id)
            ? ['cast_start', 'select_target', 'apply_effect', 'cast_end']
            : APPLY_DAMAGE_FLOWS.has(id)
            ? ['cast_start', 'select_target', 'saving_throw', 'apply_effect', 'cast_end']
            : APPLY_HEAL_FLOWS.has(id) || APPLY_STATUS_FLOWS.has(id)
              ? ['cast_start', 'select_target', 'apply_effect', 'cast_end']
              : ['cast_start', 'select_target', 'saving_throw', 'scaled_effect', 'cast_end'];
    for (const t of required) {
      check(`${id} node ${t}`, f?.nodeTypes?.includes(t), f?.nodeTypes);
    }
  }

  // ── 批次分组断言：按 subBatch 固化已入库清单（新增批次只追加断言组，不改旧断言）──
  const SEED_BATCH = {
    B1: [
      'ray-of-frost', 'fire-bolt', 'produce-flame', 'shocking-grasp', 'thorn-whip',
      'chill-touch', 'guiding-bolt', 'witch-bolt', 'chromatic-orb', 'inflict-wounds',
    ],
    B2a: [
      'sacred-flame', 'vicious-mockery', 'poison-spray', 'dissonant-whispers', 'arms-of-hadar',
      'hellish-rebuke', 'burning-hands', 'thunderwave', 'shatter', 'fireball',
      'lightning-bolt', 'wind-wall', 'blight', 'cone-of-cold', "otiluke's-freezing-sphere",
      'circle-of-death', 'chain-lightning', 'fire-storm',
      'acid-splash', 'cordon-of-arrows', 'conjure-barrage', 'conjure-volley', 'tsunami',
    ],
    B2b: [
      'ice-storm', 'flame-strike', 'meteor-swarm',
      'guardian-of-faith', 'disintegrate', 'finger-of-death',
      'sunbeam', 'sunburst',
      'destructive-wave', 'hail-of-thorns',
      'moonbeam', 'flaming-sphere', 'call-lightning', 'cloudkill', 'insect-plague',
      'spirit-guardians', 'incendiary-cloud',
      'wall-of-fire', 'blade-barrier', 'wall-of-thorns',
      "evard's-black-tentacles", 'control-water',
      'phantasmal-killer',
      'wall-of-ice',
    ],
    B4a: [
      'cure-wounds', 'healing-word', 'prayer-of-healing', 'aura-of-vitality',
      'mass-healing-word', 'mass-cure-wounds', 'regenerate',
    ],
    B4b: ['false-life', 'heal', 'mass-heal', 'power-word-heal'],
    B7: ['eldritch-blast', 'scorching-ray', 'ray-of-sickness'],
    B5: ['divine-favor', "hunter's-mark", 'hex', 'magic-weapon', 'elemental-weapon', "crusader's-mantle", 'flame-blade', 'shillelagh', 'lightning-arrows', 'ensnaring-strike', 'wrathful-smite', 'thunderous-smite', 'branding-smite', 'blinding-smite', 'staggering-smite', 'banishing-smite'],
  };
  const batchEntries = Object.entries(SEED_BATCH).flatMap(([batch, ids]) =>
    ids.map((sid) => [`spell:${sid}`, batch]),
  );
  check('batch map unique', new Set(batchEntries.map(([id]) => id)).size === EXPECTED.length, batchEntries.length);
  check('batch map covers EXPECTED', batchEntries.every(([id]) => EXPECTED.includes(id)));
  for (const [batch, ids] of Object.entries(SEED_BATCH)) {
    const present = ids.filter((sid) => out.flows[`spell:${sid}`]?.exists === true).length;
    check(`batch ${batch} seed count`, present === ids.length, { batch, present, expected: ids.length });
    for (const sid of ids) {
      const types = out.flows[`spell:${sid}`]?.nodeTypes ?? [];
      check(
        `batch ${batch} ${sid} skeleton`,
        types.includes('cast_start') && types.includes('cast_end'),
        types,
      );
    }
  }

  // 戏法：豁免成功直接结束，失败才结算伤害
  for (const id of ['spell:sacred-flame', 'spell:vicious-mockery', 'spell:poison-spray']) {
    const edges = out.flows[id]?.edges ?? [];
    check(`${id} pass skips damage`, edges.includes('save->end[on_success]'), edges);
    check(`${id} fail deals damage`, edges.includes('save->dmg[on_failure]'), edges);
  }
  // 攻击法术：命中进伤害，未命中直接结束
  for (const id of ATTACK_FLOWS) {
    const edges = out.flows[id]?.edges ?? [];
    check(`${id} hit deals damage`, edges.includes('attack->dmg[on_success]'), edges);
    check(`${id} miss skips damage`, edges.includes('attack->end[on_failure]'), edges);
  }
  // 多段射线：攻击节点后线性进入伤害，按命中段数结算
  for (const id of MULTIRAY_FLOWS) {
    const edges = out.flows[id]?.edges ?? [];
    check(`${id} attack flows into damage`, edges.includes('attack->dmg[on_complete]'), edges);
    check(`${id} damage finishes`, edges.includes('dmg->end[on_complete]'), edges);
  }
  check('thorn whip pulls on hit',
    (out.flows['spell:thorn-whip']?.edges ?? []).includes('dmg->pull[on_complete]'),
    out.flows['spell:thorn-whip']?.edges);

  // 半伤法术：豁免节点顺序进入伤害，由 halfDamageOnSave 逐目标处理
  for (const id of ['spell:fireball', 'spell:lightning-bolt', 'spell:chain-lightning']) {
    const edges = out.flows[id]?.edges ?? [];
    check(`${id} save flows into damage`, edges.includes('save->dmg[on_complete]'), edges);
  }

  // ── 运行时执行验证：真实引擎跑流程，断言豁免分支/半伤/升环/多目标 ──
  const run = await page.evaluate(async () => {
    const flowSeed = await import('/src/data/flowSeed.ts');
    const { flowCompiler } = await import('/src/lib/flowCompiler.ts');
    const zoneRules = await import('/src/data/zoneRules.ts');
    const seedFlow = (id) => flowSeed.getSeedFlow(id);

    const caster = {
      id: 'c', name: 'Caster', maxHp: 50, currentHp: 50,
      strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 18,
      proficiencyBonus: 2, spellcasting: { dc: 13 },
    };
    const target = {
      id: 't', name: 'Target', maxHp: 100, currentHp: 100,
      strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10,
      proficiencyBonus: 2,
    };
    const target2 = { ...target, id: 't2', name: 'Target2' };

    // 固定骰：豁免 d20 由 saveRolls 决定；效果骰全 1；其它 d20 全 10
    async function exec(id, opts = {}) {
      let flow = seedFlow(id);
      if (opts.mutate) { flow = structuredClone(flow); opts.mutate(flow); }
      const ctx = {
        casterId: 'c',
        spellId: id.slice('spell:'.length),
        targets: opts.targets ?? ['t'],
        results: new Map(),
        stateSnapshot: {},
        log: [],
        combatants: { c: caster, t: target, t2: target2 },
        castSlotLevel: opts.slot,
        positions: opts.positions,
        area: opts.area,
      };
      let saveIdx = 0;
      let attackIdx = 0;
      const diceSource = (req) => {
        if (req.purpose === 'save') {
          const v = opts.saveRolls ? opts.saveRolls[saveIdx++] : (opts.saveFail ? 1 : 20);
          return v;
        }
        if (req.purpose === 'attack') {
          const v = opts.attackRolls ? opts.attackRolls[attackIdx++] : (opts.attackFail ? 1 : 20);
          return v;
        }
        if (req.purpose === 'effect') return Array(req.count).fill(1);
        return 10;
      };
      await flowCompiler.executeFlow(flow, ctx, diceSource);
      return {
        log: ctx.log.map((l) => `${l.nodeType}:${l.status}`),
        dmg: ctx.results.get('dmg'),
        save: ctx.results.get('save'),
        heal: ctx.results.get('heal'),
        temp: ctx.results.get('temp'),
        pool: ctx.results.get('pool'),
        full: ctx.results.get('full'),
        cleanse: ctx.results.get('cleanse'),
        link: ctx.results.get('link'),
        aura: ctx.results.get('aura'),
        zone: ctx.results.get('zone'),
        blind: ctx.results.get('blind'),
        prone: ctx.results.get('prone'),
        fright: ctx.results.get('fright'),
        attack: ctx.results.get('attack'),
        poison: ctx.results.get('poison'),
        buff: ctx.results.get('buff'),
      };
    }

    const res = {};
    // 戏法：豁免成功不结算伤害，失败结算 1d8=1
    const sfPass = await exec('spell:sacred-flame', { saveRolls: [20] });
    res.sfPassNoDmg = !sfPass.log.some((l) => l.startsWith('scaled_effect'));
    const sfFail = await exec('spell:sacred-flame', { saveRolls: [1] });
    res.sfFailDmg = sfFail.dmg?.results?.[0]?.newHp === 99 && sfFail.dmg?.results?.[0]?.halved === false;
    const vmFail = await exec('spell:vicious-mockery', { saveRolls: [1] });
    res.vmFailDmg = vmFail.dmg?.dice?.count === 1 && vmFail.dmg?.dice?.sides === 4
      && vmFail.dmg?.results?.[0]?.newHp === 99;

    // 攻击法术：命中结算 1d8=1，未命中跳过伤害
    const rfHit = await exec('spell:ray-of-frost', { attackRolls: [20] });
    res.rfHit = rfHit.dmg?.dice?.count === 1 && rfHit.dmg?.dice?.sides === 8
      && rfHit.dmg?.results?.[0]?.newHp === 99;
    const rfMiss = await exec('spell:ray-of-frost', { attackRolls: [1] });
    res.rfMiss = !rfMiss.log.some((l) => l.startsWith('scaled_effect'));
    const twHit = await exec('spell:thorn-whip', { attackRolls: [20] });
    res.twPull = twHit.log.includes('apply_effect:success')
      && twHit.dmg?.dice?.sides === 6;
    // 升环：光导箭 1 环 4d6=4，2 环 5d6=5；致伤术 1 环 3d10=3，2 环 4d10=4
    const gb1 = await exec('spell:guiding-bolt', { slot: 1, attackRolls: [20] });
    const gb2 = await exec('spell:guiding-bolt', { slot: 2, attackRolls: [20] });
    const iw1 = await exec('spell:inflict-wounds', { slot: 1, attackRolls: [20] });
    const iw2 = await exec('spell:inflict-wounds', { slot: 2, attackRolls: [20] });
    res.attackUpcast = gb1.dmg?.dice?.count === 4 && gb2.dmg?.dice?.count === 5
      && iw1.dmg?.dice?.count === 3 && iw2.dmg?.dice?.count === 4
      && iw1.dmg?.dice?.sides === 10;

    // 半伤：火球 3 环 8d6，豁免成功减半 → 8/2=4，HP 100→96
    const fbHalf = await exec('spell:fireball', { slot: 3, saveRolls: [20] });
    res.fbHalf = fbHalf.dmg?.results?.[0]?.halved === true
      && fbHalf.dmg?.results?.[0]?.effectValue === 4
      && fbHalf.dmg?.results?.[0]?.newHp === 96;

    // 多类型：冰风暴 2d8 钝击 + 4d6 寒冷，成功减半 → 1+2=3，HP→97
    const ice = await exec('spell:ice-storm', { targets: ['t'], saveRolls: [20] });
    res.iceStorm = ice.dmg?.results?.[0]?.damageComponents?.length === 2
      && ice.dmg?.results?.[0]?.effectValue === 3
      && ice.dmg?.results?.[0]?.newHp === 97
      && ice.dmg?.results?.[0]?.halved === true;
    // 多类型：焰击术 4d6 火焰 + 4d6 光耀，成功减半 4 / 失败全 8
    const fs = await exec('spell:flame-strike', { targets: ['t', 't2'], saveRolls: [20, 1] });
    res.flameStrike = fs.dmg?.results?.[0]?.damageComponents?.length === 2
      && fs.dmg?.results?.[0]?.effectValue === 4
      && fs.dmg?.results?.[0]?.newHp === 96
      && fs.dmg?.results?.[1]?.effectValue === 8
      && fs.dmg?.results?.[1]?.newHp === 92
      && fs.dmg?.results?.[1]?.halved === false;
    // 多类型：流星爆 20d6 火焰 + 20d6 钝击，失败全伤 40 → HP 60
    const ms = await exec('spell:meteor-swarm', { targets: ['t'], saveRolls: [1] });
    res.meteorSwarm = ms.dmg?.results?.[0]?.damageComponents?.length === 2
      && ms.dmg?.results?.[0]?.effectValue === 40
      && ms.dmg?.results?.[0]?.newHp === 60;

    // 固定值：信仰守卫 20 光耀，敏捷豁免成功减半 → 10（HP 90），失败全 20（HP 80）
    const gofHalf = await exec('spell:guardian-of-faith', { targets: ['t'], saveRolls: [20] });
    const gofFull = await exec('spell:guardian-of-faith', { targets: ['t'], saveRolls: [1] });
    res.guardianOfFaith = gofHalf.dmg?.results?.[0]?.damageComponents?.[0]?.type === '光耀'
      && gofHalf.dmg?.results?.[0]?.effectValue === 10
      && gofHalf.dmg?.results?.[0]?.newHp === 90
      && gofFull.dmg?.results?.[0]?.effectValue === 20
      && gofFull.dmg?.results?.[0]?.newHp === 80;
    // 固定加值：解离术 10d6+40 力场，失败 50（HP 50）；升 7 环 13d6+40 = 53（HP 47）
    const dis6 = await exec('spell:disintegrate', { slot: 6, targets: ['t'], saveRolls: [1] });
    const dis7 = await exec('spell:disintegrate', { slot: 7, targets: ['t'], saveRolls: [1] });
    res.disintegrate = dis6.dmg?.dice?.count === 10
      && dis6.dmg?.results?.[0]?.effectValue === 50
      && dis6.dmg?.results?.[0]?.newHp === 50
      && dis7.dmg?.dice?.count === 13
      && dis7.dmg?.results?.[0]?.effectValue === 53
      && dis7.dmg?.results?.[0]?.newHp === 47;
    // 固定加值：死亡一指 7d8+30 暗蚀，失败 37（HP 63），成功减半 18（HP 82）
    const fodFail = await exec('spell:finger-of-death', { targets: ['t'], saveRolls: [1] });
    const fodHalf = await exec('spell:finger-of-death', { targets: ['t'], saveRolls: [20] });
    res.fingerOfDeath = fodFail.dmg?.results?.[0]?.effectValue === 37
      && fodFail.dmg?.results?.[0]?.newHp === 63
      && fodHalf.dmg?.results?.[0]?.effectValue === 18
      && fodHalf.dmg?.results?.[0]?.newHp === 82;

    // 区域+目盲：阳炎射线 6d8 光耀，失败 6（HP 94）/成功减半 3（HP 97），目盲状态 untilNextTurn
    const sbeamFail = await exec('spell:sunbeam', { targets: ['t'], saveRolls: [1] });
    const sbeamHalf = await exec('spell:sunbeam', { targets: ['t'], saveRolls: [20] });
    res.sunbeam = sbeamFail.dmg?.results?.[0]?.effectValue === 6
      && sbeamFail.dmg?.results?.[0]?.newHp === 94
      && sbeamHalf.dmg?.results?.[0]?.effectValue === 3
      && sbeamHalf.dmg?.results?.[0]?.newHp === 97
      && sbeamFail.blind?.results?.[0]?.statusId === 'blinded'
      && sbeamFail.blind?.results?.[0]?.untilNextTurn === true;
    // 区域+目盲：阳炎爆 12d6 光耀，失败 12（HP 88）/成功减半 6（HP 94），目盲 10 回合 + 每回合体质豁免
    const sburstFail = await exec('spell:sunburst', { targets: ['t'], saveRolls: [1] });
    const sburstHalf = await exec('spell:sunburst', { targets: ['t'], saveRolls: [20] });
    res.sunburst = sburstFail.dmg?.results?.[0]?.effectValue === 12
      && sburstFail.dmg?.results?.[0]?.newHp === 88
      && sburstHalf.dmg?.results?.[0]?.effectValue === 6
      && sburstHalf.dmg?.results?.[0]?.newHp === 94
      && sburstFail.blind?.results?.[0]?.statusId === 'blinded'
      && sburstFail.blind?.results?.[0]?.durationRounds === 10
      && sburstFail.blind?.results?.[0]?.flowStatus?.save?.ability === 'constitution';

    // 多类型+倒地：湮灭波 5d6 雷鸣 + 5d6 光耀，失败 10（HP 90）/成功减半 4（HP 96），倒地状态
    const dwFail = await exec('spell:destructive-wave', { targets: ['t'], saveRolls: [1] });
    const dwHalf = await exec('spell:destructive-wave', { targets: ['t'], saveRolls: [20] });
    res.destructiveWave = dwFail.dmg?.results?.[0]?.damageComponents?.length === 2
      && dwFail.dmg?.results?.[0]?.effectValue === 10
      && dwFail.dmg?.results?.[0]?.newHp === 90
      && dwHalf.dmg?.results?.[0]?.effectValue === 4
      && dwHalf.dmg?.results?.[0]?.newHp === 96
      && dwFail.prone?.results?.[0]?.statusId === 'prone';
    // 攻击+豁免：棘雹术命中后 1d10 穿刺，失败 1（HP 99）/成功减半 0（HP 100），未命中无伤害
    const hotHitFail = await exec('spell:hail-of-thorns', { targets: ['t'], attackRolls: [20], saveRolls: [1] });
    const hotHitHalf = await exec('spell:hail-of-thorns', { targets: ['t'], attackRolls: [20], saveRolls: [20] });
    const hotMiss = await exec('spell:hail-of-thorns', { targets: ['t'], attackRolls: [1] });
    res.hailOfThorns = hotHitFail.dmg?.results?.[0]?.effectValue === 1
      && hotHitFail.dmg?.results?.[0]?.newHp === 99
      && hotHitHalf.dmg?.results?.[0]?.effectValue === 0
      && hotHitHalf.dmg?.results?.[0]?.halved === true
      && hotMiss.dmg === undefined;
    // 升环：火球 5 环 → 10d6，未豁免全伤 10 → HP 90
    const fbUp = await exec('spell:fireball', { slot: 5, saveRolls: [1] });
    res.fbUpcast = fbUp.dmg?.dice?.count === 10
      && fbUp.dmg?.results?.[0]?.newHp === 90
      && fbUp.dmg?.results?.[0]?.halved === false;
    // 死亡法阵 +2d6/环：6 环 8d6，7 环 10d6
    const cod6 = await exec('spell:circle-of-death', { slot: 6, saveRolls: [1] });
    const cod7 = await exec('spell:circle-of-death', { slot: 7, saveRolls: [1] });
    res.codScale = cod6.dmg?.dice?.count === 8 && cod7.dmg?.dice?.count === 10;
    // 风墙术分档：3 环 3d8（无升环）
    const ww = await exec('spell:wind-wall', { slot: 3, saveRolls: [1] });
    res.wwTier = ww.dmg?.dice?.count === 3 && ww.dmg?.dice?.sides === 8;

    // 多目标混合豁免：成功者减半、失败者全伤
    const cl = await exec('spell:chain-lightning', {
      slot: 6, targets: ['t', 't2'], saveRolls: [20, 1],
    });
    res.clMixed = cl.dmg?.results?.[0]?.halved === true
      && cl.dmg?.results?.[0]?.newHp === 95
      && cl.dmg?.results?.[1]?.halved === false
      && cl.dmg?.results?.[1]?.newHp === 90;

    // 治疗：施法属性调整值（魅 18 → +4）与升环/固定值
    const cw1 = await exec('spell:cure-wounds', { slot: 1 });
    const cw2 = await exec('spell:cure-wounds', { slot: 2 });
    const hw = await exec('spell:healing-word', { slot: 1 });
    const ph = await exec('spell:prayer-of-healing', { slot: 2, targets: ['t', 't2'] });
    const mhw = await exec('spell:mass-healing-word', { slot: 3, targets: ['t', 't2'] });
    const mcw = await exec('spell:mass-cure-wounds', { slot: 5, targets: ['t', 't2'] });
    const heal6 = await exec('spell:heal', { slot: 6 });
    const heal7 = await exec('spell:heal', { slot: 7 });
    const regen = await exec('spell:regenerate', { slot: 7 });
    res.cureMod = cw1.heal?.castingModifier?.value === 4
      && cw1.heal?.results?.[0]?.finalValue === 5;
    res.cureUpcast = cw2.heal?.dice?.count === 2
      && cw2.heal?.results?.[0]?.finalValue === 6;
    res.healWord = hw.heal?.dice?.sides === 4 && hw.heal?.results?.[0]?.finalValue === 5;
    res.prayerMulti = ph.heal?.results?.length === 2
      && ph.heal?.results?.every((r) => r.finalValue === 6);
    res.massHealWord = mhw.heal?.results?.length === 2
      && mhw.heal?.results?.every((r) => r.finalValue === 5);
    res.massCure = mcw.heal?.dice?.count === 3
      && mcw.heal?.results?.every((r) => r.finalValue === 7);
    res.healFixed = heal6.heal?.results?.[0]?.finalValue === 70
      && heal7.heal?.results?.[0]?.finalValue === 80;
    res.healCleanse = JSON.stringify(heal6.cleanse?.results?.[0]?.removedStatusIds)
      === JSON.stringify(['blinded', 'deafened']);
    res.regenFixed = regen.heal?.dice?.sides === 8
      && regen.heal?.dice?.count === 4
      && regen.heal?.results?.[0]?.finalValue === 19;

    // B1 增补：繁彩球可选伤害类型 / 巫术箭持续联结 / 活力灵光附赠治疗
    const coHit = await exec('spell:chromatic-orb', { slot: 1, attackRolls: [20] });
    const coUp = await exec('spell:chromatic-orb', { slot: 2, attackRolls: [20] });
    res.chromaticOrb = coHit.dmg?.dice?.count === 3 && coHit.dmg?.dice?.sides === 8
      && coHit.dmg?.results?.[0]?.damageType === '强酸'
      && coUp.dmg?.dice?.count === 4;
    const coFire = await exec('spell:chromatic-orb', {
      slot: 1,
      attackRolls: [20],
      mutate: (flow) => {
        const node = flow.nodes.find((n) => n.id === 'dmg');
        if (node) node.config = { ...node.config, damageType: 'fire' };
      },
    });
    res.chromaticChoice = coFire.dmg?.results?.[0]?.damageType === '火焰';
    const wbHit = await exec('spell:witch-bolt', { slot: 1, attackRolls: [20] });
    const wbMiss = await exec('spell:witch-bolt', { slot: 1, attackRolls: [1] });
    const wbRepeat = wbHit.link?.results?.[0]?.flowStatus?.repeat;
    res.witchBolt = wbHit.dmg?.dice?.sides === 12
      && wbRepeat?.action === 'action'
      && wbRepeat?.expr === '1d12'
      && wbRepeat?.damageType === '闪电'
      && !wbMiss.log.some((l) => l.startsWith('apply_effect'));
    const av3 = await exec('spell:aura-of-vitality', { slot: 3 });
    const av5 = await exec('spell:aura-of-vitality', { slot: 5 });
    const av3Repeat = av3.aura?.results?.[0]?.flowStatus?.repeat;
    const av5Repeat = av5.aura?.results?.[0]?.flowStatus?.repeat;
    res.auraVitality = av3Repeat?.action === 'bonus'
      && av3Repeat?.expr === '2d6'
      && av3Repeat?.auraFeet === 30
      && av5Repeat?.expr === '4d6';

    // B4b：临时生命 / 治疗池 / 回满生命
    const fl1 = await exec('spell:false-life', { slot: 1 });
    const fl2 = await exec('spell:false-life', { slot: 2 });
    const mh = await exec('spell:mass-heal', { slot: 9, targets: ['t', 't2'] });
    const savedTargetHp = target.currentHp;
    target.currentHp = 30;
    const pwh = await exec('spell:power-word-heal', { slot: 9 });
    target.currentHp = savedTargetHp;
    res.falseLife = fl1.temp?.results?.[0]?.effectType === 'temp_hp'
      && fl1.temp?.results?.[0]?.finalValue === 5
      && fl2.temp?.results?.[0]?.finalValue === 10;
    res.massHealPool = mh.pool?.effectType === 'healing_pool'
      && mh.pool?.poolTotal === 700
      && mh.pool?.results?.length === 2
      && mh.pool?.results?.every((r) => r.effectType === 'healing');
    res.powerWordHeal = pwh.full?.effectType === 'healing'
      && pwh.full?.results?.[0]?.finalValue === 70
      && pwh.full?.results?.[0]?.newHp === 100;
    res.powerWordCleanse = JSON.stringify(pwh.cleanse?.results?.[0]?.removedStatusIds)
      === JSON.stringify(['charmed', 'frightened', 'paralyzed', 'stunned']);

    // B2a 收尾：酸液飞溅双目标逐目标免伤 / 箭如雨下、万箭齐发半伤 / 警戒箭阵、海啸术区域
    const asMixed = await exec('spell:acid-splash', { targets: ['t', 't2'], saveRolls: [20, 1] });
    res.acidSplash = asMixed.dmg?.dice?.sides === 6
      && asMixed.dmg?.results?.[0]?.negatedOnSave === true
      && asMixed.dmg?.results?.[0]?.newHp === 100
      && asMixed.dmg?.results?.[1]?.halved === false
      && asMixed.dmg?.results?.[1]?.newHp === 99;
    const cbHalf = await exec('spell:conjure-barrage', { targets: ['t', 't2'], saveRolls: [20, 1] });
    res.conjureBarrage = cbHalf.dmg?.dice?.count === 3 && cbHalf.dmg?.dice?.sides === 8
      && cbHalf.dmg?.results?.[0]?.halved === true
      && cbHalf.dmg?.results?.[0]?.newHp === 99
      && cbHalf.dmg?.results?.[1]?.halved === false
      && cbHalf.dmg?.results?.[1]?.newHp === 97;
    const cvHalf = await exec('spell:conjure-volley', { targets: ['t'], saveRolls: [20] });
    res.conjureVolley = cvHalf.dmg?.dice?.count === 8 && cvHalf.dmg?.dice?.sides === 8
      && cvHalf.dmg?.results?.[0]?.halved === true
      && cvHalf.dmg?.results?.[0]?.newHp === 96;
    const cordon = await exec('spell:cordon-of-arrows', {
      targets: ['c'], positions: { c: { col: 2, row: 2 } },
    });
    const cz = cordon.zone?.results?.[0]?.zone;
    res.cordonZone = cz?.type === 'custom'
      && cz?.cells?.length === 169
      && cz?.damage?.dice === '1d6'
      && cz?.damage?.damageType === '穿刺'
      && cz?.damage?.save?.ability === 'dexterity'
      && cz?.damage?.save?.dc === 13
      && cz?.damage?.save?.onSuccess === 'none'
      && cz?.durationRounds === 0;
    const tsunami = await exec('spell:tsunami', {
      targets: ['c'], positions: { c: { col: 1, row: 1 } },
    });
    const tz = tsunami.zone?.results?.[0]?.zone;
    res.tsunamiZone = tz?.type === 'custom'
      && tz?.cells?.length === 121
      && tz?.damage?.dice === '6d10'
      && tz?.damage?.damageType === '钝击'
      && tz?.damage?.save?.ability === 'strength'
      && tz?.damage?.save?.dc === 13
      && tz?.damage?.save?.onSuccess === 'half'
      && tz?.durationRounds === 6
      && tz?.movable === true;

    // M3-A 可移动/持续伤害区域
    const mb = await exec('spell:moonbeam', { targets: ['c'], positions: { c: { col: 2, row: 2 } } });
    const mbz = mb.zone?.results?.[0]?.zone;
    res.moonbeamZone = mbz?.cells?.length === 9
      && mbz?.damage?.dice === '2d10'
      && mbz?.damage?.damageType === '光耀'
      && mbz?.damage?.save?.ability === 'constitution'
      && mbz?.damage?.save?.onSuccess === 'half'
      && mbz?.durationRounds === 10
      && mbz?.movable === true;
    const fsph = await exec('spell:flaming-sphere', { targets: ['c'], positions: { c: { col: 1, row: 1 } } });
    const fz = fsph.zone?.results?.[0]?.zone;
    res.flamingSphereZone = fz?.cells?.length === 9
      && fz?.damage?.dice === '2d6'
      && fz?.damage?.damageType === '火焰'
      && fz?.damage?.save?.ability === 'dexterity'
      && fz?.damage?.save?.onSuccess === 'half'
      && fz?.durationRounds === 10
      && fz?.movable === true;
    const clt = await exec('spell:call-lightning', { targets: ['c'], positions: { c: { col: 1, row: 1 } } });
    const clz = clt.zone?.results?.[0]?.zone;
    res.callLightningZone = clz?.cells?.length === 9
      && clz?.damage?.dice === '3d10'
      && clz?.damage?.damageType === '闪电'
      && clz?.damage?.save?.ability === 'dexterity'
      && clz?.damage?.save?.onSuccess === 'half'
      && clz?.movable === false;
    const ck = await exec('spell:cloudkill', { targets: ['c'], positions: { c: { col: 3, row: 3 } } });
    const ckz = ck.zone?.results?.[0]?.zone;
    res.cloudkillZone = ckz?.cells?.length === 81
      && ckz?.damage?.dice === '5d8'
      && ckz?.damage?.damageType === '毒素'
      && ckz?.damage?.save?.ability === 'constitution'
      && ckz?.damage?.save?.onSuccess === 'half'
      && ckz?.durationRounds === 10
      && ckz?.movable === true;
    const ip = await exec('spell:insect-plague', { targets: ['c'], positions: { c: { col: 3, row: 3 } } });
    const ipz = ip.zone?.results?.[0]?.zone;
    res.insectPlagueZone = ipz?.cells?.length === 81
      && ipz?.damage?.dice === '4d10'
      && ipz?.damage?.damageType === '穿刺'
      && ipz?.damage?.save?.ability === 'constitution'
      && ipz?.damage?.save?.onSuccess === 'half'
      && ipz?.durationRounds === 10
      && ipz?.movable === false;
    const sg = await exec('spell:spirit-guardians', { targets: ['c'], positions: { c: { col: 2, row: 2 } } });
    const sgz = sg.zone?.results?.[0]?.zone;
    res.spiritGuardiansZone = sgz?.cells?.length === 49
      && sgz?.damage?.dice === '3d8'
      && sgz?.damage?.damageType === '光耀'
      && sgz?.damage?.save?.ability === 'wisdom'
      && sgz?.damage?.save?.onSuccess === 'half'
      && sgz?.durationRounds === 10
      && sgz?.movable === true;
    const ic = await exec('spell:incendiary-cloud', { targets: ['c'], positions: { c: { col: 3, row: 3 } } });
    const icz = ic.zone?.results?.[0]?.zone;
    res.incendiaryCloudZone = icz?.cells?.length === 81
      && icz?.damage?.dice === '10d8'
      && icz?.damage?.damageType === '火焰'
      && icz?.damage?.save?.ability === 'dexterity'
      && icz?.damage?.save?.onSuccess === 'half'
      && icz?.durationRounds === 10
      && icz?.movable === true;
    const wof = await exec('spell:wall-of-fire', { area: { origin: { col: 0, row: 2 }, direction: 'E', selfOriginated: false } });
    const wofz = wof.zone?.results?.[0]?.zone;
    res.wallOfFireZone = Array.isArray(wofz?.cells) && wofz.cells.length >= 10 && wofz.cells.length <= 14
      && wofz?.damage?.dice === '5d8'
      && wofz?.damage?.damageType === '火焰'
      && wofz?.damage?.save?.ability === 'dexterity'
      && wofz?.damage?.save?.onSuccess === 'half'
      && wofz?.durationRounds === 10
      && wofz?.movable === false;
    const bb = await exec('spell:blade-barrier', { area: { origin: { col: 0, row: 2 }, direction: 'E', selfOriginated: false } });
    const bbz = bb.zone?.results?.[0]?.zone;
    res.bladeBarrierZone = Array.isArray(bbz?.cells) && bbz.cells.length >= 18 && bbz.cells.length <= 22
      && bbz?.damage?.dice === '6d10'
      && bbz?.damage?.damageType === '挥砍'
      && bbz?.damage?.save?.ability === 'dexterity'
      && bbz?.damage?.save?.onSuccess === 'half';
    const wt = await exec('spell:wall-of-thorns', { area: { origin: { col: 0, row: 2 }, direction: 'E', selfOriginated: false } });
    const wtz = wt.zone?.results?.[0]?.zone;
    res.wallOfThornsZone = Array.isArray(wtz?.cells) && wtz.cells.length >= 10 && wtz.cells.length <= 14
      && wtz?.damage?.dice === '7d8'
      && wtz?.damage?.damageType === '挥砍'
      && wtz?.damage?.save?.ability === 'dexterity'
      && wtz?.damage?.save?.onSuccess === 'half';
    const ev = await exec("spell:evard's-black-tentacles", { area: { origin: { col: 2, row: 2 }, direction: 'E', selfOriginated: false } });
    const evz = ev.zone?.results?.[0]?.zone;
    res.evardsZone = Array.isArray(evz?.cells) && evz.cells.length >= 16 && evz.cells.length <= 22
      && evz?.damage?.dice === '3d6'
      && evz?.damage?.damageType === '钝击'
      && evz?.damage?.save?.ability === 'dexterity'
      && evz?.damage?.save?.onSuccess === 'half'
      && evz?.statusOnFail === 'restrained'
      && evz?.durationRounds === 10;
    const cw = await exec('spell:control-water', { targets: ['c'], positions: { c: { col: 3, row: 3 } } });
    const cwz = cw.zone?.results?.[0]?.zone;
    res.controlWaterZone = cwz?.cells?.length === 9
      && cwz?.damage?.dice === '2d8'
      && cwz?.damage?.damageType === '钝击'
      && cwz?.damage?.save?.ability === 'strength'
      && cwz?.damage?.save?.onSuccess === 'half'
      && cwz?.statusOnFail === 'restrained';
    res.zoneStatusHelper = zoneRules.zoneStatusOnEvent({ save: { success: false } }, { statusOnFail: 'restrained' }) === 'restrained'
      && zoneRules.zoneStatusOnEvent({ save: { success: true } }, { statusOnFail: 'restrained' }) === null
      && zoneRules.zoneStatusOnEvent({ save: { success: false } }, { statusOnFail: '' }) === null
      && zoneRules.zoneStatusOnEvent({}, { statusOnFail: 'restrained' }) === null;
    const pkFail = await exec('spell:phantasmal-killer', { saveRolls: [1] });
    const pkf = pkFail.fright?.results?.[0]?.flowStatus?.save;
    res.phantomFail = pkf?.ability === 'wisdom'
      && pkf?.endsOnSuccess === true
      && pkf?.failDamage?.expr === '4d10'
      && pkf?.failDamage?.damageType === '心灵';
    const pkPass = await exec('spell:phantasmal-killer', { saveRolls: [20] });
    res.phantomPass = !pkPass.fright;
    const woi = await exec('spell:wall-of-ice', { area: { origin: { col: 0, row: 2 }, direction: 'E', selfOriginated: false } });
    const woiz = woi.zone?.results?.[0]?.zone;
    res.wallOfIceZone = Array.isArray(woiz?.cells) && woiz.cells.length >= 18 && woiz.cells.length <= 22
      && woiz?.damage?.dice === '10d6'
      && woiz?.damage?.damageType === '寒冷'
      && woiz?.damage?.save?.ability === 'dexterity'
      && woiz?.damage?.save?.onSuccess === 'half'
      && woiz?.movable === false;

    const srAll = await exec('spell:scorching-ray', { slot: 2, attackRolls: [20, 20, 20] });
    res.scorchingAll = srAll.attack?.segments === 3
      && srAll.attack?.results?.[0]?.hitCount === 3
      && srAll.dmg?.results?.[0]?.effectValue === 6
      && srAll.dmg?.results?.[0]?.damageType === '火焰';
    const srMixed = await exec('spell:scorching-ray', { slot: 2, attackRolls: [20, 1, 20] });
    res.scorchingMixed = srMixed.attack?.results?.[0]?.hitCount === 2
      && srMixed.dmg?.results?.[0]?.effectValue === 4;
    const srUp = await exec('spell:scorching-ray', { slot: 4, attackRolls: [20, 20, 20, 20, 20] });
    res.scorchingUpcast = srUp.attack?.segments === 5
      && srUp.attack?.results?.[0]?.hitCount === 5
      && srUp.dmg?.results?.[0]?.effectValue === 10;
    const eb = await exec('spell:eldritch-blast', { attackRolls: [20] });
    res.eldritchBase = eb.attack?.segments === 1
      && eb.dmg?.results?.[0]?.effectValue === 1
      && eb.dmg?.results?.[0]?.damageType === '力场';
    const rsHit = await exec('spell:ray-of-sickness', { attackRolls: [20], saveRolls: [1] });
    res.raySicknessHit = rsHit.dmg?.results?.[0]?.effectValue === 2 && !!rsHit.poison;
    const rsMiss = await exec('spell:ray-of-sickness', { attackRolls: [1] });
    res.raySicknessMiss = !rsMiss.dmg && !rsMiss.poison;

    // ── B5 武器增益（被动子族）：编译节点产物 + 只读派生引擎 ──
    const df = await exec('spell:divine-favor', { targets: ['c'] });
    const dfRes = df.buff?.results?.[0];
    const dfCfg = dfRes?.statusEffects?.[0]?.config;
    res.wbDivineFavor = dfRes?.statusId === 'weapon_buff' && dfRes?.targetId === 'c'
      && dfCfg?.extraDice?.dice === '1d4' && dfCfg?.extraDice?.damageType === '光耀';

    const hm = await exec("spell:hunter's-mark", { targets: ['t'] });
    const hmRes = hm.buff?.results?.[0];
    const hmCfg = hmRes?.statusEffects?.[0]?.config;
    res.wbHuntersMark = hmRes?.targetId === 'c' && hmCfg?.targetId === 't'
      && hmCfg?.extraDice?.dice === '1d6' && hmCfg?.extraDice?.damageType === '';

    const hx = await exec('spell:hex', { targets: ['t'] });
    const hxCfg = hx.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbHex = hxCfg?.targetId === 't' && hxCfg?.extraDice?.damageType === '暗蚀';

    const mw = await exec('spell:magic-weapon', { targets: ['t'] });
    const mwCfg = mw.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbMagicWeapon = mwCfg?.attackBonus === 1 && mwCfg?.flatDamage === 1;

    const ew = await exec('spell:elemental-weapon', { targets: ['t'] });
    const ewCfg = ew.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbElementalWeapon = ewCfg?.attackBonus === 1 && ewCfg?.extraDice?.dice === '1d4'
      && ewCfg?.extraDice?.damageType === '火焰';

    const cm = await exec("spell:crusader's-mantle", { targets: ['c', 't'] });
    const cmResults = cm.buff?.results ?? [];
    res.wbCrusadersMantle = cmResults.length === 2 && cmResults.every(
      (r) => r.statusId === 'weapon_buff' && r.statusEffects?.[0]?.config?.extraDice?.damageType === '光耀',
    );

    const fb = await exec('spell:flame-blade', { targets: ['c'] });
    const fbCfg = fb.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbFlameBlade = fb.buff?.results?.[0]?.statusId === 'weapon_buff'
      && fbCfg?.weaponDiceOverride === '3d6' && fbCfg?.damageTypeOverride === '火焰'
      && fbCfg?.appliesTo === 'melee';

    const sh = await exec('spell:shillelagh', { targets: ['c'] });
    const shCfg = sh.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbShillelagh = shCfg?.weaponDiceOverride === '1d8' && shCfg?.appliesTo === 'melee'
      && !shCfg?.damageTypeOverride;

    const la = await exec('spell:lightning-arrows', { targets: ['c'] });
    const laCfg = la.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbLightningArrows = laCfg?.extraDice?.dice === '4d8' && laCfg?.extraDice?.damageType === '闪电'
      && laCfg?.damageTypeOverride === '闪电' && laCfg?.appliesTo === 'ranged';

    // 只读派生引擎：应用状态实例后校验攻击加值 / 附加骰 / 目标标记 / 攻击方式过滤
    const wb = await import('/src/data/weaponBuffRules.ts');
    const sm = await import('/src/data/statusManager.ts');
    const applyTest = (targetId, cfg) => sm.globalStatusManager.applyEffect(
      targetId, 'weapon_buff', 'combat', undefined,
      { instanceEffects: [{ id: 'probe', type: 'weapon_buff', target: 'self', config: cfg }] },
    ).instanceId;
    const idAtk = applyTest('c', { attackBonus: 1, flatDamage: 1 });
    res.wbAtkBonus = wb.getWeaponAttackBonus('c', 'melee') === 1;
    res.wbFlatRider = wb.buildWeaponBuffRiderOptions('c', 't', 'melee')
      .some((o) => o.autoApply === true && o.flatDamage === 1);
    sm.globalStatusManager.declareEnd(idAtk);
    res.wbAtkCleared = wb.getWeaponAttackBonus('c', 'melee') === 0;

    const idMark = applyTest('c', { extraDice: { dice: '1d6', damageType: '' }, targetId: 't' });
    res.wbMarkHit = wb.getWeaponDamageBuffs('c', 't', 'melee').extraParts.length === 1;
    res.wbMarkMiss = wb.getWeaponDamageBuffs('c', 't2', 'melee').extraParts.length === 0;
    sm.globalStatusManager.declareEnd(idMark);

    const idRanged = applyTest('c', { extraDice: { dice: '1d4', damageType: '闪电' }, appliesTo: 'ranged' });
    res.wbRangedOnly = wb.getWeaponDamageBuffs('c', 't', 'ranged').extraParts.length === 1
      && wb.getWeaponDamageBuffs('c', 't', 'melee').extraParts.length === 0;
    sm.globalStatusManager.declareEnd(idRanged);

    const idDice = applyTest('c', { weaponDiceOverride: '3d6', damageTypeOverride: '火焰', appliesTo: 'melee' });
    res.wbDiceOverride = wb.getWeaponDiceOverride('c', 'melee') === '3d6'
      && wb.getWeaponDiceOverride('c', 'ranged') === undefined;
    res.wbTypeOverride = wb.getWeaponDamageTypeOverride('c', 'melee') === '火焰'
      && wb.getWeaponDamageTypeOverride('c', 'ranged') === undefined;
    sm.globalStatusManager.declareEnd(idDice);

    // ── B5 斩击子族：编译产物（豁免 / oneShot / 升环骰）──
    const esSm = await exec('spell:ensnaring-strike', { targets: ['c'] });
    const esSmCfg = esSm.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbEnsnaring = esSmCfg?.save?.abilityLabel === '力量' && esSmCfg?.save?.failStatus === 'restrained'
      && esSmCfg?.oneShot === true && !esSmCfg?.extraDice;

    const wsSm = await exec('spell:wrathful-smite', { targets: ['c'] });
    const wsSmCfg = wsSm.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbWrathful = wsSmCfg?.extraDice?.dice === '1d6' && wsSmCfg?.extraDice?.damageType === '心灵'
      && wsSmCfg?.save?.failStatus === 'frightened' && wsSmCfg?.appliesTo === 'melee' && wsSmCfg?.oneShot === true;

    const tsSm = await exec('spell:thunderous-smite', { targets: ['c'] });
    const tsSmCfg = tsSm.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbThunderous = tsSmCfg?.extraDice?.dice === '2d6' && tsSmCfg?.extraDice?.damageType === '雷鸣'
      && tsSmCfg?.save?.failStatus === 'prone' && tsSmCfg?.oneShot === true;
    const tsSmUp = await exec('spell:thunderous-smite', { targets: ['c'], slot: 3 });
    res.wbThunderousUpcast = tsSmUp.buff?.results?.[0]?.statusEffects?.[0]?.config?.extraDice?.dice === '4d6';

    const bsSm = await exec('spell:branding-smite', { targets: ['c'] });
    const bsSmCfg = bsSm.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbBranding = bsSmCfg?.extraDice?.dice === '2d6' && bsSmCfg?.extraDice?.damageType === '光耀'
      && !bsSmCfg?.save && bsSmCfg?.oneShot === true && !!bsSmCfg?.residualTodo;

    const blSm = await exec('spell:blinding-smite', { targets: ['c'] });
    const blSmCfg = blSm.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbBlinding = blSmCfg?.extraDice?.dice === '3d8' && blSmCfg?.save?.failStatus === 'blinded'
      && blSmCfg?.oneShot === true;

    const sgSm = await exec('spell:staggering-smite', { targets: ['c'] });
    const sgSmCfg = sgSm.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbStaggering = sgSmCfg?.extraDice?.dice === '4d6' && sgSmCfg?.save?.abilityLabel === '感知'
      && !sgSmCfg?.save?.failStatus && sgSmCfg?.oneShot === true;

    const bnSm = await exec('spell:banishing-smite', { targets: ['c'] });
    const bnSmCfg = bnSm.buff?.results?.[0]?.statusEffects?.[0]?.config;
    res.wbBanishing = bnSmCfg?.extraDice?.dice === '5d10' && bnSmCfg?.extraDice?.damageType === '力场'
      && !bnSmCfg?.save && bnSmCfg?.oneShot === true && !!bnSmCfg?.residualTodo;

    // ── 斩击落地：命中豁免失败挂状态 + oneShot 解消（数据级直调）──
    const combatStore = (await import('/src/data/combatStore.ts')).default;
    const rec = combatStore.create('probe-smite', [
      { name: 'A', maxHp: 50, currentHp: 50, strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, proficiencyBonus: 2, actions: 1 },
      { name: 'B', maxHp: 100, currentHp: 100, strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, proficiencyBonus: 2, actions: 1 },
    ]);
    const [atk, def] = rec.combatants;
    const smiteInst = applyTest(atk.id, {
      extraDice: { dice: '2d6', damageType: '雷鸣' },
      save: { abilityLabel: '力量', dc: 13, failStatus: 'prone', failLabel: '倒地', durationRounds: 2, todo: '倒地待办' },
      oneShot: true,
      spellName: '雷鸣斩',
    });
    const smiteOpt = wb.buildWeaponBuffRiderOptions(atk.id, def.id, 'melee')
      .find((o) => o.weaponBuffInstanceId === smiteInst);
    res.smiteRiderHasSave = !!smiteOpt?.save && smiteOpt.save.dc === 13 && smiteOpt.damage?.dice === '2d6';
    const smiteLines = wb.applyWeaponBuffRiderEffects(rec, atk, def, [
      { featureName: smiteOpt?.featureName, weaponBuffInstanceId: smiteInst, saveResult: 'fail' },
    ], 0, { targetAlive: true });
    res.smiteFailAppliesStatus = sm.globalStatusManager.getActiveStatuses(def.id, 'combat')
      .some((i) => i.definitionId === 'prone');
    res.smiteOneShotDischarged = !sm.globalStatusManager.getActiveStatuses(atk.id, 'combat')
      .some((i) => i.instanceId === smiteInst);
    res.smiteLineLogged = Array.isArray(smiteLines) && smiteLines.length === 1 && /倒地/.test(smiteLines[0]);

    // ── 时效强化（consumeOnNextHit）：下次命中固定伤害 + 消费（数据级）──
    const idNext = applyTest(atk.id, { flatDamage: 5, flatDamageType: '火焰', consumeOnNextHit: true, spellName: '伤害强化' });
    res.nextHitListed = wb.getNextHitDamageBuffs(atk.id, def.id, 'melee')
      .some((b) => b.instanceId === idNext && b.amount === 5 && b.damageType === '火焰');
    const endedOnce = wb.consumeNextHitBuff(idNext);
    res.nextHitConsumed = endedOnce === true
      && !sm.globalStatusManager.getActiveStatuses(atk.id, 'combat').some((i) => i.instanceId === idNext);
    res.nextHitGone = wb.getNextHitDamageBuffs(atk.id, def.id, 'melee').length === 0;

    const idCharges = applyTest(atk.id, { flatDamage: 3, consumeOnNextHit: true, charges: 2, spellName: '双次强化' });
    const dec = wb.consumeNextHitBuff(idCharges);
    res.chargesDecrement = dec === false && wb.getNextHitDamageBuffs(atk.id, def.id, 'melee').length === 1;
    wb.consumeNextHitBuff(idCharges);
    res.chargesExhausted = !sm.globalStatusManager.getActiveStatuses(atk.id, 'combat').some((i) => i.instanceId === idCharges);

    // ── 时效强化端到端：批处理两连击，仅首个命中折入 +7 火焰，随后解消 ──
    const { applyTurnCommit } = await import('/src/lib/turnCommitApply.ts');
    const rec2 = combatStore.create('probe-next-hit', [
      { name: 'PA', isPc: true, maxHp: 50, currentHp: 50, ac: 15, strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, proficiencyBonus: 2, actions: 1 },
      { name: 'PB', maxHp: 200, currentHp: 200, ac: 10, strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, proficiencyBonus: 2, actions: 1 },
    ]);
    const [pa, pb] = rec2.combatants;
    const applyDmg = ({ targetId, amount }) => {
      const live = combatStore.get(rec2.id) ?? rec2;
      const t = live.combatants.find((c) => c.id === targetId);
      if (!t) return null;
      const oldHp = t.currentHp;
      const newHp = Math.max(0, oldHp - Math.max(0, Math.floor(amount)));
      combatStore.update(rec2.id, {
        combatants: live.combatants.map((c) => (c.id === targetId ? { ...c, currentHp: newHp, isDead: newHp <= 0 } : c)),
        updatedAt: Date.now(),
      });
      return { damage: oldHp - newHp, oldHp, newHp };
    };
    const noop = () => {};
    const nextBuff = applyTest(pa.id, { flatDamage: 7, flatDamageType: '火焰', consumeOnNextHit: true, spellName: 'DM强化' });
    const req2 = {
      requestId: 'probe-r1', round: 1, combatantId: pa.id, baseSeq: 0,
      action: { ops: [
        { kind: 'attack', weaponChildId: null, weaponName: '拳', targetId: pb.id, targetName: 'PB', d20: 15, bonus: 5, hit: true, critical: false, damage: { amount: 10, type: '钝击' }, roundText: '攻1' },
        { kind: 'attack', weaponChildId: null, weaponName: '拳', targetId: pb.id, targetName: 'PB', d20: 15, bonus: 5, hit: true, critical: false, damage: { amount: 10, type: '钝击' }, roundText: '攻2' },
      ] },
    };
    const r2 = applyTurnCommit({ record: rec2, request: req2, currentRound: 1, applyDamage: applyDmg, consumeAction: noop, consumeBonusAction: noop, advanceTurn: noop });
    const pbNow = (combatStore.get(rec2.id) ?? rec2).combatants.find((c) => c.id === pb.id);
    // 两击基础 10+10 + 首个命中折入 7（无抗性）=27；次击不再叠加 → 200-27=173
    res.nextHitE2E = r2.ok === true && pbNow.currentHp === 173;
    res.nextHitE2EConsumed = !sm.globalStatusManager.getActiveStatuses(pa.id, 'combat').some((i) => i.instanceId === nextBuff);

    return res;
  });

  check('cantrip: save success skips damage', run.sfPassNoDmg === true, run.sfPassNoDmg);
  check('cantrip: save fail deals 1d8', run.sfFailDmg === true, run.sfFailDmg);
  check('fireball: half on save (4 dmg)', run.fbHalf === true, run.fbHalf);
  check('fireball: upcast 5th = 10d6', run.fbUpcast === true, run.fbUpcast);
  check('ice-storm: multi-type half (3 dmg)', run.iceStorm === true, run.iceStorm);
  check('flame-strike: multi-type half/full', run.flameStrike === true, run.flameStrike);
  check('meteor-swarm: multi-type full (40 dmg)', run.meteorSwarm === true, run.meteorSwarm);
  check('guardian-of-faith: fixed 20 half/full', run.guardianOfFaith === true, run.guardianOfFaith);
  check('disintegrate: 10d6+40 / upcast 13d6+40', run.disintegrate === true, run.disintegrate);
  check('finger-of-death: 7d8+30 half/full', run.fingerOfDeath === true, run.fingerOfDeath);
  check('sunbeam: 6d8 radiant + blinded untilNextTurn', run.sunbeam === true, run.sunbeam);
  check('sunburst: 12d6 radiant + blinded 10r save', run.sunburst === true, run.sunburst);
  check('destructive-wave: multi-type + prone', run.destructiveWave === true, run.destructiveWave);
  check('hail-of-thorns: attack then save burst', run.hailOfThorns === true, run.hailOfThorns);
  check('circle of death: +2d6 per slot', run.codScale === true, run.codScale);
  check('wind wall: 3d8 tier', run.wwTier === true, run.wwTier);
  check('chain lightning: per-target half', run.clMixed === true, run.clMixed);

  const TIER_EXPECT = {
    'spell:sacred-flame': ['4d8', '3d8', '2d8', '1d8'],
    'spell:vicious-mockery': ['4d4', '3d4', '2d4', '1d4'],
    'spell:poison-spray': ['4d12', '3d12', '2d12', '1d12'],
  };
  for (const [id, expected] of Object.entries(TIER_EXPECT)) {
    const got = (out.flows[id]?.tiers ?? []).map((t) => t.value);
    check(`${id} cantrip tiers`, JSON.stringify(got) === JSON.stringify(expected), got);
  }
  check('vicious mockery: fail deals 1d4', run.vmFailDmg === true, run.vmFailDmg);
  check('ray of frost: hit deals 1d8', run.rfHit === true, run.rfHit);
  check('ray of frost: miss skips damage', run.rfMiss === true, run.rfMiss);
  check('thorn whip: hit applies pull', run.twPull === true, run.twPull);
  check('attack spells: upcast dice', run.attackUpcast === true, run.attackUpcast);
  check('chromatic orb: 3d8 default acid + upcast', run.chromaticOrb === true, run.chromaticOrb);
  check('chromatic orb: damage type override', run.chromaticChoice === true, run.chromaticChoice);
  check('witch bolt: repeat 1d12 link, miss skips', run.witchBolt === true, run.witchBolt);
  check('aura of vitality: bonus repeat 2d6, upcast 4d6', run.auraVitality === true, run.auraVitality);
  check('weapon buff: divine favor 1d4 radiant (self)', run.wbDivineFavor === true, run.wbDivineFavor);
  check('weapon buff: hunter\'s mark 1d6 marked target', run.wbHuntersMark === true, run.wbHuntersMark);
  check('weapon buff: hex 1d6 necrotic marked', run.wbHex === true, run.wbHex);
  check('weapon buff: magic weapon +1/+1', run.wbMagicWeapon === true, run.wbMagicWeapon);
  check('weapon buff: elemental weapon +1/1d4 fire', run.wbElementalWeapon === true, run.wbElementalWeapon);
  check('weapon buff: crusader\'s mantle multi 1d4 radiant', run.wbCrusadersMantle === true, run.wbCrusadersMantle);
  check('weapon buff reader: attack bonus applied+cleared', run.wbAtkBonus === true && run.wbAtkCleared === true, { on: run.wbAtkBonus, cleared: run.wbAtkCleared });
  check('weapon buff reader: flat damage auto rider', run.wbFlatRider === true, run.wbFlatRider);
  check('weapon buff reader: mark filters by target', run.wbMarkHit === true && run.wbMarkMiss === true, { hit: run.wbMarkHit, miss: run.wbMarkMiss });
  check('weapon buff reader: ranged-only filter', run.wbRangedOnly === true, run.wbRangedOnly);
  check('weapon buff: flame-blade 3d6 fire melee dice-override', run.wbFlameBlade === true, run.wbFlameBlade);
  check('weapon buff: shillelagh 1d8 melee dice-override', run.wbShillelagh === true, run.wbShillelagh);
  check('weapon buff: lightning-arrows 4d8 ranged type-override', run.wbLightningArrows === true, run.wbLightningArrows);
  check('weapon buff reader: dice override melee-only', run.wbDiceOverride === true, run.wbDiceOverride);
  check('weapon buff reader: type override melee-only', run.wbTypeOverride === true, run.wbTypeOverride);
  check('smite: ensnaring strike STR save restrained oneShot', run.wbEnsnaring === true, run.wbEnsnaring);
  check('smite: wrathful 1d6 psychic WIS frightened melee', run.wbWrathful === true, run.wbWrathful);
  check('smite: thunderous 2d6 thunder STR prone', run.wbThunderous === true, run.wbThunderous);
  check('smite: thunderous upcast 3rd = 4d6', run.wbThunderousUpcast === true, run.wbThunderousUpcast);
  check('smite: branding 2d6 radiant no-save residual', run.wbBranding === true, run.wbBranding);
  check('smite: blinding 3d8 radiant CON blinded', run.wbBlinding === true, run.wbBlinding);
  check('smite: staggering 4d6 psychic WIS todo-only', run.wbStaggering === true, run.wbStaggering);
  check('smite: banishing 5d10 force no-save residual', run.wbBanishing === true, run.wbBanishing);
  check('smite apply: fail attaches prone status', run.smiteFailAppliesStatus === true, run.smiteFailAppliesStatus);
  check('smite apply: oneShot discharged after hit', run.smiteOneShotDischarged === true, run.smiteOneShotDischarged);
  check('smite apply: rider carries save', run.smiteRiderHasSave === true, run.smiteRiderHasSave);
  check('smite apply: turn log recorded', run.smiteLineLogged === true, run.smiteLineLogged);
  check('next-hit: buff listed with flat+type', run.nextHitListed === true, run.nextHitListed);
  check('next-hit: consumed once and gone', run.nextHitConsumed === true && run.nextHitGone === true, run.nextHitConsumed && run.nextHitGone);
  check('next-hit: charges decrement then exhaust', run.chargesDecrement === true && run.chargesExhausted === true, run.chargesDecrement && run.chargesExhausted);
  check('next-hit: batch folds only first hit (+7) and consumes', run.nextHitE2E === true && run.nextHitE2EConsumed === true, `${run.nextHitE2E}/${run.nextHitE2EConsumed}`);

  // ── P0 引擎：状态挂载/移除、持续结算规划、区域骰式+豁免 ──
  const p0 = await page.evaluate(async () => {
    const { flowCompiler } = await import('/src/lib/flowCompiler.ts');
    const statusLibrary = (await import('/src/data/statusLibrary.ts')).default;
    const { globalStatusManager } = await import('/src/data/statusManager.ts');
    const { planStatusTurn, markStatusTurn } = await import('/src/data/statusFlowRules.ts');
    const { computeZoneDamage } = await import('/src/data/zoneRules.ts');

    const caster = {
      id: 'c', name: 'Caster', maxHp: 50, currentHp: 50,
      strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 18,
      proficiencyBonus: 2, spellcasting: { dc: 13 },
    };
    const target = {
      id: 't', name: 'Target', maxHp: 100, currentHp: 100,
      strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10,
      proficiencyBonus: 2,
    };
    const pos = (i) => ({ x: 100, y: 100 + i * 80 });
    const buildFlow = (id, steps) => ({
      id,
      name: id,
      category: 'spell',
      spellId: id.slice('spell:'.length),
      publishedVersion: 1,
      nodes: [{ id: 'cast_start', type: 'cast_start', label: 'start', config: {}, position: pos(0) },
        ...steps.map((st, i) => ({ ...st, position: pos(i + 1) })),
        { id: 'end', type: 'cast_end', label: 'end', config: {}, position: pos(steps.length + 1) }],
      edges: [{ from: 'cast_start', to: steps[0].id, trigger: 'on_complete' },
        ...steps.slice(0, -1).map((st, i) => ({ from: st.id, to: steps[i + 1].id, trigger: 'on_complete' })),
        { from: steps[steps.length - 1].id, to: 'end', trigger: 'on_complete' }],
    });
    const exec = async (flow, opts = {}) => {
      const ctx = {
        casterId: 'c', spellId: flow.spellId, targets: opts.targets ?? ['t'],
        results: new Map(), stateSnapshot: {}, log: [], combatants: { c: caster, t: target },
      };
      await flowCompiler.executeFlow(flow, ctx, () => 10);
      return ctx;
    };

    const statusFlow = buildFlow('spell:p0-status', [
      { id: 'target', type: 'select_target', label: 'target', config: { mode: 'single', maxCount: 1 } },
      { id: 'status', type: 'apply_effect', label: 'status', config: {
        effectType: 'status', statusId: 'restrained', durationRounds: 2,
        statusTickExpr: '1d6', statusTickDamageType: 'fire', statusTickTiming: 'turn_end',
        statusSaveAbility: 'strength', statusSaveDC: 13, statusSaveEnds: true,
      } },
    ]);
    const statusCtx = await exec(statusFlow);
    const statusOut = statusCtx.results.get('status');
    const statusRes = statusOut?.results?.[0];

    const removeFlow = buildFlow('spell:p0-remove', [
      { id: 'target', type: 'select_target', label: 'target', config: { mode: 'single', maxCount: 1 } },
      { id: 'rm', type: 'apply_effect', label: 'rm', config: {
        effectType: 'remove_status', statusRemoveIds: 'restrained, prone',
      } },
    ]);
    const removeCtx = await exec(removeFlow);
    const removeRes = removeCtx.results.get('rm')?.results?.[0];

    const fakeInst = {
      instanceId: 'i1', definitionId: 'restrained', targetId: 't',
      metadata: { flowStatus: {
        tick: { timing: 'turn_end', expr: '1d6', damageType: '火焰' },
        save: { ability: 'strength', dc: 13, endsOnSuccess: true },
      } },
    };
    const planEnd = planStatusTurn(fakeInst, 'turn_end', 3);
    const planStart = planStatusTurn(fakeInst, 'turn_start', 3);
    const marked = { ...fakeInst, metadata: { flowStatus: markStatusTurn(fakeInst, { ticked: true, saved: true, round: 3 }) } };
    const planAgain = planStatusTurn(marked, 'turn_end', 3);

    const zoneBase = {
      id: 'z1', label: '火墙', cells: ['1,1'], createdRound: 1,
      damage: { amount: 0, dice: '2d6', damageType: '火焰', magical: false,
        save: { ability: 'dexterity', dc: 12, onSuccess: 'half' } },
    };
    const half = computeZoneDamage([zoneBase], target, { col: 1, row: 1 }, 3, 'enter', 'probe', {
      rollDiceExpr: () => 7,
      rollSave: () => ({ roll: 10, bonus: 2, total: 12, success: true }),
    });
    const none = computeZoneDamage([{ ...zoneBase, damage: { ...zoneBase.damage, save: { ...zoneBase.damage.save, onSuccess: 'none' } } }],
      target, { col: 1, row: 1 }, 3, 'enter', 'probe', {
        rollDiceExpr: () => 7,
        rollSave: () => ({ roll: 20, bonus: 2, total: 22, success: true }),
      });
    const dup = computeZoneDamage([{ ...zoneBase, hitRounds: { t: 3 } }], target, { col: 1, row: 1 }, 3, 'enter', 'probe', {
      rollDiceExpr: () => 7,
      rollSave: () => ({ roll: 1, bonus: 2, total: 3, success: false }),
    });

    // no_heal 运行时：施加禁疗后治疗流程应归零且不改 HP
    globalStatusManager.applyEffect('t', 'no_heal', 'combat', 'p0-probe', { durationRounds: 1 });
    const healFlow = buildFlow('spell:p0-heal', [
      { id: 'target', type: 'select_target', label: 'target', config: { mode: 'single', maxCount: 1 } },
      { id: 'heal', type: 'scaled_effect', label: 'heal', config: {
        scaleBy: 'spell_level', baseLevel: 1, baseDice: '2d8', perLevelDice: '0', effectType: 'healing',
      } },
    ]);
    const healCtx = await exec(healFlow);
    const healRes = healCtx.results.get('heal')?.results?.[0];
    for (const inst of globalStatusManager.getActiveStatuses('t', 'combat')) {
      if (inst.definitionId === 'no_heal') globalStatusManager.declareEnd(inst.instanceId);
    }

    return {
      statusMounted: statusRes?.statusId === 'restrained',
      statusTick: statusRes?.flowStatus?.tick?.expr === '1d6' && statusRes?.flowStatus?.tick?.timing === 'turn_end',
      statusSave: statusRes?.flowStatus?.save?.ability === 'strength' && statusRes?.flowStatus?.save?.dc === 13,
      statusDuration: statusRes?.durationRounds === 2,
      removeIds: removeRes?.removedStatusIds,
      planEnd: !!planEnd?.tick && !!planEnd?.save,
      planStartNull: planStart === null,
      planAgainNull: planAgain === null,
      noHeal: !!statusLibrary.get('no_heal')?.effects?.some((e) => e.type === 'healing_block'),
      noHealBlocksHealing: healRes?.finalValue === 0 && healRes?.newHp === 100 && healRes?.effectApplied === true,
      healDebug: healRes ? { finalValue: healRes.finalValue, newHp: healRes.newHp, effectApplied: healRes.effectApplied, oldHp: healRes.oldHp, error: healRes.error, notes: healRes.notes } : null,
      zoneHalf: half?.baseAmount === 3 && half?.amount === 3 && half?.save?.success === true,
      zoneNone: none?.baseAmount === 0 && none?.amount === 0 && none?.resolution === null,
      zoneDup: dup === null,
    };
  });

  check('P0: status mounts by statusId', p0.statusMounted === true, p0.statusMounted);
  check('P0: status tick spec injected', p0.statusTick === true, p0.statusTick);
  check('P0: status repeat save injected', p0.statusSave === true, p0.statusSave);
  check('P0: status duration passed', p0.statusDuration === true, p0.statusDuration);
  check('P0: remove_status emits ids', JSON.stringify(p0.removeIds) === JSON.stringify(['restrained', 'prone']), p0.removeIds);
  check('P0: turn plan has tick+save', p0.planEnd === true, p0.planEnd);
  check('P0: turn_start mismatches turn_end', p0.planStartNull === true, p0.planStartNull);
  check('P0: same round deduped', p0.planAgainNull === true, p0.planAgainNull);
  check('P0: no_heal carries healing_block', p0.noHeal === true, p0.noHeal);
  check('P0: no_heal zeroes healing', p0.noHealBlocksHealing === true, p0.healDebug);
  check('P0: zone dice + save half', p0.zoneHalf === true, p0.zoneHalf);
  check('P0: zone save none negates', p0.zoneNone === true, p0.zoneNone);
  check('P0: zone same-round dedup', p0.zoneDup === true, p0.zoneDup);

  check('B4: cure wounds adds casting modifier', run.cureMod === true, run.cureMod);
  check('B4: cure wounds upcasts dice', run.cureUpcast === true, run.cureUpcast);
  check('B4: healing word 1d4+mod', run.healWord === true, run.healWord);
  check('B4: prayer of healing multi-target', run.prayerMulti === true, run.prayerMulti);
  check('B4: mass healing word multi-target', run.massHealWord === true, run.massHealWord);
  check('B4: mass cure wounds 3d8+mod', run.massCure === true, run.massCure);
  check('B4: heal fixed 70/upcast 80', run.healFixed === true, run.healFixed);
  check('B4: heal clears blinded/deafened', run.healCleanse === true, run.healCleanse);
  check('B4: regenerate 4d8+15', run.regenFixed === true, run.regenFixed);
  check('B4b: false life temp HP scales', run.falseLife === true, run.falseLife);
  check('B4b: mass heal produces 700 pool', run.massHealPool === true, run.massHealPool);
  check('B4b: power word heal restores all HP', run.powerWordHeal === true, run.powerWordHeal);
  check('B4b: power word heal clears control statuses', run.powerWordCleanse === true, run.powerWordCleanse);
  check('B2a: acid splash per-target no-damage on save', run.acidSplash === true, run.acidSplash);
  check('B2a: conjure barrage 3d8 per-target half', run.conjureBarrage === true, run.conjureBarrage);
  check('B2a: conjure volley 8d8 half', run.conjureVolley === true, run.conjureVolley);
  check('B2a: cordon of arrows zone spec', run.cordonZone === true, run.cordonZone);
  check('B2a: tsunami zone spec', run.tsunamiZone === true, run.tsunamiZone);
  check('M3: moonbeam zone (2d10 radiant CON movable)', run.moonbeamZone === true, run.moonbeamZone);
  check('M3: flaming-sphere zone (2d6 fire DEX movable)', run.flamingSphereZone === true, run.flamingSphereZone);
  check('M3: call-lightning zone (3d10 lightning DEX)', run.callLightningZone === true, run.callLightningZone);
  check('M3: cloudkill zone (5d8 poison CON movable)', run.cloudkillZone === true, run.cloudkillZone);
  check('M3: insect-plague zone (4d10 piercing CON)', run.insectPlagueZone === true, run.insectPlagueZone);
  check('M3: spirit-guardians zone (3d8 radiant WIS movable)', run.spiritGuardiansZone === true, run.spiritGuardiansZone);
  check('M3: incendiary-cloud zone (10d8 fire DEX movable)', run.incendiaryCloudZone === true, run.incendiaryCloudZone);
  check('M3: wall-of-fire line zone (60ft 5d8 fire DEX)', run.wallOfFireZone === true, run.wallOfFireZone);
  check('M3: blade-barrier line zone (100ft 6d10 slashing DEX)', run.bladeBarrierZone === true, run.bladeBarrierZone);
  check('M3: wall-of-thorns line zone (60ft 7d8 slashing DEX)', run.wallOfThornsZone === true, run.wallOfThornsZone);
  check("M3: evard's-black-tentacles zone (3d6 bludgeoning DEX + restrained)", run.evardsZone === true, run.evardsZone);
  check('M3: control-water whirlpool zone (2d8 bludgeoning STR + restrained)', run.controlWaterZone === true, run.controlWaterZone);
  check('M3: zoneStatusOnEvent helper gates on failed save', run.zoneStatusHelper === true, run.zoneStatusHelper);
  check('M3: phantasmal-killer status carries repeat-save fail damage (4d10 psychic)', run.phantomFail === true, run.phantomFail);
  check('M3: phantasmal-killer no status on initial save success', run.phantomPass === true, run.phantomPass);
  check('M3: wall-of-ice line zone (10d6 cold DEX half)', run.wallOfIceZone === true, run.wallOfIceZone);
  check('B7: scorching-ray 3 rays all hit -> 3x2d6 fire = 6', run.scorchingAll === true, run.scorchingAll);
  check('B7: scorching-ray partial hit (2/3) -> 2x2d6 = 4', run.scorchingMixed === true, run.scorchingMixed);
  check('B7: scorching-ray upcast slot4 -> 5 rays, 5x2d6 = 10', run.scorchingUpcast === true, run.scorchingUpcast);
  check('B7: eldritch-blast base 1 beam 1d10 force', run.eldritchBase === true, run.eldritchBase);
  check('B7: ray-of-sickness hit -> 2d8 poison + poisoned', run.raySicknessHit === true, run.raySicknessHit);
  check('B7: ray-of-sickness miss -> no damage/status', run.raySicknessMiss === true, run.raySicknessMiss);

  check('local mirror overrides seed', out.localWins === true, out);
  check('override keeps single entry', out.noDuplicate === true, out);

  await browser.close();
  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
