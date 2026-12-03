import type { Feature } from '@/types/character';

export type WorkshopKind = 'equipment' | 'spell' | 'ability';

export type WorkshopStatus = 'draft' | 'pending' | 'published' | 'rejected' | 'withdrawn';

export interface WorkshopMeta {
  submissionId: string;
  version: number;
  authorId: string;
  publishedAt: number;
  archived?: boolean;
  archivedAt?: number;
  archivedBy?: string;
}

export interface WorkshopSubmission {
  id: string;
  campaignId: string;
  kind: WorkshopKind;
  /** 发布目标 id：种子覆盖时由 seedId 派生，自建时为草稿生成 id */
  targetId: string;
  seedId?: string | null;
  status: WorkshopStatus;
  title: string;
  /** 类型对应的完整数据快照：EquipmentItem / Spell / WorkshopAbility */
  payload: unknown;
  /** 法术复合条目的流程快照；其余类型为空 */
  flowPayload?: unknown | null;
  authorId: string;
  reviewerId?: string | null;
  reviewNote?: string | null;
  revisionNo: number;
  revisionOf?: string | null;
  submittedAt?: number | null;
  reviewedAt?: number | null;
  publishedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface WorkshopAbility {
  id: string;
  campaignId: string;
  name: string;
  nameEn?: string;
  /** feat / class-feature / racial-trait / other */
  category: string;
  source: string;
  description: string;
  /** 复用 Feature 的机械字段 */
  feature: Feature;
  tags: string[];
  archived?: boolean;
  workshop?: WorkshopMeta;
  createdAt: number;
  updatedAt: number;
}

export interface WorkshopDraftInput {
  kind: WorkshopKind;
  title?: string;
  payload?: unknown;
  flowPayload?: unknown | null;
  seedId?: string | null;
  targetId?: string;
  revisionOf?: string | null;
}

export interface WorkshopDraftPatch {
  title?: string;
  payload?: unknown;
  flowPayload?: unknown | null;
}

export type WorkshopReviewAction = 'approve' | 'reject';

export interface WorkshopFilters {
  kind?: WorkshopKind;
  status?: WorkshopStatus;
}
