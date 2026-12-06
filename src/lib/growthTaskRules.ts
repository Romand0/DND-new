import type { AbilityKey, Character } from '@/types/character';
import type {
  GrowthMilestone,
  GrowthTask,
  GrowthTaskChoices,
  GrowthTaskDraft,
  GrowthTaskExisting,
  GrowthTaskItem,
  GrowthTaskValidationResult,
} from '@/types/growthTask';
import type { GrowthPath } from '@/types/growthTask';

const ABILITY_LABELS: Record<AbilityKey, string> = {
  strength: '力量',
  dexterity: '敏捷',
  constitution: '体质',
  intelligence: '智力',
  wisdom: '感知',
  charisma: '魅力',
};

const ACTIVE_STATUSES = new Set(['open', 'in_progress', 'review']);

function optionList(feature: GrowthMilestone['classFeatures'][number]): GrowthTaskItem['options'] {
  return feature.options?.map((option) => ({
    id: option.name,
    label: option.name,
    description: option.description,
  }));
}

/** 把一个等级的成长里程碑展开为玩家可见、可填写的子项清单。 */
export function buildGrowthTaskItems(milestone: GrowthMilestone): GrowthTaskItem[] {
  const items: GrowthTaskItem[] = [];

  if (milestone.subclassChoice) {
    const candidates = milestone.subclassChoice.candidates;
    items.push({
      id: 'subclass',
      kind: 'subclass',
      label: '选择子职业',
      required: milestone.subclassChoice.required,
      source: 'class-table',
      options: candidates.map((candidate) => ({ id: candidate.id, label: candidate.name })),
      selectCount: 1,
      gap: candidates.length === 0 ? '职业选项库缺少子职业候选，需 DM 手工补充' : undefined,
    });
  }

  if (milestone.abilityScoreImprovement) {
    items.push({
      id: 'asi',
      kind: 'asi',
      label: `属性值提升（${milestone.abilityScoreImprovement.modes.join(' 或 ')}）`,
      required: true,
      source: 'class-table',
      options: milestone.abilityScoreImprovement.modes.map((mode) => ({ id: mode, label: mode })),
    });
  }

  milestone.classFeatures.forEach((feature, index) => {
    const options = optionList(feature);
    const selectCount = options && options.length > 0 ? feature.selectCount ?? 1 : undefined;
    items.push({
      id: `class-feature-${index}`,
      kind: options && options.length > 0 ? 'feature-choice' : 'feature',
      label: `获得职业特性：${feature.name}`,
      required: Boolean(selectCount && feature.systemKind === 'container'),
      source: 'class-trait',
      options,
      selectCount,
    });
  });

  milestone.subclassFeatures.forEach((feature, index) => {
    const options = optionList(feature);
    const selectCount = options && options.length > 0 ? feature.selectCount ?? 1 : undefined;
    items.push({
      id: `subclass-feature-${index}`,
      kind: options && options.length > 0 ? 'feature-choice' : 'feature',
      label: `获得子职业特性：${feature.name}`,
      required: Boolean(selectCount && feature.systemKind === 'container'),
      source: 'subclass-trait',
      options,
      selectCount,
    });
  });

  if (milestone.cantripsKnown != null && milestone.cantripsKnown > 0) {
    items.push({
      id: 'spell-cantrip',
      kind: 'spell-cantrip',
      label: `选择戏法（本等级已知 ${milestone.cantripsKnown}）`,
      required: false,
      source: 'spell',
      selectCount: milestone.cantripsKnown,
      gap: '戏法候选需从法术库补充',
    });
  }

  if (milestone.spellsKnown != null && milestone.spellsKnown > 0) {
    items.push({
      id: 'spell-known',
      kind: 'spell-known',
      label: `选择法术（本等级已知 ${milestone.spellsKnown}）`,
      required: false,
      source: 'spell',
      selectCount: milestone.spellsKnown,
      gap: '法术候选需从法术库补充',
    });
  }

  if (milestone.hpGain) {
    items.push({
      id: 'hp',
      kind: 'hp',
      label: `生命值上限提升（掷 ${milestone.hpGain.formula}）`,
      required: true,
      source: 'class-table',
    });
  }

  items.push({
    id: 'proficiency',
    kind: 'proficiency',
    label: `熟练加值 +${milestone.proficiencyBonus}`,
    required: false,
    source: 'class-table',
  });

  return items;
}

/**
 * 规划从 fromLevel 到 toLevel 之间缺失的成长任务。
 * 同目标等级 + 同路径版本已存在任何状态的任务时都跳过：
 * - 未完成：复用既有任务（store 层刷新快照）
 * - done / cancelled / rejected：保留历史，不自动重生
 * 路径版本变化会生成新任务，旧任务保留。
 */
