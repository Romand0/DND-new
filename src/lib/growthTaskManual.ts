import type { Character } from '@/types/character';
import type { CharacterOption } from '@/types/characterOption';
import type { GrowthPath, GrowthTaskItem } from '@/types/growthTask';
import { buildGrowthPath } from '@/lib/growthPath';
import { buildGrowthTaskItems } from '@/lib/growthTaskRules';

export interface ManualGrowthTaskDraft {
  path: GrowthPath;
  milestone: GrowthPath['milestones'][number];
  items: GrowthTaskItem[];
}

/** DM 手工任务：取路径里程碑，并把数据缺失项转成可填写的手工补充子项。 */
export function buildManualGrowthTaskDraft(
  character: Character,
  targetLevel: number,
  options: CharacterOption[],
): ManualGrowthTaskDraft | null {
  const path = buildGrowthPath(character, options);
  const milestone = path.milestones[targetLevel - 1];
  if (!milestone) return null;
  const items: GrowthTaskItem[] = buildGrowthTaskItems(milestone);
  milestone.gaps.forEach((gap, index) => {
    items.push({
      id: `manual-gap-${index}`,
      kind: 'manual',
      label: `手工补充：${gap.message}`,
      required: false,
      source: 'manual',
    });
  });
  return { path, milestone, items };
}
