// E2E probe: 成长任务规划/校验/local store 生成（纯数据级）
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
  await ctx.route('**/api/growth-tasks/generate', r => r.fulfill({ json: [] }));
  await ctx.route('**/api/growth-tasks', r => r.fulfill({ json: [] }));

  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });

  const result = await page.evaluate(async () => {
    const [rules, growth, storeModule, seed, optStore, scope] = await Promise.all([
      import('/src/lib/growthTaskRules.ts'),
      import('/src/lib/growthPath.ts'),
      import('/src/data/growthTaskStore.ts'),
      import('/src/data/seedLoader.ts'),
      import('/src/data/optionStore.ts'),
      import('/src/data/libraryScope.ts'),
    ]);
    const raw = (await import('/src/data/options.json')).default;
    const legacyOptions = raw.classes.map((c) => ({ ...c, category: 'class', traits: c.features ?? c.traits ?? [] }));
    const character = (over = {}) => ({
      id: 'growth-probe',
      name: '成长探针',
      profession: { class: '战士' },
      experience: 0,
      level: 1,
      abilities: {
        strength: { score: 15, modifier: 2 },
        dexterity: { score: 12, modifier: 1 },
        constitution: { score: 14, modifier: 2 },
        intelligence: { score: 10, modifier: 0 },
        wisdom: { score: 10, modifier: 0 },
        charisma: { score: 10, modifier: 0 },
      },
      ...over,
    });

    const path = growth.buildGrowthPath(character({ experience: 900 }), legacyOptions);
    const planned = rules.planGrowthTasks({ path, fromLevel: 1, toLevel: 3, existing: [] });
    const withDone = rules.planGrowthTasks({
      path,
      fromLevel: 1,
      toLevel: 3,
      existing: [{ targetLevel: 2, pathVersion: path.pathVersion, status: 'done' }],
    });
    const partial = rules.planGrowthTasks({
      path,
      fromLevel: 1,
      toLevel: 3,
      existing: [{ targetLevel: 2, pathVersion: path.pathVersion, status: 'open' }],
    });
    const otherVersion = rules.planGrowthTasks({
      path,
      fromLevel: 1,
      toLevel: 3,
      existing: [{ targetLevel: 2, pathVersion: 'old-version', status: 'done' }],
    });
    const noop = rules.planGrowthTasks({ path, fromLevel: 3, toLevel: 3, existing: [] });

    const lv3 = path.milestones[2];
    const lv3Items = rules.buildGrowthTaskItems(lv3);
    const asiTaskDraft = rules.planGrowthTasks({ path, fromLevel: 3, toLevel: 4, existing: [] })[0];
    const asiTask = { ...asiTaskDraft, choices: {}, pathSnapshot: asiTaskDraft.pathSnapshot, items: asiTaskDraft.items };
    const okAsi = rules.validateGrowthTaskChoices(character(), asiTask, { abilityScores: { strength: 2 } });
    const badTotal = rules.validateGrowthTaskChoices(character(), asiTask, { abilityScores: { strength: 1, dexterity: 1, constitution: 1 } });
    const overCap = rules.validateGrowthTaskChoices(character({ abilities: { ...character().abilities, strength: { score: 19, modifier: 4 } } }), asiTask, { abilityScores: { strength: 2 } });

    const subclassDraft = planned.find((draft) => draft.targetLevel === 3);
    const subclassTask = { ...subclassDraft, choices: {}, pathSnapshot: subclassDraft.pathSnapshot, items: subclassDraft.items };
    const missingSubclass = rules.validateGrowthTaskChoices(character(), subclassTask, {});
    const invalidSubclass = rules.validateGrowthTaskChoices(character(), subclassTask, { subclass: '不存在的子职' });
    const candidate = lv3Items.find((item) => item.kind === 'subclass')?.options?.[0]?.id;
    const goodSubclass = rules.validateGrowthTaskChoices(character(), subclassTask, { subclass: candidate });

    const wizardPath = growth.buildGrowthPath(character({ profession: { class: '法师' }, experience: 0 }), legacyOptions);
    const wizardDraft = rules.planGrowthTasks({ path: wizardPath, fromLevel: 0, toLevel: 1, existing: [] })[0];
    const wizardTask = { ...wizardDraft, choices: {}, pathSnapshot: wizardDraft.pathSnapshot, items: wizardDraft.items };
    const tooManyCantrips = rules.validateGrowthTaskChoices(character({ profession: { class: '法师' } }), wizardTask, { cantrips: ['a', 'b', 'c', 'd'] });

    storeModule.default.reset();
    const sandbox = storeModule.default.generateForCharacter(character({ isSandbox: true, experience: 900 }), 1, 3);
    const noOptionsYet = storeModule.default.generateForCharacter(character({ experience: 900 }), 1, 3);

    const seedRows = await seed.loadSeed('options');
    scope.setRulebookScope([...new Set(seedRows.map((row) => row.source).filter(Boolean))]);
    seed.subscribeSeed(() => {});
    const options = optStore.optionStore.getAll();
    const generated = storeModule.default.generateForCharacter(character({ experience: 900 }), 1, 3);
    const generatedAgain = storeModule.default.generateForCharacter(character({ experience: 900 }), 1, 3);
    const all = storeModule.default.getAll();
    const lv3Local = all.find((task) => task.targetLevel === 3);

    return {
      planned: planned.map((draft) => ({ target: draft.targetLevel, from: draft.fromLevel, version: draft.pathVersion, items: draft.items.length })),
      withDone: withDone.map((draft) => draft.targetLevel),
      partial: partial.map((draft) => draft.targetLevel),
      otherVersion: otherVersion.map((draft) => draft.targetLevel),
      noopCount: noop.length,
      lv3ItemKinds: lv3Items.map((item) => item.kind),
      subclassRequired: lv3Items.find((item) => item.kind === 'subclass')?.required,
      okAsi: { ok: okAsi.ok, errors: okAsi.errors },
      badTotal: { ok: badTotal.ok, errors: badTotal.errors },
      overCap: { ok: overCap.ok, errors: overCap.errors },
      missingSubclass: { ok: missingSubclass.ok, missing: missingSubclass.missing },
      invalidSubclass: { ok: invalidSubclass.ok, errors: invalidSubclass.errors },
      goodSubclass: { ok: goodSubclass.ok, errors: goodSubclass.errors },
      tooManyCantrips: { ok: tooManyCantrips.ok, errors: tooManyCantrips.errors },
      sandboxCount: sandbox.length,
      noOptionsCount: noOptionsYet.length,
      generatedLevels: generated.map((task) => task.targetLevel),
      generatedAgainCount: generatedAgain.length,
      allCount: all.length,
      localLv3: lv3Local ? { status: lv3Local.status, hasItems: lv3Local.items.length > 0, version: lv3Local.pathVersion } : null,
      optionsCount: options.length,

    };
  }).catch((e) => ({ error: e.message }));

  if (result.error) {
    check('成长任务模块可导入', false, result);
  } else {
    check('1 逐级规划 1→3 生成两级任务', JSON.stringify(result.planned.map((p) => p.target)) === JSON.stringify([2, 3]) && result.planned.every((p) => p.from === 1), result.planned);
    check('2 已存在 done 任务时跳过该等级', JSON.stringify(result.withDone) === JSON.stringify([3]), result.withDone);
    check('3 已存在 open 任务时跳过该等级', JSON.stringify(result.partial) === JSON.stringify([3]), result.partial);
    check('4 路径版本不同时重新生成', JSON.stringify(result.otherVersion) === JSON.stringify([2, 3]), result.otherVersion);
    check('5 目标等级不高于当前时不生成', result.noopCount === 0, result.noopCount);
    check('6 战士 3 级子职业子项必填', result.subclassRequired === true && result.lv3ItemKinds.includes('subclass'), result.lv3ItemKinds);
    check('7 属性提升 +2 合法', result.okAsi.ok === true, result.okAsi);
    check('8 属性提升总和错误被拦截', result.badTotal.ok === false && result.badTotal.errors.some((e) => e.includes('总和')), result.badTotal);
    check('9 属性提升超过 20 被拦截', result.overCap.ok === false && result.overCap.errors.some((e) => e.includes('20')), result.overCap);
    check('10 必填子职业缺失被标记', result.missingSubclass.ok === false && result.missingSubclass.missing.includes('选择子职业'), result.missingSubclass);
    check('11 非法子职业被拦截', result.invalidSubclass.ok === false && result.invalidSubclass.errors.some((e) => e.includes('候选')), result.invalidSubclass);
    check('12 合法子职业通过', result.goodSubclass.ok === true, result.goodSubclass);
    check('13 戏法超过已知数量被拦截', result.tooManyCantrips.ok === false && result.tooManyCantrips.errors.some((e) => e.includes('戏法')), result.tooManyCantrips);
    check('14 沙盒角色不生成任务', result.sandboxCount === 0, result.sandboxCount);
    check('15 选项库未就绪时安全返回空', result.noOptionsCount === 0, result.noOptionsCount);
    check('16 本地生成两级任务', JSON.stringify(result.generatedLevels) === JSON.stringify([2, 3]), result.generatedLevels);
    check('17 重复生成幂等', result.generatedAgainCount === 0, result.generatedAgainCount);
    check('18 本地任务含子项与路径版本', result.allCount === 2 && result.localLv3?.hasItems === true && result.localLv3?.version?.startsWith('growth-path-v1'), result.localLv3);
  }

  await browser.close();
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILED'} — pass=${pass} fail=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