export function planGrowthTasks(input: {
  path: GrowthPath;
  fromLevel: number;
  toLevel: number;
  existing: GrowthTaskExisting[];
  triggerSource?: GrowthTaskDraft['triggerSource'];
}): GrowthTaskDraft[] {
  const { path, fromLevel, toLevel, existing } = input;
  if (!Number.isFinite(fromLevel) || !Number.isFinite(toLevel) || toLevel <= fromLevel) return [];
  const existingKeys = new Set(existing.map((task) => `${task.targetLevel}:${task.pathVersion}`));
  const drafts: GrowthTaskDraft[] = [];
  for (let level = Math.max(1, fromLevel + 1); level <= toLevel; level++) {
    if (existingKeys.has(`${level}:${path.pathVersion}`)) continue;
    const milestone = path.milestones.find((entry) => entry.level === level);
    if (!milestone) continue;
    drafts.push({
      fromLevel,
      targetLevel: level,
      pathVersion: path.pathVersion,
      pathSnapshot: milestone,
      items: buildGrowthTaskItems(milestone),
      triggerSource: input.triggerSource ?? 'auto',
    });
  }
  return drafts;
}

/** 判断任务是否处于可编辑状态。 */
export function isGrowthTaskEditable(status: GrowthTask['status']): boolean {
  return status === 'open' || status === 'in_progress' || status === 'rejected';
}

export function isGrowthTaskActive(status: GrowthTask['status']): boolean {
  return ACTIVE_STATUSES.has(status);
}

function selectedOptions(choices: GrowthTaskChoices, itemId: string): string[] {
  const value = choices.featureChoices?.[itemId];
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

/**
 * 服务端与本地共用口径的选择校验。
 * 只拦截必填缺失、非法候选与属性分配越界；数据缺失（无候选项）不阻断。
 */
export function validateGrowthTaskChoices(
  character: Character,
  task: GrowthTask,
  choices: GrowthTaskChoices,
): GrowthTaskValidationResult {
  const errors: string[] = [];
  const missing: string[] = [];
  const milestone = task.pathSnapshot;

  for (const item of task.items) {
    if (item.kind === 'subclass') {
      const value = choices.subclass?.trim();
      if (!value) {
        if (item.required) missing.push(item.label);
        continue;
      }
      if (item.options && item.options.length > 0 && !item.options.some((option) => option.id === value)) {
        errors.push(`子职业「${value}」不在候选列表中`);
      }
      continue;
    }

    if (item.kind === 'asi') {
      const allocation = choices.abilityScores ?? {};
      const entries = Object.entries(allocation).filter(([, value]) => typeof value === 'number' && value !== 0) as Array<[AbilityKey, number]>;
      if (entries.length === 0) {
        if (item.required) missing.push(item.label);
        continue;
      }
      const points = milestone.abilityScoreImprovement?.points ?? 2;
      let total = 0;
      for (const [ability, value] of entries) {
        if (!Number.isInteger(value) || value < 0) {
          errors.push(`${ABILITY_LABELS[ability] ?? ability} 的属性提升必须是非负整数`);
          continue;
        }
        total += value;
        const next = (character.abilities[ability]?.score ?? 0) + value;
        if (next > 20) errors.push(`${ABILITY_LABELS[ability] ?? ability} 提升后不能超过 20（${character.abilities[ability]?.score ?? 0} → ${next}）`);
      }
      if (total !== points) errors.push(`属性值提升总和必须为 ${points} 点（当前 ${total} 点）`);
      continue;
    }

    if (item.kind === 'feature-choice') {
      const picked = selectedOptions(choices, item.id);
      const requiredCount = item.selectCount ?? 1;
      if (picked.length > requiredCount) {
        errors.push(`「${item.label}」最多选择 ${requiredCount} 项（当前 ${picked.length} 项）`);
        continue;
      }
      if (picked.length < requiredCount) {
        if (item.required) missing.push(item.label);
        continue;
      }
      if (item.options && item.options.length > 0 && picked.some((value) => !item.options!.some((option) => option.id === value))) {
        errors.push(`「${item.label}」包含非法候选`);
      }
    }

    if (item.kind === 'hp') {
      const die = Number(milestone.hitDie) || Number(milestone.hpGain?.hitDie) || 0;
      const roll = choices.hpRoll;
      if (roll == null) {
        if (item.required) missing.push(item.label);
        continue;
      }
      if (!Number.isInteger(roll) || roll < 1 || (die > 0 && roll > die)) {
        errors.push(`${item.label}：生命骰掷骰结果需为 1-${die || '?'} 的整数`);
      }
    }
  }

  if (choices.cantrips && milestone.cantripsKnown != null && choices.cantrips.length > milestone.cantripsKnown) {
    errors.push(`戏法最多选择 ${milestone.cantripsKnown} 个`);
  }
  if (choices.spells && milestone.spellsKnown != null && choices.spells.length > milestone.spellsKnown) {
    errors.push(`法术最多选择 ${milestone.spellsKnown} 个`);
  }

  return { ok: errors.length === 0 && missing.length === 0, errors, missing };
}

/** 空选择对象（新任务默认值）。 */
export function emptyGrowthTaskChoices(): GrowthTaskChoices {
  return {};
}
