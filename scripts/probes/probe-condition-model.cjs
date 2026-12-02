// 探针：标准条件模型（分类 / 包含图 / 闭包 / 能力标志 / 力竭定义）——纯引擎断言，无 UI
// 运行：QUIET=1 node scripts/probes/probe-condition-model.cjs
const path = require('path');
const { createJiti } = require('jiti');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

if (typeof globalThis.localStorage === 'undefined') {
  globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} };
}

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });

async function main() {
  const library = (await jiti.import('@/data/statusLibrary')).default;
  const rules = await jiti.import('@/data/conditionRules');

  // ---- 分类 ----
  const expectedConditions = [
    'blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated',
    'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained',
    'stunned', 'unconscious', 'exhaustion',
  ];
  const conditions = library.listConditions();
  check('标准条件数量 15', conditions.length === 15, conditions.map(d => d.id));
  check('标准条件 ID 齐全', expectedConditions.every(id => conditions.some(d => d.id === id)),
    expectedConditions.filter(id => !conditions.some(d => d.id === id)));
  check('标准条件 kind 全部为 condition', conditions.every(d => d.kind === 'condition'));
  check('通用状态不混入条件列表', !library.list('condition').some(d => d.id === 'advantage' || d.id === 'damage_affinity'));

  const effects = library.listEffects();
  check('通用状态非空', effects.length > 0);
  check('通用状态 kind 全部为 effect', effects.every(d => d.kind === 'effect'));
  check('通用状态不含标准条件', effects.every(d => !rules.isStandardConditionId(d.id)));
  check('get 仍可全量查询条件', library.get('paralyzed')?.kind === 'condition');
  check('list 无参返回全量', library.list().length === conditions.length + effects.length);

  // ---- 包含图与闭包 ----
  rules.assertConditionGraphAcyclic();
  const paralyzed = rules.expandConditionClosure(['paralyzed']);
  check('paralyzed 闭包含 incapacitated', paralyzed.has('incapacitated'), [...paralyzed]);
  check('paralyzed 闭包不自含 prone', !paralyzed.has('prone'), [...paralyzed]);

  const petrified = rules.expandConditionClosure(['petrified']);
  check('petrified 闭包含 incapacitated', petrified.has('incapacitated'), [...petrified]);

  const stunned = rules.expandConditionClosure(['stunned']);
  check('stunned 闭包含 incapacitated', stunned.has('incapacitated'), [...stunned]);

  const unconscious = rules.expandConditionClosure(['unconscious']);
  check('unconscious 闭包含 incapacitated', unconscious.has('incapacitated'), [...unconscious]);
  check('unconscious 闭包含 prone', unconscious.has('prone'), [...unconscious]);

  const grappled = rules.expandConditionClosure(['grappled']);
  check('grappled 闭包仅自身', grappled.size === 1 && grappled.has('grappled'), [...grappled]);

  const mixed = rules.expandConditionClosure(['paralyzed', 'frightened']);
  check('多条件闭包合并', mixed.has('incapacitated') && mixed.has('frightened'), [...mixed]);

  // ---- 能力标志推导 ----
  const paralysisFlags = rules.deriveConditionFlags(paralyzed);
  check('paralyzed 判定失能', paralysisFlags.isIncapacitated === true, paralysisFlags);
  check('paralyzed 无法言语', paralysisFlags.canSpeak === false, paralysisFlags);
  check('paralyzed 无法手势', paralysisFlags.canGesticulate === false, paralysisFlags);
  check('paralyzed 专注打断', paralysisFlags.concentrationBroken === true, paralysisFlags);

  const stunFlags = rules.deriveConditionFlags(stunned);
  check('stunned 判定失能', stunFlags.isIncapacitated === true, stunFlags);
  check('stunned 仍可言语', stunFlags.canSpeak === true, stunFlags);

  const grappleFlags = rules.deriveConditionFlags(grappled);
  check('grappled 不判定失能', grappleFlags.isIncapacitated === false, grappleFlags);
  check('grappled 不禁手势', grappleFlags.canGesticulate === true, grappleFlags);

  // ---- 规则表关键语义 ----
  check('paralyzed 自动失败力/敏豁免',
    JSON.stringify(rules.getConditionRule('paralyzed')?.autoFailSaves) === JSON.stringify(['strength', 'dexterity']));
  check('paralyzed 5 尺内自动暴击候选', rules.getConditionRule('paralyzed')?.attack?.autoCritWithin5ft === true);
  check('petrified 全伤害抗性', rules.getConditionRule('petrified')?.damage?.resistanceAll === true);
  check('grappled 速度归零', rules.getConditionRule('grappled')?.speed === 'zero');
  check('restrained 速度归零', rules.getConditionRule('restrained')?.speed === 'zero');
  check('invisible 自身攻击优势', rules.getConditionRule('invisible')?.attack?.ownAdvantage === true);
  check('invisible 受击劣势', rules.getConditionRule('invisible')?.attack?.incomingDisadvantage === true);

  // ---- P3 规则推导（自动失败豁免 / 攻击修正 / 速度限制）----
  const paralyzedAutoFail = rules.deriveAutoFailSaveAbilities(paralyzed);
  check('P3 麻痹自动失败力量豁免', paralyzedAutoFail.has('strength'), [...paralyzedAutoFail]);
  check('P3 麻痹自动失败敏捷豁免', paralyzedAutoFail.has('dexterity'), [...paralyzedAutoFail]);
  check('P3 擒抱不自动失败豁免', rules.deriveAutoFailSaveAbilities(grappled).size === 0);
  check('P3 恐惧不自动失败豁免', rules.deriveAutoFailSaveAbilities(rules.expandConditionClosure(['frightened'])).size === 0);

  const paralyzedAttack = rules.deriveAttackFlags(paralyzed);
  check('P3 麻痹受击优势', paralyzedAttack.incomingAdvantage === true, paralyzedAttack);
  check('P3 麻痹 5 尺内自动暴击', paralyzedAttack.autoCritWithin5ft === true, paralyzedAttack);
  const blindedAttack = rules.deriveAttackFlags(rules.expandConditionClosure(['blinded']));
  check('P3 目盲自身攻击劣势', blindedAttack.ownDisadvantage === true, blindedAttack);
  check('P3 目盲受击优势', blindedAttack.incomingAdvantage === true, blindedAttack);
  check('P3 目盲无自动暴击', blindedAttack.autoCritWithin5ft === false, blindedAttack);
  const invisibleAttack = rules.deriveAttackFlags(rules.expandConditionClosure(['invisible']));
  check('P3 隐形自身攻击优势', invisibleAttack.ownAdvantage === true, invisibleAttack);
  check('P3 隐形受击劣势', invisibleAttack.incomingDisadvantage === true, invisibleAttack);
  const proneAttack = rules.deriveAttackFlags(rules.expandConditionClosure(['prone']));
  check('P3 倒地无自动暴击', proneAttack.autoCritWithin5ft === false, proneAttack);

  check('P3 擒抱速度归零推导', rules.deriveSpeedRestriction(grappled) === 'zero');
  check('P3 束缚速度归零推导', rules.deriveSpeedRestriction(rules.expandConditionClosure(['restrained'])) === 'zero');
  check('P3 无速度条件返回 null', rules.deriveSpeedRestriction(rules.expandConditionClosure(['charmed'])) === null);

  // ---- 力竭 ----
  const exhaustion = library.get('exhaustion');
  check('力竭已注册且为条件', exhaustion?.kind === 'condition');
  check('力竭 6 级死亡', exhaustion?.condition?.exhaustion?.lethalAt === 6);
  check('力竭最大 6 级', exhaustion?.condition?.exhaustion?.maxLevel === 6);
  check('力竭按叠加规则', exhaustion?.stacking?.rule === 'stack' && exhaustion?.stacking?.maxStacks === 6);

  // ---- 运行时闭包接入（statusManager / statusRuntime / somaticCheck）----
  const { globalStatusManager } = await jiti.import('@/data/statusManager');
  const runtime = await jiti.import('@/data/statusRuntime');
  const somatic = await jiti.import('@/data/somaticCheck');

  globalStatusManager.applyEffect('probe-paralyzed', 'paralyzed', 'combat');
  const paralyzedClosure = globalStatusManager.getActiveConditionClosure('probe-paralyzed', 'combat');
  const paralyzedEffects = globalStatusManager.getEffects('probe-paralyzed', 'combat');
  const paralyzedEffectIds = paralyzedEffects.map(e => e.id);
  check('运行时闭包含 incapacitated', paralyzedClosure.has('incapacitated'), [...paralyzedClosure]);
  check('运行时 getEffects 带入失能动作封锁',
    paralyzedEffects.some(e => e.type === 'action_block'), paralyzedEffectIds);
  check('运行时 getEffects 含麻痹言语封锁',
    paralyzedEffects.some(e => e.id === 'paralyzed.speech_block'), paralyzedEffectIds);
  check('运行时 getEffects 无重复 effect.id',
    new Set(paralyzedEffectIds).size === paralyzedEffectIds.length,
    paralyzedEffectIds.filter((id, i) => paralyzedEffectIds.indexOf(id) !== i));

  const paralyzedFlags = runtime.deriveCombatantStatusFlags({
    id: 'probe-paralyzed', isDead: false, isUnconscious: false,
  });
  check('运行时麻痹判定失能', paralyzedFlags.isIncapacitated === true, paralyzedFlags);
  check('运行时麻痹无法言语', paralyzedFlags.canSpeak === false, paralyzedFlags);
  check('运行时麻痹无法手势', paralyzedFlags.canGesticulate === false, paralyzedFlags);
  check('运行时麻痹打断专注', paralyzedFlags.concentrationBroken === true, paralyzedFlags);

  globalStatusManager.applyEffect('probe-stunned', 'stunned', 'combat');
  const stunnedEffects = globalStatusManager.getEffects('probe-stunned', 'combat');
  const stunnedFlags = runtime.deriveCombatantStatusFlags({
    id: 'probe-stunned', isDead: false, isUnconscious: false,
  });
  check('运行时震慑带入动作封锁', stunnedEffects.some(e => e.type === 'action_block'));
  check('运行时震慑不封锁言语', !stunnedEffects.some(e => e.type === 'speech_block'));
  check('运行时震慑仍可言语', stunnedFlags.canSpeak === true, stunnedFlags);
  check('运行时震慑判定失能', stunnedFlags.isIncapacitated === true, stunnedFlags);

  globalStatusManager.applyEffect('probe-grappled', 'grappled', 'combat');
  const grappleEffects = globalStatusManager.getEffects('probe-grappled', 'combat');
  const runtimeGrappleFlags = runtime.deriveCombatantStatusFlags({
    id: 'probe-grappled', isDead: false, isUnconscious: false,
  });
  check('运行时擒抱速度归零', grappleEffects.some(e => e.type === 'speed_zero'), grappleEffects);
  check('运行时擒抱不判定失能', runtimeGrappleFlags.isIncapacitated === false, runtimeGrappleFlags);
  check('运行时擒抱不禁手势', runtimeGrappleFlags.canGesticulate === true, runtimeGrappleFlags);
  check('姿态阻断集合含麻痹', somatic.SOMATIC_BLOCKING_CONDITIONS.has('paralyzed'));
  check('姿态阻断集合含震慑', somatic.SOMATIC_BLOCKING_CONDITIONS.has('stunned'));
  check('姿态阻断集合不含擒抱', !somatic.SOMATIC_BLOCKING_CONDITIONS.has('grappled'));

  globalStatusManager.applyEffect('probe-unconscious', 'unconscious', 'combat');
  const unconsciousClosure = globalStatusManager.getActiveConditionClosure('probe-unconscious', 'combat');
  const unconsciousEffects = globalStatusManager.getEffects('probe-unconscious', 'combat');
  check('运行时昏迷闭包含倒地', unconsciousClosure.has('prone'), [...unconsciousClosure]);
  check('运行时昏迷带入倒地攻击劣势',
    unconsciousEffects.some(e => e.id === 'prone.own_attack_disadvantage'),
    unconsciousEffects.map(e => e.id));
  check('运行时昏迷带全伤害抗性石化通道正常（无石化实例）',
    !unconsciousEffects.some(e => e.id === 'petrified.damage_resistance'));

  globalStatusManager.applyEffect('probe-petrified', 'petrified', 'combat');
  const petrifiedEffects = globalStatusManager.getEffects('probe-petrified', 'combat');
  check('运行时石化为全伤害抗性', petrifiedEffects.some(e => e.type === 'damage_resistance'), petrifiedEffects);
  const petrifiedFlags = runtime.deriveCombatantStatusFlags({
    id: 'probe-petrified', isDead: false, isUnconscious: false,
  });
  check('运行时石化无法言语', petrifiedFlags.canSpeak === false, petrifiedFlags);
  check('运行时石化无法手势', petrifiedFlags.canGesticulate === false, petrifiedFlags);

  // ---- P3 运行时闭包推导 ----
  const autoFailParalyzed = rules.deriveAutoFailSaveAbilities(
    globalStatusManager.getActiveConditionClosure('probe-paralyzed', 'combat'));
  check('P3 运行时麻痹自动失败力/敏豁免',
    autoFailParalyzed.has('strength') && autoFailParalyzed.has('dexterity'), [...autoFailParalyzed]);
  const runtimeParalyzedAttack = rules.deriveAttackFlags(
    globalStatusManager.getActiveConditionClosure('probe-paralyzed', 'combat'));
  check('P3 运行时麻痹受击自动暴击候选', runtimeParalyzedAttack.autoCritWithin5ft === true, runtimeParalyzedAttack);
  const runtimeParalyzedSpeed = rules.deriveSpeedRestriction(
    globalStatusManager.getActiveConditionClosure('probe-paralyzed', 'combat'));
  check('P3 运行时麻痹速度归零', runtimeParalyzedSpeed === 'zero', runtimeParalyzedSpeed);
  check('P3 运行时擒抱速度归零推导',
    rules.deriveSpeedRestriction(globalStatusManager.getActiveConditionClosure('probe-grappled', 'combat')) === 'zero');
  check('P3 速度限制应用到战斗速度（擒抱归零）', runtime.applyConditionSpeed(30, 'probe-grappled') === 0);
  check('P3 速度限制应用到战斗速度（麻痹归零）', runtime.applyConditionSpeed(30, 'probe-paralyzed') === 0);
  check('P3 速度限制应用到战斗速度（无状态不限制）', runtime.applyConditionSpeed(30, 'probe-clean') === 30);
  check('P3 getSpeedRestriction 擒抱返回 zero', runtime.getSpeedRestriction('probe-grappled') === 'zero');
  globalStatusManager.applyEffect('probe-frightened', 'frightened', 'combat', undefined, {
    metadata: { sourceId: 'probe-dragon' },
  });
  check('P3 恐惧源引用保留', runtime.getFrightenedSourceId('probe-frightened') === 'probe-dragon',
    runtime.getFrightenedSourceId('probe-frightened'));
  check('P3 非恐惧条件无恐惧源', runtime.getFrightenedSourceId('probe-grappled') === null);

  // ---- P4 力竭与条件免疫 ----
  const exhaustionRules = await jiti.import('@/data/exhaustionRules');
  check('P4 初始力竭等级 0', exhaustionRules.getExhaustionLevel('probe-exhaust') === 0);
  const ex1 = exhaustionRules.increaseExhaustion('probe-exhaust');
  const ex2 = exhaustionRules.increaseExhaustion('probe-exhaust');
  check('P4 首次施加 1 级', ex1.level === 1 && ex1.lethal === false, ex1);
  check('P4 再次施加累积到 2 级', ex2.level === 2, ex2);
  check('P4 只保留一条力竭实例',
    globalStatusManager.getActiveStatuses('probe-exhaust').filter(i => i.definitionId === 'exhaustion').length === 1);
  check('P4 等级读取与实例同步', exhaustionRules.getExhaustionLevel('probe-exhaust') === 2);
  const exDecreased = exhaustionRules.decreaseExhaustion('probe-exhaust');
  check('P4 长休降低 1 级', exDecreased === 1);
  exhaustionRules.decreaseExhaustion('probe-exhaust');
  check('P4 降至 0 级结束实例',
    exhaustionRules.getExhaustionLevel('probe-exhaust') === 0
    && globalStatusManager.getActiveStatuses('probe-exhaust').filter(i => i.definitionId === 'exhaustion').length === 0);

  globalStatusManager.applyEffect('probe-exhaust-apply', 'exhaustion', 'combat');
  globalStatusManager.applyEffect('probe-exhaust-apply', 'exhaustion', 'combat');
  const appliedExhaust = globalStatusManager.getActiveStatuses('probe-exhaust-apply')
    .filter(i => i.definitionId === 'exhaustion');
  check('P4 applyEffect 重复施加只提升等级',
    appliedExhaust.length === 1 && appliedExhaust[0].metadata?.level === 2, appliedExhaust.map(i => i.metadata));

  let lethalResult = null;
  for (let i = 0; i < 6; i++) lethalResult = exhaustionRules.increaseExhaustion('probe-exhaust-lethal');
  check('P4 6 级力竭致命', lethalResult.level === 6 && lethalResult.lethal === true, lethalResult);
  const capped = exhaustionRules.increaseExhaustion('probe-exhaust-lethal');
  check('P4 力竭等级不超过 6', capped.level === 6, capped);

  const immunity = await jiti.import('@/data/conditionImmunity');
  check('P4 条件免疫命中标准条件',
    immunity.isImmuneToStatus({ conditionImmunities: ['麻痹'] }, 'paralyzed') === true);
  check('P4 条件别名归一（瘫痪→麻痹）',
    immunity.isImmuneToStatus({ conditionImmunities: ['瘫痪'] }, 'paralyzed') === true);
  check('P4 恐惧别名归一（恐慌→恐惧）',
    immunity.isImmuneToStatus({ conditionImmunities: ['恐慌'] }, 'frightened') === true);
  check('P4 通用效果不参与条件免疫',
    immunity.isImmuneToStatus({ conditionImmunities: ['优势'] }, 'advantage') === false);

  // ---- P3 攻击优劣势闭包接入 ----
  const advantageRules = await jiti.import('@/data/advantageRules');
  const makeCombatant = id => ({ id, name: id, isDead: false, isUnconscious: false, speed: 30 });
  globalStatusManager.applyEffect('probe-adv-target', 'prone', 'combat');
  const proneTargetResult = advantageRules.detectAdvantage({
    scene: 'attack_melee',
    attacker: makeCombatant('probe-adv-attacker'),
    target: makeCombatant('probe-adv-target'),
  });
  check('P3 倒地目标给攻击者优势',
    proneTargetResult.advantage.some(r => r.kind === 'condition'), proneTargetResult);

  globalStatusManager.applyEffect('probe-adv-prone-attacker', 'prone', 'combat');
  const proneAttackerResult = advantageRules.detectAdvantage({
    scene: 'attack_melee',
    attacker: makeCombatant('probe-adv-prone-attacker'),
    target: makeCombatant('probe-adv-clean'),
  });
  check('P3 倒地攻击者自身劣势',
    proneAttackerResult.disadvantage.some(r => r.kind === 'condition'), proneAttackerResult);

  globalStatusManager.applyEffect('probe-adv-blinded', 'blinded', 'combat');
  const blindedResult = advantageRules.detectAdvantage({
    scene: 'attack_melee',
    attacker: makeCombatant('probe-adv-blinded'),
    target: makeCombatant('probe-adv-clean-2'),
  });
  check('P3 目盲攻击者自身劣势',
    blindedResult.disadvantage.some(r => r.kind === 'condition'), blindedResult);

  globalStatusManager.applyEffect('probe-adv-invis', 'invisible', 'combat');
  const invisResult = advantageRules.detectAdvantage({
    scene: 'attack_melee',
    attacker: makeCombatant('probe-adv-clean-3'),
    target: makeCombatant('probe-adv-invis'),
  });
  check('P3 隐形目标受击劣势',
    invisResult.disadvantage.some(r => r.kind === 'condition'), invisResult);

  globalStatusManager.applyEffect('probe-adv-frightened', 'frightened', 'combat');
  const frightResult = advantageRules.detectAdvantage({
    scene: 'attack_melee',
    attacker: makeCombatant('probe-adv-frightened'),
    target: makeCombatant('probe-adv-clean-4'),
  });
  check('P3 恐惧攻击者自身劣势',
    frightResult.disadvantage.some(r => r.kind === 'condition'), frightResult);

  // ---- P3 倒地移动成本 / 起身 ----
  const combatStore = await jiti.import('@/data/combatStore');
  const moveRec = combatStore.create('探针倒地移动', [
    { name: '爬行者', isMonster: true, currentHp: 10, maxHp: 10, speed: 30 },
    { name: '力竭爬行者', isMonster: true, currentHp: 10, maxHp: 10, speed: 30, movementUsed: 25 },
  ]);
  const [crawler, tiredCrawler] = moveRec.combatants;
  globalStatusManager.applyEffect(crawler.id, 'prone', 'combat');
  globalStatusManager.applyEffect(tiredCrawler.id, 'prone', 'combat');

  const paid = combatStore.consumeMovement(moveRec.id, crawler.id, 10, 'playback', true);
  let moveAfter = combatStore.get(moveRec.id).combatants.find(c => c.id === crawler.id);
  check('P3 倒地移动 10 尺扣 20 尺移动力', paid === 10 && moveAfter.movementUsed === 20, moveAfter);

  const remain = combatStore.getRemainingMovement(moveAfter, 'playback', true);
  check('P3 倒地剩余移动力折算实际距离', remain === 5, remain);

  const rejected = combatStore.consumeMovement(moveRec.id, crawler.id, 10, 'playback', true);
  moveAfter = combatStore.get(moveRec.id).combatants.find(c => c.id === crawler.id);
  check('P3 倒地移动力不足整次拒绝', rejected === 0 && moveAfter.movementUsed === 20, moveAfter);

  combatStore.refundMovement(moveRec.id, crawler.id, 10, 'playback', true);
  moveAfter = combatStore.get(moveRec.id).combatants.find(c => c.id === crawler.id);
  check('P3 撤回倒地移动按倍率退还', moveAfter.movementUsed === 0, moveAfter.movementUsed);

  const stood = combatStore.standUpFromProne(moveRec.id, crawler.id, 'playback', true);
  moveAfter = combatStore.get(moveRec.id).combatants.find(c => c.id === crawler.id);
  const proneGone = !globalStatusManager.getActiveStatuses(crawler.id, 'combat').some(i => i.definitionId === 'prone');
  check('P3 起身消耗半速并解除倒地',
    stood.ok && stood.cost === 15 && moveAfter.movementUsed === 15 && proneGone, { stood, used: moveAfter.movementUsed, proneGone });

  const failedStand = combatStore.standUpFromProne(moveRec.id, tiredCrawler.id, 'playback', true);
  const tiredStillProne = globalStatusManager.getActiveStatuses(tiredCrawler.id, 'combat').some(i => i.definitionId === 'prone');
  check('P3 移动力不足起身失败且保持倒地',
    !failedStand.ok && tiredStillProne, { failedStand, tiredStillProne });

  // ---- 旧自定义定义兼容 ----
  library.register({
    id: 'legacy-test-status',
    name: '旧状态',
    description: '缺少 kind 的历史自定义定义',
    startTrigger: { type: 'manual', description: '' },
    endTrigger: { type: 'manual', description: '' },
    duration: { type: 'permanent' },
    effects: [],
  });
  check('缺失 kind 归一为 effect', library.get('legacy-test-status')?.kind === 'effect');

  let invalidThrew = false;
  try {
    library.register({
      id: 'invalid-kind-status',
      kind: 'nope',
      name: '非法分类',
      description: '',
      startTrigger: { type: 'manual', description: '' },
      endTrigger: { type: 'manual', description: '' },
      duration: { type: 'permanent' },
      effects: [],
    });
  } catch {
    invalidThrew = true;
  }
  check('非法 kind 注册抛错', invalidThrew === true);

  console.log(`\n=== 标准条件模型探针: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) { console.log('FAILED: ' + failures.join(', ')); process.exit(1); }
}

main().catch(e => { console.error(e); process.exit(1); });
