// 探针：团组剧情层统一休息服务（短休/长休资源恢复、状态结束、时间推进、日志）
// 运行：QUIET=1 node scripts/probes/probe-rest-service.cjs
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
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}
if (typeof globalThis.window === 'undefined') {
  globalThis.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });

async function main() {
  const restService = await jiti.import('@/data/restService');
  const { characterStore } = await jiti.import('@/data/characterStore');
  const statusLibrary = (await jiti.import('@/data/statusLibrary')).default;
  const gameTimeStore = (await jiti.import('@/data/gameTimeStore')).default;
  const calendarStore = (await jiti.import('@/data/calendarStore')).default;

  // 注册一个「休息结束」测试状态，覆盖力竭之外的通用结束路径
  statusLibrary.register({
    id: 'probe_rest_effect',
    kind: 'effect',
    name: '探针休息效果',
    description: '测试用：长休结束',
    startTrigger: { type: 'manual', description: '测试施加' },
    endTrigger: { type: 'rest', description: '长休结束' },
    duration: { type: 'permanent' },
    effects: [],
  });

  const wizard = characterStore.add({
    name: '探针法师',
    level: 5,
    profession: { class: '法师' },
    maxHp: 40,
    currentHp: 10,
    hitDice: { type: 'd6', total: 5, used: 3 },
    spells: {
      cantrips: [],
      spellSlots: {
        level1: { max: 4, used: 2 },
        level2: { max: 3, used: 1 },
      },
      custom: [],
    },
    features: [
      { name: '气', description: '', category: '职业特性', resource: 'pool', poolFormula: { type: 'classLevel', multiplier: 1, restKind: 'short' } },
      { name: '引导神力', description: '', category: '职业特性', resource: 'pool', poolFormula: { type: 'fixed', value: 1, restKind: 'long' } },
    ],
    featurePools: { 'feature:气': { used: 2 }, 'feature:引导神力': { used: 1 } },
  });
  characterStore.update(wizard.id, {
    statuses: [
      {
        instanceId: 'probe-exhaustion',
        definitionId: 'exhaustion',
        targetId: wizard.id,
        scope: 'global',
        isActive: true,
        declaredAt: Date.now(),
        expirePolicy: 'manual',
        metadata: { level: 2 },
      },
      {
        instanceId: 'probe-rest-effect',
        definitionId: 'probe_rest_effect',
        targetId: wizard.id,
        scope: 'global',
        isActive: true,
        declaredAt: Date.now(),
        expirePolicy: 'manual',
        metadata: {},
      },
    ],
  });

  // ---- 长休：法术位 / 特性池 / 力竭 / 生命 / 生命骰 / 休息状态 ----
  const longResult = restService.performRest('long', { characterIds: [wizard.id], advanceTime: false });
  const longChar = longResult.characters[0];
  check('长休命中 1 个角色', longResult.characters.length === 1, longResult);
  check('长休恢复法术位', longChar.spellSlots.includes('1环') && longChar.spellSlots.includes('2环'), longChar.spellSlots);
  check('长休恢复全部特性池', longChar.featurePools.includes('气') && longChar.featurePools.includes('引导神力'), longChar.featurePools);
  check('长休力竭 -1', longChar.exhaustionBefore === 2 && longChar.exhaustionAfter === 1, longChar);
  check('长休回满生命', longChar.hpRestored === 30, longChar.hpRestored);
  check('长休恢复一半生命骰', longChar.hitDiceRestored === 2, longChar.hitDiceRestored);
  check('长休结束休息状态', longChar.statusesEnded.includes('探针休息效果'), longChar.statusesEnded);

  const afterLong = characterStore.get(wizard.id);
  check('法术位 used 归零', afterLong.spells.spellSlots.level1.used === 0 && afterLong.spells.spellSlots.level2.used === 0, afterLong.spells.spellSlots);
  check('特性池 used 归零', afterLong.featurePools['feature:气'].used === 0 && afterLong.featurePools['feature:引导神力'].used === 0, afterLong.featurePools);
  check('生命回满', afterLong.currentHp === 40, afterLong.currentHp);
  check('生命骰 used 降低', afterLong.hitDice.used === 1, afterLong.hitDice);
  check('休息状态已移除', !(afterLong.statuses ?? []).some(s => s.definitionId === 'probe_rest_effect' && s.isActive), afterLong.statuses);
  check('力竭等级降为 1', afterLong.statuses.find(s => s.definitionId === 'exhaustion')?.metadata?.level === 1, afterLong.statuses);

  const queue = JSON.parse(localStorage.getItem('dnd-character-log-queue') || '[]');
  check('写入长休日志', queue.some(e => e.characterId === wizard.id && e.kind === 'rest_long'), queue);

  // ---- 短休：契约施法者恢复契约法术位 ----
  const warlock = characterStore.add({
    name: '探针邪术师',
    level: 3,
    profession: { class: '邪术师' },
    spells: {
      cantrips: [],
      spellSlots: { level2: { max: 2, used: 1 } },
      custom: [],
    },
  });
  const shortResult = restService.performRest('short', { characterIds: [warlock.id], advanceTime: false });
  const warlockAfter = characterStore.get(warlock.id);
  check('短休恢复契约法术位', warlockAfter.spells.spellSlots.level2.used === 0, warlockAfter.spells.spellSlots);
  check('短休结果含契约环位', shortResult.characters[0].spellSlots.includes('2环'), shortResult.characters[0].spellSlots);

  // ---- 短休：普通施法者法术位不恢复 ----
  const wizard2 = characterStore.add({
    name: '探针法师2',
    level: 5,
    profession: { class: '法师' },
    spells: {
      cantrips: [],
      spellSlots: { level1: { max: 4, used: 2 } },
      custom: [],
    },
  });
  restService.performRest('short', { characterIds: [wizard2.id], advanceTime: false });
  const wizard2After = characterStore.get(wizard2.id);
  check('短休不恢复普通法术位', wizard2After.spells.spellSlots.level1.used === 2, wizard2After.spells.spellSlots);

  // ---- 短休：花费生命骰恢复生命（每颗掷骰 + 体质调整值，统一结算）----
  const rester = characterStore.add({
    name: '探针战士',
    level: 5,
    profession: { class: '战士' },
    maxHp: 50,
    currentHp: 20,
    hitDice: { type: 'd8', total: 5, used: 1 },
    abilities: {
      strength: { score: 16, modifier: 3 },
      dexterity: { score: 12, modifier: 1 },
      constitution: { score: 14, modifier: 2 },
      intelligence: { score: 10, modifier: 0 },
      wisdom: { score: 10, modifier: 0 },
      charisma: { score: 10, modifier: 0 },
    },
  });
  const originalRandom = Math.random;
  Math.random = () => 0.5; // d8 每颗掷出 5：两颗 10 + 体质 2×2 = 14
  const shortHitResult = restService.performRest('short', {
    characterIds: [rester.id],
    advanceTime: false,
    hitDiceToSpend: { [rester.id]: 2 },
  });
  Math.random = originalRandom;
  const resterAfter = characterStore.get(rester.id);
  const resterResult = shortHitResult.characters[0];
  check('短休花费 2 颗生命骰', resterResult.hitDiceSpent === 2, resterResult.hitDiceSpent);
  check('短休恢复 14 生命', resterResult.hpRestored === 14, resterResult.hpRestored);
  check('短休后生命 = 34', resterAfter.currentHp === 34, resterAfter.currentHp);
  check('生命骰 used 1 → 3', resterAfter.hitDice.used === 3, resterAfter.hitDice);

  // 花费数量超过可用生命骰时按可用数量封顶
  const capped = characterStore.add({
    name: '探针封顶',
    level: 1,
    profession: { class: '战士' },
    maxHp: 20,
    currentHp: 5,
    hitDice: { type: 'd10', total: 1, used: 0 },
  });
  const capResult = restService.performRest('short', {
    characterIds: [capped.id],
    advanceTime: false,
    hitDiceToSpend: { [capped.id]: 5 },
  });
  check('花费数量按可用生命骰封顶', capResult.characters[0].hitDiceSpent === 1, capResult.characters[0]);
  const noDiceResult = restService.performRest('short', {
    characterIds: [capped.id],
    advanceTime: false,
    hitDiceToSpend: { [capped.id]: 1 },
  });
  check('无可用生命骰时不扣骰', noDiceResult.characters[0].hitDiceSpent === 0, noDiceResult.characters[0]);

  // ---- 短休：休憩曲（吟游诗人被动，额外 1dX，按等级缩放，不叠加）----
  const bard = characterStore.add({
    name: '探针吟游诗人',
    level: 9,
    profession: { class: '吟游诗人' },
    features: [{ name: '休憩曲', description: '', category: '职业特性' }],
  });
  const listener = characterStore.add({
    name: '探针听众',
    level: 5,
    profession: { class: '战士' },
    maxHp: 50,
    currentHp: 20,
    hitDice: { type: 'd8', total: 5, used: 1 },
    abilities: { constitution: { score: 14, modifier: 2 } },
  });
  const originalRandom2 = Math.random;
  Math.random = () => 0.5;
  const songResult = restService.performRest('short', {
    characterIds: [bard.id, listener.id],
    advanceTime: false,
    hitDiceToSpend: { [listener.id]: 2 },
  });
  Math.random = originalRandom2;
  const listenerResult = songResult.characters.find(c => c.characterId === listener.id);
  const bardResult = songResult.characters.find(c => c.characterId === bard.id);
  // d8 两颗 = 10，体质 2×2 = 4，休憩曲 d8（9级）= 5 → 19
  check('休憩曲额外恢复 d8', listenerResult && listenerResult.songOfRest?.sides === 8 && listenerResult.songOfRest?.roll === 5, listenerResult);
  check('休憩曲计入总恢复', listenerResult && listenerResult.hpRestored === 19, listenerResult);
  check('未花费生命骰的吟游诗人无休憩曲', bardResult && !bardResult.songOfRest, bardResult);

  const deafListener = characterStore.add({
    name: '探针失聪听众',
    level: 5,
    profession: { class: '战士' },
    maxHp: 50,
    currentHp: 20,
    hitDice: { type: 'd8', total: 5, used: 1 },
    abilities: { constitution: { score: 14, modifier: 2 } },
  });
  characterStore.update(deafListener.id, {
    statuses: [
      {
        instanceId: 'probe-deafened',
        definitionId: 'deafened',
        targetId: deafListener.id,
        scope: 'global',
        isActive: true,
        declaredAt: Date.now(),
        expirePolicy: 'manual',
      },
    ],
  });
  const originalRandom3 = Math.random;
  Math.random = () => 0.5;
  const deafResult = restService.performRest('short', {
    characterIds: [bard.id, deafListener.id],
    advanceTime: false,
    hitDiceToSpend: { [deafListener.id]: 1 },
  });
  Math.random = originalRandom3;
  const deafCharResult = deafResult.characters.find(c => c.characterId === deafListener.id);
  // 1 颗 d8 = 5 + 体质 2 = 7，耳聋不吃休憩曲
  check('耳聋听众不获休憩曲', deafCharResult && !deafCharResult.songOfRest && deafCharResult.hpRestored === 7, deafCharResult);

  const bard17 = characterStore.add({
    name: '探针高阶吟游诗人',
    level: 17,
    profession: { class: '吟游诗人' },
    features: [{ name: '休憩曲', description: '', category: '职业特性' }],
  });
  check('多名吟游诗人取最高骰面 d12', restService.songOfRestBonusSidesForRest([bard.id, bard17.id]) === 12, null);
  check('非休息目标的吟游诗人不提供加成', restService.songOfRestBonusSidesForRest([listener.id]) === 0, null);

  // ---- 时间推进：22:00 长休 8 小时跨天到 06:00 ----
  gameTimeStore.set(22, 0);
  calendarStore.setDate(2026, 10, true);
  calendarStore.setLinked(false);
  const beforeDay = calendarStore.get().dayOfYear;
  restService.performRest('long', { characterIds: [wizard.id] });
  const timeAfter = gameTimeStore.get();
  const calAfter = calendarStore.get();
  check('长休推进 8 小时', timeAfter.hour === 6 && timeAfter.minute === 0, timeAfter);
  check('长休跨天', calAfter.dayOfYear === beforeDay + 1, { beforeDay, after: calAfter.dayOfYear });

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) console.log('FAILURES: ' + failures.join(', '));
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
