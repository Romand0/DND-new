import type { AbilityKey, FeatureRole } from '@/types/character';

export type GrowthGapField =
  | 'class'
  | 'class-table'
  | 'class-feature'
  | 'subclass'
  | 'subclass-feature'
  | 'spell-slots'
  | 'hit-die';

export interface GrowthDataGap {
  level: number;
  field: GrowthGapField;
  message: string;
}

export interface GrowthFeatureOption {
  name: string;
  nameEn?: string;
  description: string;
  level?: number;
  role?: FeatureRole;
  system?: string;
  systemKind?: 'container' | 'member';
}

export interface GrowthFeatureRef {
  name: string;
  nameEn?: string;
  description: string;
  level: number;
  source: 'class' | 'subclass';
  category: '职业特性';
  role?: FeatureRole;
  system?: string;
  systemKind?: 'container' | 'member';
  options?: GrowthFeatureOption[];
  /** 体系容器本等级需要新选的成员数量（缺省按旧逻辑 1） */
  selectCount?: number;
}

export interface GrowthSubclassChoice {
  required: boolean;
  candidates: Array<{ id: string; name: string }>;
}

export interface GrowthAbilityScoreImprovement {
  points: number;
  modes: Array<'+2' | '+1/+1'>;
}

export interface GrowthHpGain {
  /** 生命骰面数（如 8 表示 d8）；旧任务快照可能缺失，回退到 milestone.hitDie */
  hitDie?: number;
  conMod: number;
  /** 展示用公式，如 "d8 + 2" / "d8 - 1" / "d8" */
  formula: string;
  /** 旧版固定值（历史任务快照兼容，新任务不再写入，仅作无掷骰时的落卡兜底） */
  fixed?: number;
}

export interface GrowthMilestone {
  level: number;
  proficiencyBonus: number;
  classFeatures: GrowthFeatureRef[];
  subclassFeatures: GrowthFeatureRef[];
  subclassChoice?: GrowthSubclassChoice;
  abilityScoreImprovement?: GrowthAbilityScoreImprovement;
  spellSlots?: Record<number, number>;
  cantripsKnown?: number;
  spellsKnown?: number;
  hitDie?: number;
  hpGain?: GrowthHpGain;
  gaps: GrowthDataGap[];
}

export interface GrowthPath {
  characterId: string;
  classKey: string;
  subclassKey?: string;
  effectiveLevel: number;
  pathVersion: string;
  milestones: GrowthMilestone[];
}

// ============================================================
// 任务层：持久化实体、子项、玩家选择与规划草稿
// ============================================================

export type GrowthTaskStatus =
  | 'open'
  | 'in_progress'
  | 'review'
  | 'done'
  | 'rejected'
  | 'cancelled';

export type GrowthTaskTriggerSource = 'auto' | 'manual' | 'import' | 'correction';

export type GrowthTaskItemKind =
  | 'subclass'
  | 'asi'
  | 'feature'
  | 'feature-choice'
  | 'spell-cantrip'
  | 'spell-known'
  | 'hp'
  | 'proficiency'
  | 'manual';

export type GrowthTaskItemSource =
  | 'class-table'
  | 'class-trait'
  | 'subclass-trait'
  | 'spell'
  | 'manual';

export interface GrowthTaskOption {
  id: string;
  label: string;
  description?: string;
  level?: number;
  role?: FeatureRole;
  system?: string;
  source?: string;
}

export interface GrowthTaskItem {
  id: string;
  kind: GrowthTaskItemKind;
  label: string;
  required: boolean;
  source: GrowthTaskItemSource;
  options?: GrowthTaskOption[];
  selectCount?: number;
  gap?: string;
  /** 体系选择校正项：所属体系与容器名（落卡时按此收敛成员） */
  system?: string;
  containerName?: string;
}

export interface GrowthTaskChoices {
  subclass?: string;
  /** 属性值提升的增量分配（如 { strength: 2 } / { strength: 1, dexterity: 1 }） */
  abilityScores?: Partial<Record<AbilityKey, number>>;
  /** 特性多选：itemId → 选中的候选 id 列表 */
  featureChoices?: Record<string, string[]>;
  cantrips?: string[];
  spells?: string[];
  /** 升级生命值掷骰：生命骰掷出的原始点数（1..生命骰面数），落卡时叠加体质调整值 */
  hpRoll?: number;
  /** 数据缺失时 DM/玩家的手工补充文本：itemId → 文本 */
  manual?: Record<string, string>;
  notes?: string;
}

export interface GrowthTask {
  id: string;
  campaignId: string;
  characterId: string;
  /** 服务端列表联查的展示名（本地草稿为空） */
  characterName?: string;
  assignedUserId?: string | null;
  sceneId?: string | null;
  fromLevel: number;
  targetLevel: number;
  status: GrowthTaskStatus;
  triggerSource: GrowthTaskTriggerSource;
  pathVersion: string;
  pathSnapshot: GrowthMilestone;
  items: GrowthTaskItem[];
  choices: GrowthTaskChoices;
  baseUpdatedAt: number;
  submittedAt?: number | null;
  reviewerId?: string | null;
  reviewedAt?: number | null;
  reviewNote?: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface GrowthTaskDraft {
  fromLevel: number;
  targetLevel: number;
  pathVersion: string;
  pathSnapshot: GrowthMilestone;
  items: GrowthTaskItem[];
  triggerSource: GrowthTaskTriggerSource;
}

export interface GrowthTaskExisting {
  targetLevel: number;
  pathVersion: string;
  status: GrowthTaskStatus;
}

export interface GrowthTaskValidationResult {
  ok: boolean;
  errors: string[];
  missing: string[];
}
