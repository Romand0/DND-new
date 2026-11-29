// 体系容器「本等级可选成员数」规则表。
// 种子只描述「卓越战技」容器的全部候选成员与容器资源（卓越骰），并未记录各等级可学数量；
// 数量规则来自 PHB：战斗大师 3 级学 3 项，7/10/15 级各再学 2 项（上限 9）。
// 这里集中声明，成长路径用它生成选择项，角色卡用它审计超发/漏发。

export interface SystemSelectionGain {
  level: number;
  count: number;
}

export const SYSTEM_SELECTION_RULES: Record<string, SystemSelectionGain[]> = {
  卓越战技: [
    { level: 3, count: 3 },
    { level: 7, count: 2 },
    { level: 10, count: 2 },
    { level: 15, count: 2 },
  ],
};

export function systemSelectionGains(system: string | undefined): SystemSelectionGain[] {
  if (!system) return [];
  return SYSTEM_SELECTION_RULES[system] ?? [];
}

/** 该等级新增可选成员数；非成长等级返回 0 */
export function systemSelectionGain(system: string | undefined, level: number): number {
  return systemSelectionGains(system).find((gain) => gain.level === level)?.count ?? 0;
}

/** 截至该等级累计可选成员上限 */
export function systemSelectionTotalLimit(system: string | undefined, level: number): number {
  return systemSelectionGains(system)
    .filter((gain) => gain.level <= level)
    .reduce((sum, gain) => sum + gain.count, 0);
}
