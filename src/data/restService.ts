// 团组剧情层统一休息服务：短休/长休的唯一编排入口。
// 角色卡与剧情当前帷幕都调用这里，保证资源恢复、状态结束、时间推进与日志口径一致。
import type { Character } from '@/types/character';
import { characterStore } from './characterStore';
import { decreaseExhaustion, getExhaustionLevel } from './exhaustionRules';
import { globalStatusManager } from './statusManager';
import statusLibrary from './statusLibrary';
import gameTimeStore from './gameTimeStore';
import calendarStore from './calendarStore';
import { pushCharacterLog } from '@/lib/characterLog';

export type RestKind = 'short' | 'long';

export interface RestOptions {
  /** 目标角色；缺省 = 当前团组全部可见角色 */
  characterIds?: string[];
  /** 是否推进游戏时钟（剧情层默认 true，角色卡快捷入口传 false） */
  advanceTime?: boolean;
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
 */
export function advanceGameMinutes(minutes: number): void {
  if (!Number.isFinite(minutes) || minutes === 0) return;
  const cal = calendarStore.get();
  const t = gameTimeStore.get();
  if (cal.linkedToClock) {
    gameTimeStore.addMinutes(minutes);
    return;
  }
  const total = t.hour * 60 + t.minute + minutes;
  const dayDelta = Math.floor(total / 1440);
  const rem = ((total % 1440) + 1440) % 1440;
  gameTimeStore.set(Math.floor(rem / 60), rem % 60);
  if (dayDelta !== 0) calendarStore.addDays(dayDelta);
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
  const explicit = options.characterIds?.filter(Boolean) ?? [];
  const targets = (explicit.length > 0
    ? explicit
    : characterStore.getAllVisible().map((char) => char.id)
  ).filter((id, index, list) => list.indexOf(id) === index);

  const characters: RestCharacterResult[] = [];
  for (const characterId of targets) {
    const char: Character | null = characterStore.get(characterId);
    if (!char) continue;

    const exhaustionBefore = getExhaustionLevel(characterId);
    const statusesEnded = endRestStatuses(characterId);
    const spellSlots = characterStore.resetSpellSlots(characterId, kind, { silent: true });
    const featurePools = characterStore.resetFeaturePools(characterId, kind, { silent: true });
    const exhaustionAfter = kind === 'long' ? decreaseExhaustion(characterId) : exhaustionBefore;
    const { hpRestored, hitDiceRestored } = kind === 'long'
      ? restoreLongRestVitals(characterId)
      : { hpRestored: 0, hitDiceRestored: 0 };

    const result: RestCharacterResult = {
      characterId,
      name: char.name,
      spellSlots,
      featurePools,
      exhaustionBefore,
      exhaustionAfter,
      hpRestored,
      hitDiceRestored,
      statusesEnded,
    };
    writeRestLog(result, kind);
    characters.push(result);
  }

  const minutesAdvanced = options.advanceTime === false ? 0 : REST_MINUTES[kind];
  if (minutesAdvanced > 0) advanceGameMinutes(minutesAdvanced);

  return { kind, minutesAdvanced, characters };
}
