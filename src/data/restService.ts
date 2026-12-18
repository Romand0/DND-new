// 团组剧情层统一休息服务：短休/长休的唯一编排入口。
// 角色卡与剧情当前帷幕都调用这里，保证资源恢复、状态结束、时间推进与日志口径一致。
import type { Character } from '@/types/character';
import { characterStore } from './characterStore';
import { decreaseExhaustion, getExhaustionLevel } from './exhaustionRules';
import { globalStatusManager } from './statusManager';
import statusLibrary from './statusLibrary';
import gameTimeStore from './gameTimeStore';
import calendarStore from './calendarStore';
import { rollDice, type DiceType } from './diceService';
import { pushCharacterLog } from '@/lib/characterLog';
import { getActiveIsolatedCharacterIds, recordIsolatedTimeEntry } from './downtimeIsolation';
import { settleGameDays } from '@/lib/downtimeSettlementApply';

export type RestKind = 'short' | 'long';

export interface RestOptions {
  /** 目标角色；缺省 = 当前团组全部可见角色 */
  characterIds?: string[];
  /** 是否推进游戏时钟（剧情层默认 true，角色卡快捷入口传 false） */
  advanceTime?: boolean;
  /** 短休期间各角色花费的生命骰数量：characterId → 数量（仅 short 生效） */
  hitDiceToSpend?: Record<string, number>;
}

export interface RestCharacterResult {
  characterId: string;
  name: string;
  spellSlots: string[];
  featurePools: string[];
  exhaustionBefore: number;
  exhaustionAfter: number;
  hpRestored: number;
  hitDiceRestored: number;
  /** 短休花费的生命骰数量 */
  hitDiceSpent: number;
  /** 休憩曲额外恢复（仅吟游诗人休憩曲生效时存在） */
  songOfRest?: { sides: number; roll: number };
  statusesEnded: string[];
}

export interface RestResult {
  kind: RestKind;
  minutesAdvanced: number;
  characters: RestCharacterResult[];
}

/** 5e 休息时长：短休 1 小时、长休 8 小时 */
const REST_MINUTES: Record<RestKind, number> = { short: 60, long: 480 };

/**
 * 推进游戏时间。日历挂钩时钟时由时钟订阅自动跨天；
 * 未挂钩时按分钟总数计算 dayDelta 后显式补天，保证日期同步。
 * 每跨过 0 点一次触发一次休整午夜结算（回拨/直设时间不触发，见 specs/downtime-desk）。
 */
export function advanceGameMinutes(minutes: number): void {
  if (!Number.isFinite(minutes) || minutes === 0) return;
  const cal = calendarStore.get();
  const t = gameTimeStore.get();
  // 跨午夜次数按推进前时刻 + 分钟数推算：负数（回拨）不结算，避免回滚已结算日
  const crossings = minutes > 0 ? Math.max(0, Math.floor((t.hour * 60 + t.minute + minutes) / 1440)) : 0;
  if (cal.linkedToClock) {
    gameTimeStore.addMinutes(minutes);
  } else {
    const total = t.hour * 60 + t.minute + minutes;
    const dayDelta = Math.floor(total / 1440);
    const rem = ((total % 1440) + 1440) % 1440;
    gameTimeStore.set(Math.floor(rem / 60), rem % 60);
    if (dayDelta !== 0) calendarStore.addDays(dayDelta);
  }
  if (crossings > 0) void settleGameDays(crossings);
}

/**
 * 结束声明了「休息结束」的状态。力竭例外：它按等级递减，由 decreaseExhaustion 处理。
 * 同时覆盖角色卡持久源与全局内存实例，返回被结束的状态名。
 */
function endRestStatuses(charId: string): string[] {
  const char = characterStore.get(charId);
  if (!char) return [];

  const ended: string[] = [];
  const statuses = char.statuses ?? [];
  const remaining = statuses.filter((instance) => {
    if (!instance.isActive) return true;
    if (instance.definitionId === 'exhaustion') return true;
    const definition = statusLibrary.get(instance.definitionId);
    if (definition?.endTrigger?.type !== 'rest') return true;
    ended.push(definition.name);
    return false;
  });
  if (remaining.length !== statuses.length) {
    characterStore.update(charId, { statuses: remaining });
  }

  for (const instance of globalStatusManager.getActiveStatuses(charId)) {
    if (instance.definitionId === 'exhaustion') continue;
    const definition = statusLibrary.get(instance.definitionId);
    if (definition?.endTrigger?.type !== 'rest') continue;
    globalStatusManager.declareEnd(instance.instanceId);
    if (!ended.includes(definition.name)) ended.push(definition.name);
  }
  return ended;
}

