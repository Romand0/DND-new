// E2E probe: 成长任务服务端共享层（权限、状态、白名单落卡、服务端校验、手工任务草稿）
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
    const shared = await import('/functions/api/growth-tasks/_shared.ts');
    const manual = await import('/src/lib/growthTaskManual.ts');
    const raw = (await import('/src/data/options.json')).default;
    const options = raw.classes.flatMap((c) => [
      { ...c, category: 'class', traits: c.features ?? c.traits ?? [] },
      ...(c.subclasses ?? []).map((sub) => ({
        ...sub,
        category: 'subclass',
        parentName: c.name,
        traits: sub.features ?? sub.traits ?? [],
      })),
    ]);

    const campaign = { campaignId: 'camp-1' };
    const dm = { auth: { sub: 'dm-user' }, campaign, isDm: true };
    const player = { auth: { sub: 'player-user' }, campaign, isDm: false };
    const fakeEnv = (bound) => ({
      DB: {
        prepare() {
          return {
            bind(_user, characterId) {
              return { first: async () => (bound.includes(characterId) ? { ok: 1 } : null) };
            },
          };
        },
      },
    });
    const taskSame = { campaign_id: 'camp-1', character_id: 'ch-1' };
    const taskOther = { campaign_id: 'camp-2', character_id: 'ch-1' };

    const dmSame = await shared.canAccessTask(fakeEnv([]), dm, taskSame);
    const dmOther = await shared.canAccessTask(fakeEnv([]), dm, taskOther);
    const playerBound = await shared.canAccessTask(fakeEnv(['ch-1']), player, taskSame);
    const playerUnbound = await shared.canAccessTask(fakeEnv([]), player, taskSame);
    const playerOtherCampaign = await shared.canAccessTask(fakeEnv(['ch-1']), player, taskOther);

    const base = {
      id: 'ch-1',
      name: '白名单探针',
      profession: { class: '战士' },
      level: 3,
      proficiencyBonus: 2,
      maxHp: 30,
      currentHp: 20,
      experience: 2700,
      abilities: {
        strength: { score: 15, modifier: 2 },
        dexterity: { score: 12, modifier: 1 },
        constitution: { score: 14, modifier: 2 },
        intelligence: { score: 10, modifier: 0 },
        wisdom: { score: 10, modifier: 0 },
        charisma: { score: 10, modifier: 0 },
      },
      hitDice: { type: 'd10', total: 3, used: 1 },
      features: [{ name: '回气', description: '旧', category: '职业特性' }],
      spells: {
        cantrips: ['火焰箭', '电爪'],
        custom: ['魔法飞弹'],
        spellSlots: { level1: { max: 2, used: 3 }, level2: { max: 0, used: 0 } },
      },
      equipment: [{ childId: 'eq-1', name: '长剑', quantity: 1 }],
      currency: { cp: 1, sp: 2, ep: 0, gp: 3, pp: 0 },
      appearance: '旧外观',
      background: '士兵',
      alignment: '守序善良',
    };
    const milestone = {
      level: 4,
      proficiencyBonus: 3,
      classFeatures: [
        { name: '回气', description: '重复特性', source: 'class' },
        { name: '动作如潮', description: '新特性', source: 'class', role: 'active' },
      ],
      subclassFeatures: [],
      abilityScoreImprovement: { points: 2, modes: ['+2', '+1/+1'] },
      spellSlots: { 1: 4, 2: 2 },
      cantripsKnown: 3,
      spellsKnown: 2,
      hitDie: 10,
      hpGain: { hitDie: 10, conMod: 2, formula: 'd10 + 2' },
      gaps: [],
    };
    const choices = {
      subclass: 'champion',
      abilityScores: { strength: 2 },
      featureChoices: {},
      cantrips: ['火焰箭', '冷冻射线', '舞光术'],
      spells: ['护盾术'],
      hpRoll: 6,
      notes: '探针',
    };
    const task = {
      id: 'task-1',
      target_level: 4,
      from_level: 3,
      path_snapshot: JSON.stringify(milestone),
      choices: JSON.stringify(choices),
    };
    const applied = shared.applyGrowthTaskToCharacter(base, task).character;
    const appliedAgain = shared.applyGrowthTaskToCharacter(applied, task).character;

    const validateTask = { target_level: 4, pathSnapshot: milestone, items: [
      { id: 'subclass', kind: 'subclass', label: '选择子职业', required: true, options: [{ id: 'champion', label: '勇士' }] },
      { id: 'asi', kind: 'asi', label: '属性值提升', required: true },
      { id: 'spell-cantrip', kind: 'spell-cantrip', label: '选择戏法', required: false },
    ] };
    const missing = shared.validateChoices(base, validateTask, {});
    const badTotal = shared.validateChoices(base, validateTask, { subclass: 'champion', abilityScores: { strength: 1, dexterity: 1, constitution: 1 } });
    const badSubclass = shared.validateChoices(base, validateTask, { subclass: 'wizard', abilityScores: { strength: 2 } });
    const tooMany = shared.validateChoices(base, validateTask, { subclass: 'champion', abilityScores: { strength: 2 }, cantrips: ['a', 'b', 'c', 'd'] });
    const good = shared.validateChoices(base, validateTask, { subclass: 'champion', abilityScores: { strength: 2 }, cantrips: ['a'] });

    const hpTask = { target_level: 4, pathSnapshot: milestone, items: [
      { id: 'hp', kind: 'hp', label: '生命值上限提升（掷 d10 + 2）', required: true },
    ] };
    const hpMissing = shared.validateChoices(base, hpTask, {});
    const hpTooHigh = shared.validateChoices(base, hpTask, { hpRoll: 11 });
    const hpGood = shared.validateChoices(base, hpTask, { hpRoll: 6 });

    const brokenOptions = options.map((option) => (
      option.category === 'class' && option.name === '战士'
        ? { ...option, table: option.table.filter((row) => row.level !== 2) }
        : option
    ));
    const brokenDraft = manual.buildManualGrowthTaskDraft(base, 2, brokenOptions);
    const normalDraft = manual.buildManualGrowthTaskDraft(base, 3, options);
    const correctionMembers = ['摔绊攻击', '精准攻击', '格挡', '指挥官奇袭', '恐吓攻击'];
    const correctionOptions = correctionMembers.map((name) => ({ id: name, label: name, description: '', system: '卓越战技', level: 3 }));
    const correctionItem = {
      id: 'correction-卓越战技', kind: 'feature-choice', label: '校正卓越战技（保留 3 项）',
      required: true, source: 'manual', selectCount: 3, system: '卓越战技', containerName: '卓越战技',
      options: correctionOptions,
    };
    const correctionBase = {
      ...base,
      level: 5,
      experience: 6500,
      profession: { class: '战士', subclass: '战斗大师' },
      features: [
        { id: 'f-container', name: '卓越战技', description: '池主', category: '职业特性', role: 'active', system: '卓越战技', systemKind: 'container', resource: 'pool' },
        ...correctionMembers.map((name) => ({ id: `f-${name}`, name, description: '', category: '职业特性', system: '卓越战技', systemKind: 'member' })),
      ],
    };
    const correctionTask = {
      trigger_source: 'correction',
      target_level: 5,
      from_level: 5,
      path_snapshot: JSON.stringify({ level: 5, proficiencyBonus: 3, classFeatures: [], subclassFeatures: [], gaps: [] }),
      items: JSON.stringify([correctionItem]),
      choices: JSON.stringify({ featureChoices: { 'correction-卓越战技': ['摔绊攻击', '精准攻击', '格挡'] } }),
    };
    const correctionApplied = shared.applyGrowthTaskToCharacter(correctionBase, correctionTask);
    const correctedMembers = correctionApplied.character.features.filter((feature) => feature.system === '卓越战技' && feature.systemKind === 'member').map((feature) => feature.name);

    const projected = shared.projectTask({
      id: 'task-2', campaign_id: 'camp-1', character_id: 'ch-1', character_name: '白名单探针',
      assigned_user_id: null, scene_id: null, from_level: 3, target_level: 4, status: 'review',
      trigger_source: 'manual', path_version: 'v1', path_snapshot: JSON.stringify(milestone), items: '[]',
      choices: JSON.stringify(choices), base_updated_at: 1, submitted_at: 2, reviewer_id: null,
      reviewed_at: null, review_note: null, created_by: 'u', created_at: 1, updated_at: 2,
    });

    return {
      access: { dmSame, dmOther, playerBound, playerUnbound, playerOtherCampaign },
      applied: {
        level: applied.level,
        proficiencyBonus: applied.proficiencyBonus,
        strength: applied.abilities.strength.score,
        maxHp: applied.maxHp,
        currentHp: applied.currentHp,
        subclass: applied.profession.subclass,
        hitType: applied.hitDice.type,
        hitTotal: applied.hitDice.total,
        hitUsed: applied.hitDice.used,
        cantrips: applied.spells.cantrips,
        custom: applied.spells.custom,
        slot1: applied.spells.spellSlots.level1,
        slot2: applied.spells.spellSlots.level2,
        featureNames: applied.features.map((feature) => feature.name),
        equipment: applied.equipment,
        currency: applied.currency,
        appearance: applied.appearance,
        background: applied.background,
        alignment: applied.alignment,
        againFeatures: appliedAgain.features.map((feature) => feature.name),
      },
      validate: {
        missing: { ok: missing.ok, missing: missing.missing },
        badTotal: { ok: badTotal.ok, errors: badTotal.errors },
        badSubclass: { ok: badSubclass.ok, errors: badSubclass.errors },
        tooMany: { ok: tooMany.ok, errors: tooMany.errors },
        good: { ok: good.ok, errors: good.errors },
        hpMissing: { ok: hpMissing.ok, missing: hpMissing.missing },
        hpTooHigh: { ok: hpTooHigh.ok, errors: hpTooHigh.errors },
        hpGood: { ok: hpGood.ok, errors: hpGood.errors },
      },
      manual: {
        brokenManualItems: brokenDraft?.items.filter((item) => item.kind === 'manual').map((item) => item.label) ?? [],
        brokenGaps: brokenDraft?.milestone.gaps.length ?? -1,
        normalManualCount: normalDraft?.items.filter((item) => item.kind === 'manual').length ?? -1,
        normalSubclass: normalDraft?.items.some((item) => item.kind === 'subclass') ?? false,
        version: normalDraft?.path.pathVersion ?? '',
      },
      correction: {
        level: correctionApplied.character.level,
        members: correctedMembers,
        hasContainer: correctionApplied.character.features.some((feature) => feature.name === '卓越战技' && feature.systemKind === 'container'),
        changes: correctionApplied.changes,
      },
      helpers: {
        editableOpen: shared.isEditableStatus('open'),
        editableReview: shared.isEditableStatus('review'),
        conflict: shared.statusConflict('done'),
      },
      projected: {
        characterName: projected.characterName,
        status: projected.status,
        choicesSubclass: projected.choices.subclass,
        pathLevel: projected.pathSnapshot.level,
        fromLevel: projected.fromLevel,
      },
    };
  }).catch((e) => ({ error: e.message }));

  if (result.error) {
    check('服务端共享层可导入', false, result);
  } else {
    check('1 DM 可访问本团组任务', result.access.dmSame === true, result.access);
    check('2 DM 也不能跨团组访问', result.access.dmOther === false, result.access);
    check('3 玩家可访问绑定角色任务', result.access.playerBound === true, result.access);
    check('4 玩家不能访问未绑定角色任务', result.access.playerUnbound === false, result.access);
    check('5 玩家不能跨团组访问', result.access.playerOtherCampaign === false, result.access);
    check('6 落卡等级与熟练加值', result.applied.level === 4 && result.applied.proficiencyBonus === 3, result.applied);
    check('7 属性提升单项 +2', result.applied.strength === 17, result.applied);
    check('8 生命值上限与当前值同步增加', result.applied.maxHp === 38 && result.applied.currentHp === 28, result.applied);
    check('9 子职业写入', result.applied.subclass === 'champion', result.applied);
    check('10 生命骰类型与总数同步', result.applied.hitType === 'd10' && result.applied.hitTotal === 4 && result.applied.hitUsed === 1, result.applied);
    check('11 戏法追加且不超上限', JSON.stringify(result.applied.cantrips) === JSON.stringify(['火焰箭', '电爪', '冷冻射线']), result.applied.cantrips);
    check('12 法术追加且不超上限', JSON.stringify(result.applied.custom) === JSON.stringify(['魔法飞弹', '护盾术']), result.applied.custom);
    check('13 法术位 max 同步且 used 裁剪', result.applied.slot1.max === 4 && result.applied.slot1.used === 3 && result.applied.slot2.max === 2, [result.applied.slot1, result.applied.slot2]);
    check('14 特性追加去重', JSON.stringify(result.applied.featureNames) === JSON.stringify(['回气', '动作如潮']) && result.applied.againFeatures.length === 2, result.applied.featureNames);
    check('15 白名单不写装备钱币外观背景阵营', result.applied.equipment[0].childId === 'eq-1' && result.applied.currency.gp === 3 && result.applied.appearance === '旧外观' && result.applied.background === '士兵' && result.applied.alignment === '守序善良', result.applied);
    check('16 必填子项缺失被服务端拦截', result.validate.missing.ok === false && result.validate.missing.missing.includes('选择子职业'), result.validate.missing);
    check('17 服务端校验属性总和', result.validate.badTotal.ok === false && result.validate.badTotal.errors.some((e) => e.includes('总和')), result.validate.badTotal);
    check('18 服务端校验非法子职业', result.validate.badSubclass.ok === false && result.validate.badSubclass.errors.some((e) => e.includes('候选')), result.validate.badSubclass);
    check('19 服务端校验戏法上限', result.validate.tooMany.ok === false && result.validate.tooMany.errors.some((e) => e.includes('戏法')), result.validate.tooMany);
    check('20 合法选择通过服务端校验', result.validate.good.ok === true, result.validate.good);
    check('20b 生命值掷骰必填/越界/合法', result.validate.hpMissing.ok === false && result.validate.hpMissing.missing.length === 1 && result.validate.hpTooHigh.ok === false && result.validate.hpTooHigh.errors.some((e) => e.includes('1-10')) && result.validate.hpGood.ok === true, result.validate);
    check('21 手工任务把数据缺失转成手工项', result.manual.brokenGaps > 0 && result.manual.brokenManualItems.length === result.manual.brokenGaps, result.manual);
    check('22 正常路径手工任务无缺失项且保留子职业', result.manual.normalManualCount === 0 && result.manual.normalSubclass === true, result.manual);
    check('23 手工任务路径版本可追踪', result.manual.version.startsWith('growth-path-v1'), result.manual.version);
    check('24 校正任务落卡收敛到 3 项且等级不变', result.correction.level === 5 && result.correction.members.length === 3 && result.correction.members.includes('摔绊攻击') && result.correction.members.includes('精准攻击') && result.correction.members.includes('格挡'), result.correction);
    check('25 校正任务保留池容器并记录变更', result.correction.hasContainer === true && result.correction.changes.some((line) => line.includes('校正卓越战技')), result.correction);
    check('24 状态可编辑与冲突文案', result.helpers.editableOpen === true && result.helpers.editableReview === false && result.helpers.conflict.includes('done'), result.helpers);
    check('25 任务投影转驼峰并解析 JSON', result.projected.characterName === '白名单探针' && result.projected.status === 'review' && result.projected.choicesSubclass === 'champion' && result.projected.pathLevel === 4 && result.projected.fromLevel === 3, result.projected);
  }

  await browser.close();
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILED'} — pass=${pass} fail=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
