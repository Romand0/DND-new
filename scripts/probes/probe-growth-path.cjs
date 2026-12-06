// E2E probe: 角色成长路径纯函数（职业表/子职业/法术位/等级派生/数据缺失/确定性）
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
    const growth = await import('/src/lib/growthPath.ts');
    const legacyCatalog = await import('/src/data/subclasses.ts');
    const experience = await import('/src/lib/experience.ts');
    const rawModule = await import('/src/data/options.json');
    const raw = rawModule.default ?? rawModule;
    const seed = await import('/src/data/seedLoader.ts');
    const optStore = await import('/src/data/optionStore.ts');
    const scope = await import('/src/data/libraryScope.ts');
    const seedRows = await seed.loadSeed('options');
    scope.setRulebookScope([...new Set(seedRows.map((row) => row.source).filter(Boolean))]);
    seed.subscribeSeed(() => {});
    const seedOptions = optStore.optionStore.getAll();
    const options = raw.classes.flatMap((c) => [
      { ...c, category: 'class', traits: c.features ?? c.traits ?? [] },
      ...(c.subclasses ?? []).map((sub) => ({
        ...sub,
        id: sub.id?.startsWith('subclass-') ? sub.id : `subclass-${sub.id}`,
        category: 'subclass',
        parentName: c.name,
        traits: sub.features ?? sub.traits ?? [],
      })),
    ]);
    const character = (over = {}) => ({
      id: 'c1',
      profession: { class: '战士' },
      experience: 0,
      level: 1,
      abilities: { constitution: { score: 14, modifier: 2 } },
      ...over,
    });
    const names = (list) => list.map((f) => f.name);
    const fighter = growth.buildGrowthPath(character(), options);
    const wizard = growth.buildGrowthPath(character({ profession: { class: '法师' } }), options);
    const champion = growth.buildGrowthPath(character({ profession: { class: '战士', subclass: 'champion' } }), options);
    const warlock = growth.buildGrowthPath(character({ profession: { class: '邪术师' }, experience: 900 }), options);
    const brokenOptions = options.map((option) => (
      option.name === '战士'
        ? { ...option, table: option.table.filter((row) => row.level !== 2) }
        : option
    ));
    const broken = growth.buildGrowthPath(character(), brokenOptions);
    const derived = growth.buildGrowthPath(character({ level: 3, experience: 6500 }), options);
    const derivedAgain = growth.buildGrowthPath(character({ level: 3, experience: 6500 }), options);
    const missing = growth.buildGrowthPath(character({ profession: { class: '不存在的职业' } }), options);
    const noTraitOptions = options.map((option) => (
      option.name === '战士'
        ? { ...option, traits: option.traits.filter((trait) => trait.name !== '额外攻击') }
        : option
    ));
    const noTrait = growth.buildGrowthPath(character(), noTraitOptions);
    const evocation = growth.buildGrowthPath(character({ profession: { class: '法师', subclass: 'school-of-evocation' }, experience: 900 }), options);
    const legacyFighter = growth.buildGrowthPath(character({ profession: { class: '战士', subclass: 'battle_master' }, experience: 900 }), options);
    const legacyBarbarian = growth.buildGrowthPath(character({ profession: { class: '野蛮人', subclass: 'totem_warrior' }, experience: 900 }), options);
    const selectionRules = await import('/src/lib/systemSelectionRules.ts');
    const taskRules = await import('/src/lib/growthTaskRules.ts');
    const battleMaster3 = growth.buildGrowthPath(character({ profession: { class: '战士', subclass: 'battle_master' }, experience: 900 }), seedOptions);
    const battleMaster7 = growth.buildGrowthPath(character({ profession: { class: '战士', subclass: 'battle_master' }, experience: 23000 }), seedOptions);
    const bm3Feature = battleMaster3.milestones[2].subclassFeatures.find((f) => f.name === '卓越战技');
    const bm7Feature = battleMaster7.milestones[6].subclassFeatures.find((f) => f.name === '卓越战技');
    const bm3Items = taskRules.buildGrowthTaskItems(battleMaster3.milestones[2]);
    const bmItem = bm3Items.find((item) => item.label.includes('卓越战技'));
    const bmCharacter = character({ profession: { class: '战士', subclass: 'battle_master' }, experience: 900 });
    const bmTask = { pathSnapshot: battleMaster3.milestones[2], items: bm3Items };
    const choiceFor = (count) => ({ featureChoices: { [bmItem.id]: (bmItem.options ?? []).slice(0, count).map((o) => o.id) } });
    const bmValid = taskRules.validateGrowthTaskChoices(bmCharacter, bmTask, choiceFor(3));
    const bmMissing = taskRules.validateGrowthTaskChoices(bmCharacter, bmTask, choiceFor(2));
    const bmOver = taskRules.validateGrowthTaskChoices(bmCharacter, bmTask, choiceFor(4));
    const correctionLib = await import('/src/lib/growthCorrection.ts');
    const bmSubclass = seedOptions.find((option) => option.id === 'subclass-battle-master' || option.name === '战斗大师');
    const bmContainer = bmSubclass?.traits?.find((trait) => trait.name === '卓越战技');
    const bmMembers = (bmContainer?.options ?? []).map((option) => ({
      name: option.name, optionName: option.name, description: option.text ?? '', level: option.level, role: option.role,
      source: '战斗大师', category: '职业特性', system: '卓越战技', containerName: '卓越战技',
    }));
    const correctionAudit = {
      system: '卓越战技', containerName: '卓越战技', source: '战斗大师', limit: 3,
      selectedCount: 5, selectedNames: bmMembers.slice(0, 5).map((member) => member.name),
      members: bmMembers, over: true, under: false,
    };
    const correctionCharacter = character({ profession: { class: '战士', subclass: 'battle_master' }, experience: 900 });
    const pureCorrection = correctionLib.buildCorrectionTaskDraft(correctionCharacter, [correctionAudit], null, 123);
    const pendingTask = {
      id: 'pending-1', fromLevel: 3, targetLevel: 4, pathVersion: 'growth-path-v1:test',
      pathSnapshot: { level: 4, proficiencyBonus: 2, classFeatures: [], subclassFeatures: [], gaps: [] },
      items: [{ id: 'class-feature-0', kind: 'feature', label: '获得职业特性：额外攻击', required: false, source: 'class-trait' }],
      choices: { notes: '保留已填内容' }, status: 'open',
    };
    const mergedCorrection = correctionLib.buildCorrectionTaskDraft(correctionCharacter, [correctionAudit], pendingTask, 123);
    const unresolvedLegacy = [];
    for (const [className, list] of Object.entries(legacyCatalog.SUBCLASSES)) {
      for (const sub of list) {
        const path = growth.buildGrowthPath(character({ profession: { class: className, subclass: sub.id }, experience: 900 }), options);
        if (path.milestones.some((m) => m.gaps.some((g) => g.field === 'subclass'))) {
          unresolvedLegacy.push(`${className}/${sub.id}`);
        }
      }
    }

    return {
      fighter: {
        levels: fighter.milestones.map((m) => m.level),
        prof: fighter.milestones.slice(0, 6).map((m) => m.proficiencyBonus),
        lv1: names(fighter.milestones[0].classFeatures),
        lv2: names(fighter.milestones[1].classFeatures),
        lv5: names(fighter.milestones[4].classFeatures),
        asi4: fighter.milestones[3].abilityScoreImprovement,
        asi6: fighter.milestones[5].abilityScoreImprovement,
        choice: fighter.milestones[2].subclassChoice,
        hp2: fighter.milestones[1].hpGain,
        hitDie: fighter.milestones[1].hitDie,
      },
      wizard: {
        slots1: wizard.milestones[0].spellSlots,
        slots3: wizard.milestones[2].spellSlots,
        cantrips1: wizard.milestones[0].cantripsKnown,
        cantrips4: wizard.milestones[3].cantripsKnown,
        choiceLevel: wizard.milestones.findIndex((m) => m.subclassChoice) + 1,
        choiceRequired: wizard.milestones[1].subclassChoice?.required,
      },
      champion: {
        lv3: names(champion.milestones[2].subclassFeatures),
        lv7: names(champion.milestones[6].subclassFeatures),
        lv10: names(champion.milestones[9].subclassFeatures),
      },
      warlock: {
        classKey: warlock.classKey,
        effectiveLevel: warlock.effectiveLevel,
        slots1: warlock.milestones[0].spellSlots,
        slots3: warlock.milestones[2].spellSlots,
        choiceLevel: warlock.milestones.findIndex((m) => m.subclassChoice) + 1,
      },
      brokenGaps: broken.milestones[1].gaps,
      derived: {
        effectiveLevel: derived.effectiveLevel,
        helper: experience.getEffectiveLevel({ experience: 6500 }),
        level5: derived.milestones[4].level,
        level4: derived.milestones[3].level,
        same: JSON.stringify(derived) === JSON.stringify(derivedAgain),
        versionSame: derived.pathVersion === derivedAgain.pathVersion,
      },
      noTraitGaps: noTrait.milestones[4].gaps,
      missingGaps: missing.milestones[0].gaps,
      evocationLv2: names(evocation.milestones[1].subclassFeatures),
      legacyFighter: {
        lv3: names(legacyFighter.milestones[2].subclassFeatures),
        gap: legacyFighter.milestones[0].gaps.some((g) => g.field === 'subclass'),
      },
      legacyBarbarian: {
        lv3: names(legacyBarbarian.milestones[2].subclassFeatures),
        gap: legacyBarbarian.milestones[0].gaps.some((g) => g.field === 'subclass'),
      },
      battleMaster: {
        limit3: selectionRules.systemSelectionTotalLimit('卓越战技', 3),
        limit7: selectionRules.systemSelectionTotalLimit('卓越战技', 7),
        limit15: selectionRules.systemSelectionTotalLimit('卓越战技', 15),
        feature3: bm3Feature ? { options: bm3Feature.options?.length, selectCount: bm3Feature.selectCount } : null,
        feature7: bm7Feature ? { name: bm7Feature.name, selectCount: bm7Feature.selectCount } : null,
        item: bmItem ? { selectCount: bmItem.selectCount, required: bmItem.required, options: bmItem.options?.length } : null,
        valid: bmValid.ok,
        missing: bmMissing.missing,
        overErrors: bmOver.errors,
      },
      correction: {
        pure: pureCorrection ? {
          fromLevel: pureCorrection.fromLevel,
          targetLevel: pureCorrection.targetLevel,
          items: pureCorrection.items.length,
          selectCount: pureCorrection.items[0]?.selectCount,
          initialized: pureCorrection.choices.featureChoices?.['correction-卓越战技']?.length,
        } : null,
        merged: mergedCorrection ? {
          fromLevel: mergedCorrection.fromLevel,
          targetLevel: mergedCorrection.targetLevel,
          items: mergedCorrection.items.length,
          sources: mergedCorrection.sourceTaskIds,
          notes: mergedCorrection.choices.notes,
          initialized: mergedCorrection.choices.featureChoices?.['correction-卓越战技']?.length,
        } : null,
      },
      unresolvedLegacy,
    };
  }).catch((e) => ({ error: e.message }));

  if (result.error) {
    check('成长路径模块可导入', false, result);
  } else {
    check('1 战士路径覆盖 1-20 级', result.fighter.levels.length === 20 && result.fighter.levels[19] === 20, result.fighter.levels);
    check('2 战士熟练加值档位', JSON.stringify(result.fighter.prof) === JSON.stringify([2, 2, 2, 2, 3, 3]), result.fighter.prof);
    check('3 战士 1 级职业特性', result.fighter.lv1.includes('战斗风格') && result.fighter.lv1.includes('回气'), result.fighter.lv1);
    check('4 战士 2 级动作如潮', result.fighter.lv2.includes('动作如潮'), result.fighter.lv2);
    check('5 战士 5 级额外攻击', result.fighter.lv5.includes('额外攻击'), result.fighter.lv5);
    check('6 属性值提升 4/6 级', result.fighter.asi4?.points === 2 && result.fighter.asi6?.points === 2, [result.fighter.asi4, result.fighter.asi6]);
    check('7 战士 3 级子职业必填', result.fighter.choice?.required === true && result.fighter.choice.candidates.some((c) => c.name === '勇士'), result.fighter.choice);
    check('8 生命值掷骰公式含体质调整', result.fighter.hp2?.hitDie === 10 && result.fighter.hp2?.conMod === 2 && result.fighter.hp2?.formula === 'd10 + 2' && result.fighter.hitDie === 10, result.fighter.hp2);
    check('9 法师 1/3 级法术位', JSON.stringify(result.wizard.slots1) === JSON.stringify({ 1: 2 }) && JSON.stringify(result.wizard.slots3) === JSON.stringify({ 1: 4, 2: 2 }), [result.wizard.slots1, result.wizard.slots3]);
    check('10 法师戏法数量成长', result.wizard.cantrips1 === 3 && result.wizard.cantrips4 === 4, [result.wizard.cantrips1, result.wizard.cantrips4]);
    check('11 法师 2 级子职业门槛', result.wizard.choiceLevel === 2 && result.wizard.choiceRequired === true, result.wizard);
    check('12 勇士子职业特性合并', ['精通重击'].every((n) => result.champion.lv3.includes(n)) && result.champion.lv7.includes('运动健将') && result.champion.lv10.includes('额外战斗风格'), result.champion);
    check('13 邪术师别名与契约法术位', result.warlock.classKey === '魔契师' && result.warlock.effectiveLevel === 3 && JSON.stringify(result.warlock.slots1) === JSON.stringify({ 1: 1 }) && JSON.stringify(result.warlock.slots3) === JSON.stringify({ 2: 2 }), result.warlock);
    check('14 职业表缺失写入 gap', result.brokenGaps.some((g) => g.field === 'class-table'), result.brokenGaps);
    check('15 经验推导覆盖等级缓存', result.derived.helper === 5 && result.derived.effectiveLevel === 5 && result.derived.level5 === 5 && result.derived.level4 === 4, result.derived);
    check('16 路径确定性', result.derived.same === true && result.derived.versionSame === true, result.derived);
    check('17 特性描述缺失写入 gap', result.noTraitGaps.some((g) => g.field === 'class-feature'), result.noTraitGaps);
    check('18 职业缺失写入 gap', result.missingGaps.some((g) => g.field === 'class'), result.missingGaps);
    check('19 法师子职业特性合并', result.evocationLv2.includes('塑能学者'), result.evocationLv2);
    check('20 旧子职业 ID 下划线别名可解析', result.legacyFighter.gap === false && result.legacyFighter.lv3.length > 0, result.legacyFighter);
    check('21 旧子职业别名展示名可解析', result.legacyBarbarian.gap === false && result.legacyBarbarian.lv3.length > 0, result.legacyBarbarian);
    check('22 旧子职业表全部 ID 可解析到选项库', result.unresolvedLegacy.length === 0, result.unresolvedLegacy);
    check('23 战技累计上限 3/5/9', result.battleMaster.limit3 === 3 && result.battleMaster.limit7 === 5 && result.battleMaster.limit15 === 9, result.battleMaster);
    check('24 3 级战技容器只要求选 3 项', result.battleMaster.feature3?.options === 16 && result.battleMaster.feature3?.selectCount === 3, result.battleMaster.feature3);
    check('25 成长任务战技项必填且限 3 项', result.battleMaster.item?.selectCount === 3 && result.battleMaster.item?.required === true && result.battleMaster.item?.options === 16, result.battleMaster.item);
    check('26 战技选择校验（3 合法 / 2 缺失 / 4 超选）', result.battleMaster.valid === true && result.battleMaster.missing.length === 1 && result.battleMaster.overErrors.length === 1, result.battleMaster);
    check('27 7 级战技容器追加 2 项选择', result.battleMaster.feature7?.selectCount === 2, result.battleMaster.feature7);
    check('28 纯校正任务定位当前等级并初始化 3 项', result.correction.pure?.fromLevel === 3 && result.correction.pure?.targetLevel === 3 && result.correction.pure?.items === 1 && result.correction.pure?.selectCount === 3 && result.correction.pure?.initialized === 3, result.correction.pure);
    check('29 校正任务合并未完成任务并保留选择', result.correction.merged?.fromLevel === 3 && result.correction.merged?.targetLevel === 4 && result.correction.merged?.items === 2 && result.correction.merged?.sources?.[0] === 'pending-1' && result.correction.merged?.notes === '保留已填内容' && result.correction.merged?.initialized === 3, result.correction.merged);
  }

  await browser.close();
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILED'} — pass=${pass} fail=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