/** 长休恢复生命值与生命骰（至多一半，至少 1 颗） */
function restoreLongRestVitals(charId: string): { hpRestored: number; hitDiceRestored: number } {
  const char = characterStore.get(charId);
  if (!char) return { hpRestored: 0, hitDiceRestored: 0 };

  const maxHp = Math.max(0, char.maxHp ?? 0);
  const currentHp = Math.max(0, char.currentHp ?? 0);
  const hpRestored = Math.max(0, maxHp - currentHp);

  const total = Math.max(0, char.hitDice?.total ?? 0);
  const used = Math.max(0, char.hitDice?.used ?? 0);
  const regain = total > 0 ? Math.max(1, Math.floor(total / 2)) : 0;
  const hitDiceRestored = Math.min(used, regain);

  if (hpRestored === 0 && hitDiceRestored === 0) return { hpRestored: 0, hitDiceRestored: 0 };
  characterStore.update(charId, {
    currentHp: maxHp,
    ...(char.hitDice ? { hitDice: { ...char.hitDice, used: used - hitDiceRestored } } : {}),
  });
  return { hpRestored, hitDiceRestored };
}

/** 从生命骰类型（如 "d8"）解析面数；非标准骰返回 0。 */
function hitDieSides(type: string | undefined): number {
  const matched = String(type ?? '').match(/d(\d+)/i);
  const sides = matched ? parseInt(matched[1], 10) : 0;
  return [4, 6, 8, 10, 12, 20].includes(sides) ? sides : 0;
}

const SONG_OF_REST_FEATURE = '休憩曲';

/** 汇总角色当前活跃状态定义 id（角色卡持久源 + 内存全局实例），跳过已过期条目 */
function activeDefinitionIds(charId: string, char: Character): Set<string> {
  const ids = new Set<string>();
  const now = Date.now();
  for (const instance of char.statuses ?? []) {
    if (!instance.isActive) continue;
    if (instance.expiresAt && instance.expiresAt <= now) continue;
    ids.add(instance.definitionId);
  }
  for (const instance of globalStatusManager.getActiveStatuses(charId)) {
    ids.add(instance.definitionId);
  }
  return ids;
}

function hasSongOfRest(char: Character): boolean {
  return (char.features ?? []).some((feature) => feature.name === SONG_OF_REST_FEATURE);
}

/** 休憩曲骰面：9/13/17 级递进 d6→d8→d10→d12，用角色等级近似吟游诗人职业等级 */
function songOfRestSides(level: number): number {
  if (level >= 17) return 12;
  if (level >= 13) return 10;
  if (level >= 9) return 8;
  return 6;
}

function resolveTargetIds(characterIds?: string[]): string[] {
  const explicit = characterIds?.filter(Boolean) ?? [];
  if (explicit.length > 0) return explicit.filter((id, index, list) => list.indexOf(id) === index);
  // 默认全团可见角色：排除当前休整隔离态角色（其在独立计时器下，不随团队长/短休）
  const isolated = getActiveIsolatedCharacterIds();
  return characterStore.getAllVisible()
    .map((char) => char.id)
    .filter((id) => !isolated.has(id))
    .filter((id, index, list) => list.indexOf(id) === index);
}

/**
 * 本次休息中可提供休憩曲加成的最高骰面：仅统计休息目标内清醒（非昏迷）的吟游诗人；
 * 多名吟游诗人取最高骰面，不叠加。无可用演奏者返回 0。
 */
export function songOfRestBonusSidesForRest(characterIds?: string[]): number {
  let best = 0;
  for (const charId of resolveTargetIds(characterIds)) {
    const char = characterStore.get(charId);
    if (!char || !hasSongOfRest(char)) continue;
    if (activeDefinitionIds(charId, char).has('unconscious')) continue;
    best = Math.max(best, songOfRestSides(char.level ?? 0));
  }
  return best;
}

/** 角色能否听见休憩曲：不处于耳聋或昏迷状态 */
export function canHearSongOfRest(charId: string): boolean {
  const char = characterStore.get(charId);
  if (!char) return false;
  const ids = activeDefinitionIds(charId, char);
  return !ids.has('deafened') && !ids.has('unconscious');
}

/**
 * 短休花费生命骰恢复生命值：每颗掷生命骰 + 体质调整值，总恢复量叠加后
 * clamp 到最大生命值。songOfRestSides>0 且实际花费≥1 颗时追加一次休憩曲掷骰。
 * 返回实际恢复量与花费数量（受可用生命骰限制）。
 */
function spendShortRestHitDice(
  charId: string,
  count: number,
  songOfRestSides = 0,
): { hpRestored: number; hitDiceSpent: number; rolls: number[]; songOfRest?: { sides: number; roll: number } } {
  const char = characterStore.get(charId);
  if (!char || !Number.isFinite(count) || count <= 0) return { hpRestored: 0, hitDiceSpent: 0, rolls: [] };

  const sides = hitDieSides(char.hitDice?.type);
  const total = Math.max(0, char.hitDice?.total ?? 0);
  const used = Math.max(0, char.hitDice?.used ?? 0);
  const available = Math.max(0, total - used);
  const spend = Math.min(Math.floor(count), available);
  if (spend <= 0 || sides === 0) return { hpRestored: 0, hitDiceSpent: 0, rolls: [] };

  const rolls = rollDice({ sides: sides as DiceType, count: spend, mode: 'independent' }).values;
  const conMod = char.abilities?.constitution?.modifier ?? 0;
  const songRoll = songOfRestSides > 0
    ? rollDice({ sides: songOfRestSides as DiceType, count: 1, mode: 'independent' }).values[0]
    : 0;
  const rawHeal = rolls.reduce((sum, value) => sum + value, 0) + conMod * spend + songRoll;
  const maxHp = Math.max(0, char.maxHp ?? 0);
  const currentHp = Math.max(0, char.currentHp ?? 0);
  const nextHp = Math.min(maxHp, Math.max(currentHp, currentHp + rawHeal));
  const hpRestored = nextHp - currentHp;

  characterStore.update(charId, {
    currentHp: nextHp,
    ...(char.hitDice ? { hitDice: { ...char.hitDice, used: used + spend } } : {}),
  });
  return {
    hpRestored,
    hitDiceSpent: spend,
    rolls,
    ...(songRoll > 0 ? { songOfRest: { sides: songOfRestSides, roll: songRoll } } : {}),
  };
}

