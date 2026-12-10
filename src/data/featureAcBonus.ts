// 主动特性 AC 加值派生：把「某属性调整值（至少为 N）」翻译成实例级 ac_modifier 数值。
// 数据驱动特性（如塔莎的万事坩埚 · 剑歌：AC 加智力调整值，至少 +1）走 status 通道，
// 加值在施用者角色卡上推导后写入状态实例 metadata.acBonus（AC 结算见 combatStore.getStatusAcBonus）。
// 纯函数、无副作用，便于探针在 node 直测。
import type { AbilityKey, Character } from '@/types/character';

export function abilityAcBonus(
  character: Character | null | undefined,
  ability: AbilityKey,
  min = 0,
): number {
  const entry = character?.abilities?.[ability];
  const modifier = entry?.modifier;
  if (typeof modifier === 'number' && Number.isFinite(modifier)) {
    return Math.max(min, modifier);
  }
  const score = entry?.score;
  if (typeof score === 'number' && Number.isFinite(score)) {
    return Math.max(min, Math.floor((score - 10) / 2));
  }
  return min;
}
