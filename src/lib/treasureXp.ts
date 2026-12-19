import type { Treasure, TreasureExperiencePlan } from '@/types/treasure';

/** 取宝藏的可选经验方案列表（兼容旧数据缺字段） */
export function getTreasureXpPlans(treasure: Treasure | null | undefined): TreasureExperiencePlan[] {
  return treasure?.experiencePlans ?? [];
}

/** 解析当前生效的经验总额：应用了可选方案则覆盖默认经验值 */
export function resolveTreasureXp(
  treasure: Treasure,
  planId: string | null,
): { total: number; plan: TreasureExperiencePlan | null } {
  const plan = planId
    ? (treasure.experiencePlans ?? []).find((p) => p.id === planId) ?? null
    : null;
  const rawTotal = plan ? plan.experience : (treasure.experience ?? 0);
  const total = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.floor(rawTotal) : 0;
  return { total, plan };
}

/** 平分经验：每人向下取整，余数留作未分配 */
export function splitXpEvenly(
  totalXp: number,
  participantCount: number,
): { share: number; remainder: number } {
  if (!Number.isFinite(totalXp) || totalXp <= 0 || participantCount <= 0) {
    return { share: 0, remainder: 0 };
  }
  const total = Math.floor(totalXp);
  const share = Math.floor(total / participantCount);
  return { share, remainder: total - share * participantCount };
}