/** 每个角色写一条合并休息日志；无任何恢复时跳过，避免噪声 */
function writeRestLog(result: RestCharacterResult, kind: RestKind): void {
  const parts: string[] = [];
  if (result.spellSlots.length) parts.push(`法术位：${result.spellSlots.join('、')}`);
  if (result.featurePools.length) parts.push(`特性资源：${result.featurePools.join('、')}`);
  if (result.exhaustionAfter < result.exhaustionBefore) {
    parts.push(`力竭 ${result.exhaustionBefore} → ${result.exhaustionAfter}`);
  }
  if (result.hpRestored > 0) parts.push(`生命 +${result.hpRestored}`);
  if (result.hitDiceRestored > 0) parts.push(`生命骰 +${result.hitDiceRestored}`);
  if (result.hitDiceSpent > 0) parts.push(`花费生命骰 ${result.hitDiceSpent}`);
  if (result.songOfRest) parts.push(`休憩曲 +${result.songOfRest.roll}`);
  if (result.statusesEnded.length) parts.push(`结束状态：${result.statusesEnded.join('、')}`);
  if (parts.length === 0) return;

  pushCharacterLog(result.characterId, {
    category: 'growth',
    kind: kind === 'long' ? 'rest_long' : 'rest_short',
    title: `${kind === 'long' ? '长休' : '短休'}：${parts.join('；')}`,
    source: 'store',
  });
}

/**
 * 执行一次休息。默认作用于当前团组全部可见角色并推进游戏时间；
 * 角色卡快捷入口传 characterIds 与 advanceTime: false，只做该角色的资源恢复。
 */
export function performRest(kind: RestKind, options: RestOptions = {}): RestResult {
  const targets = resolveTargetIds(options.characterIds);
  const songOfRestBonusSides = kind === 'short' ? songOfRestBonusSidesForRest(targets) : 0;
  // 隔离角色在独立计时器下休息：休息时长计入其非休整耗时（仅剧情层推进时间的入口）
  const isolatedIds = options.advanceTime === false ? new Set<string>() : getActiveIsolatedCharacterIds();

  const characters: RestCharacterResult[] = [];
  for (const characterId of targets) {
    const char: Character | null = characterStore.get(characterId);
    if (!char) continue;

    const exhaustionBefore = getExhaustionLevel(characterId);
    const statusesEnded = endRestStatuses(characterId);
    const spellSlots = characterStore.resetSpellSlots(characterId, kind, { silent: true });
    const featurePools = characterStore.resetFeaturePools(characterId, kind, { silent: true });
    const exhaustionAfter = kind === 'long' ? decreaseExhaustion(characterId) : exhaustionBefore;
    const longVitals = kind === 'long'
      ? restoreLongRestVitals(characterId)
      : { hpRestored: 0, hitDiceRestored: 0 };
    const shortHitDice: ReturnType<typeof spendShortRestHitDice> = kind === 'short'
      ? spendShortRestHitDice(
          characterId,
          options.hitDiceToSpend?.[characterId] ?? 0,
          songOfRestBonusSides > 0 && canHearSongOfRest(characterId) ? songOfRestBonusSides : 0,
        )
      : { hpRestored: 0, hitDiceSpent: 0, rolls: [] };
    const hpRestored = longVitals.hpRestored + shortHitDice.hpRestored;
    const hitDiceRestored = longVitals.hitDiceRestored;

    const result: RestCharacterResult = {
      characterId,
      name: char.name,
      spellSlots,
      featurePools,
      exhaustionBefore,
      exhaustionAfter,
      hpRestored,
      hitDiceRestored,
      hitDiceSpent: shortHitDice.hitDiceSpent,
      songOfRest: shortHitDice.songOfRest,
      statusesEnded,
    };
    writeRestLog(result, kind);
    if (isolatedIds.has(characterId)) {
      recordIsolatedTimeEntry(
        characterId,
        kind === 'long' ? 'rest_long' : 'rest_short',
        REST_MINUTES[kind],
        kind === 'long' ? '长休' : '短休',
      );
    }
    characters.push(result);
  }

  const minutesAdvanced = options.advanceTime === false ? 0 : REST_MINUTES[kind];
  if (minutesAdvanced > 0) advanceGameMinutes(minutesAdvanced);

  return { kind, minutesAdvanced, characters };
}
