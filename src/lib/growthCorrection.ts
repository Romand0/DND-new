// 校正任务草稿：把体系选择超发/漏发项初始化成可填写的成长任务子项。
// 若存在唯一未完成任务，则把它的子项/选择/里程碑并入同一任务，旧任务由服务端取消。
import type { Character } from '@/types/character';
import type { GrowthTask, GrowthTaskChoices, GrowthTaskItem } from '@/types/growthTask';
import type { SystemSelectionAudit } from '@/lib/systemSelection';
import { getEffectiveLevel, getProficiencyBonus } from '@/lib/experience';

export interface CorrectionTaskDraft {
  fromLevel: number;
  targetLevel: number;
  pathVersion: string;
  pathSnapshot: GrowthTask['pathSnapshot'];
  items: GrowthTaskItem[];
  choices: GrowthTaskChoices;
  sourceTaskIds: string[];
}

function correctionItem(audit: SystemSelectionAudit): GrowthTaskItem {
  return {
    id: `correction-${audit.system}`,
    kind: 'feature-choice',
    label: `校正${audit.system}（保留 ${audit.limit} 项）`,
    required: true,
    source: 'manual',
    selectCount: audit.limit,
    system: audit.system,
    containerName: audit.containerName,
    options: audit.members.map((member) => ({
      id: member.name,
      label: member.name,
      description: member.description,
      level: member.level,
      role: member.role,
      system: member.system,
      source: member.source,
    })),
  };
}

export function buildCorrectionTaskDraft(
  character: Character,
  audits: SystemSelectionAudit[],
  pendingTask: GrowthTask | null,
  now = Date.now(),
): CorrectionTaskDraft | null {
  if (audits.length === 0) return null;
  const level = getEffectiveLevel(character);
  const items = audits.map(correctionItem);
  const choices: GrowthTaskChoices = pendingTask?.choices ? { ...pendingTask.choices } : {};
  const featureChoices = { ...(choices.featureChoices ?? {}) };
  for (const audit of audits) {
    const itemId = `correction-${audit.system}`;
    featureChoices[itemId] = audit.selectedNames
      .filter((name) => audit.members.some((member) => member.name === name))
      .slice(0, audit.limit);
  }
  choices.featureChoices = featureChoices;

  const signature = audits
    .map((audit) => `${audit.system}:${audit.selectedCount}/${audit.limit}`)
    .join(',');
  const baseVersion = pendingTask?.pathVersion ?? `level-${level}`;
  const pathVersion = `${baseVersion}~correction:${signature}:${now}`.slice(0, 200);

  if (pendingTask) {
    return {
      fromLevel: pendingTask.fromLevel,
      targetLevel: pendingTask.targetLevel,
      pathVersion,
      pathSnapshot: pendingTask.pathSnapshot,
      items: [...items, ...pendingTask.items],
      choices,
      sourceTaskIds: [pendingTask.id],
    };
  }

  return {
    fromLevel: level,
    targetLevel: level,
    pathVersion,
    pathSnapshot: {
      level,
      proficiencyBonus: getProficiencyBonus(level),
      classFeatures: [],
      subclassFeatures: [],
      gaps: [],
    },
    items,
    choices,
    sourceTaskIds: [],
  };
}

/** 取该角色最早一条不低于当前等级的任务作为并入目标（open/in_progress/review）。 */
export function findPendingGrowthTask(tasks: GrowthTask[], minTargetLevel = 0): GrowthTask | null {
  return tasks
    .filter((task) => task.status === 'open' || task.status === 'in_progress' || task.status === 'review')
    .filter((task) => task.targetLevel >= minTargetLevel)
    .slice()
    .sort((a, b) => a.targetLevel - b.targetLevel || a.createdAt - b.createdAt)[0] ?? null;
}
