import {
  type AuthIdentity,
  type CampaignContext,
  type Env,
} from '../../_utils';
import {
  expandDmRecipients,
  pushNotificationsQuietly,
  type NotificationEventType,
} from '../notifications/_writer';

export const WORKSHOP_KINDS = ['equipment', 'spell', 'ability'] as const;
export type WorkshopKind = (typeof WORKSHOP_KINDS)[number];

export const WORKSHOP_STATUSES = ['draft', 'pending', 'published', 'rejected', 'withdrawn'] as const;
export type WorkshopStatus = (typeof WORKSHOP_STATUSES)[number];

export interface WorkshopSubmission {
  id: string;
  campaignId: string;
  kind: WorkshopKind;
  targetId: string;
  seedId?: string | null;
  status: WorkshopStatus;
  title: string;
  payload: unknown;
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

export function isWorkshopKind(value: unknown): value is WorkshopKind {
  return typeof value === 'string' && (WORKSHOP_KINDS as readonly string[]).includes(value);
}

export function isWorkshopStatus(value: unknown): value is WorkshopStatus {
  return typeof value === 'string' && (WORKSHOP_STATUSES as readonly string[]).includes(value);
}

export function isCampaignDM(ctx: CampaignContext, auth: AuthIdentity): boolean {
  return auth.isAdmin || ctx.role === 'dm';
}

export function canEditSubmission(
  submission: WorkshopSubmission,
  auth: AuthIdentity,
  ctx: CampaignContext,
): boolean {
  return submission.authorId === auth.sub || isCampaignDM(ctx, auth);
}

export function mapSubmissionRow(row: any): WorkshopSubmission {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    kind: row.kind,
    targetId: row.target_id,
    seedId: row.seed_id ?? null,
    status: row.status,
    title: row.title,
    payload: safeParse(row.payload, {}),
    flowPayload: row.flow_payload ? safeParse(row.flow_payload, null) : null,
    authorId: row.author_id,
    reviewerId: row.reviewer_id ?? null,
    reviewNote: row.review_note ?? null,
    revisionNo: row.revision_no,
    revisionOf: row.revision_of ?? null,
    submittedAt: row.submitted_at ?? null,
    reviewedAt: row.reviewed_at ?? null,
    publishedAt: row.published_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function safeParse(value: string, fallback: any): any {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export async function loadSubmission(
  env: Env,
  campaignId: string,
  id: string,
): Promise<WorkshopSubmission | null> {
  const row = await env.DB
    .prepare('SELECT * FROM workshop_submissions WHERE id = ? AND campaign_id = ?')
    .bind(id, campaignId)
    .first();
  return row ? mapSubmissionRow(row) : null;
}

export function validatePayload(kind: WorkshopKind, payload: any): string[] {
  const errors: string[] = [];
  if (!payload || typeof payload !== 'object') {
    errors.push('payload 必须是对象');
    return errors;
  }
  if (!payload.name || typeof payload.name !== 'string') {
    errors.push('缺少名称');
  }
  if (kind === 'equipment' && payload.category !== undefined && typeof payload.category !== 'string') {
    errors.push('装备分类必须是字符串');
  }
  if (kind === 'spell') {
    if (payload.level !== undefined && typeof payload.level !== 'number') {
      errors.push('法术环级必须是数字');
    }
    if (payload.school !== undefined && typeof payload.school !== 'string') {
      errors.push('法术学派必须是字符串');
    }
  }
  if (kind === 'ability') {
    if (!payload.feature || typeof payload.feature !== 'object') {
      errors.push('技能模板缺少 feature 字段');
    } else if (!payload.feature.name || typeof payload.feature.name !== 'string') {
      errors.push('技能模板 feature 缺少名称');
    }
  }
  return errors;
}

function workshopMeta(submission: WorkshopSubmission, timestamp: number) {
  return {
    submissionId: submission.id,
    version: submission.revisionNo,
    authorId: submission.authorId,
    publishedAt: timestamp,
  };
}

function resolveTargetId(submission: WorkshopSubmission): string {
  if (submission.seedId) return `ovl-${submission.campaignId}-${submission.seedId}`;
  return submission.targetId || `ws-${submission.id}`;
}

function resolveFlow(submission: WorkshopSubmission): any | null {
  const flow = submission.flowPayload as any;
  if (!flow || typeof flow !== 'object') return null;
  return flow;
}

/**
 * 发布提交：装备/法术/技能模板落原生表，法术复合条目同批写流程与绑定。
 * D1 batch 作为一个事务边界；状态回写也放在同一批，失败时不会出现已发布半成品。
 */
export async function publishSubmission(
  env: Env,
  submission: WorkshopSubmission,
  reviewerId: string | null,
  reviewNote: string | null,
  timestamp: number,
): Promise<WorkshopSubmission> {
  const targetId = resolveTargetId(submission);
  const payload = submission.payload as any;
  const meta = workshopMeta(submission, timestamp);
  const statements: any[] = [];

  if (submission.kind === 'equipment') {
    const data = {
      ...payload,
      id: targetId,
      campaignId: submission.campaignId,
      ...(submission.seedId ? { seedId: submission.seedId } : {}),
      workshop: meta,
      updatedAt: timestamp,
    };
    statements.push(
      env.DB.prepare(
        `INSERT INTO equipments (id, name, category, data, campaign_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, category = excluded.category, data = excluded.data,
           campaign_id = excluded.campaign_id, updated_at = excluded.updated_at`
      ).bind(
        targetId,
        data.name || submission.title,
        data.category || '杂项',
        JSON.stringify(data),
        submission.campaignId,
        timestamp,
        timestamp,
      ),
    );
  } else if (submission.kind === 'spell') {
    const data = {
      ...payload,
      id: targetId,
      campaignId: submission.campaignId,
      ...(submission.seedId ? { seedId: submission.seedId } : {}),
      workshop: meta,
      updatedAt: timestamp,
    };
    statements.push(
      env.DB.prepare(
        `INSERT INTO spells (id, name, level, school, data, campaign_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, level = excluded.level, school = excluded.school,
           data = excluded.data, campaign_id = excluded.campaign_id, updated_at = excluded.updated_at`
      ).bind(
        targetId,
        data.name || submission.title,
        Number(data.level) || 0,
        data.school || '',
        JSON.stringify(data),
        submission.campaignId,
        timestamp,
        timestamp,
      ),
    );

    const flow = resolveFlow(submission);
    if (flow) {
      const flowId = String(flow.id || `wsflow-${submission.id}`);
      const existingFlow = await env.DB
        .prepare('SELECT version, published_at FROM flows WHERE id = ?')
        .bind(flowId)
        .first<{ version: number; published_at: number }>();
      const nextVersion = existingFlow ? Number(existingFlow.version || 0) + 1 : 1;
      const publishedAt = existingFlow?.published_at || timestamp;
      const flowData = {
        ...flow,
        id: flowId,
        campaignId: submission.campaignId,
        publishedVersion: nextVersion,
        publishedAt,
        updatedAt: timestamp,
      };
      statements.push(
        env.DB.prepare(
          `INSERT INTO flows (id, name, category, version, data, published_at, updated_at, created_at, campaign_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name, category = excluded.category, version = excluded.version,
             data = excluded.data, published_at = excluded.published_at,
             updated_at = excluded.updated_at, campaign_id = excluded.campaign_id`
        ).bind(
          flowId,
          flowData.name || submission.title,
          flowData.category || 'custom',
          nextVersion,
          JSON.stringify(flowData),
          publishedAt,
          timestamp,
          timestamp,
          submission.campaignId,
        ),
      );
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO spell_flow_bindings (id, spell_id, flow_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        ).bind(
          `binding-ws-${targetId}-${flowId}`,
          targetId,
          flowId,
          timestamp,
          timestamp,
        ),
      );
    }
  } else {
    const data = {
      ...payload,
      id: targetId,
      campaignId: submission.campaignId,
      feature: payload.feature,
      workshop: meta,
      updatedAt: timestamp,
    };
    statements.push(
      env.DB.prepare(
        `INSERT INTO workshop_abilities (id, campaign_id, name, data, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, data = excluded.data,
           campaign_id = excluded.campaign_id, updated_at = excluded.updated_at`
      ).bind(
        targetId,
        submission.campaignId,
        data.name || submission.title,
        JSON.stringify(data),
        timestamp,
        timestamp,
      ),
    );
  }

  statements.push(
    env.DB.prepare(
      `UPDATE workshop_submissions SET
         status = 'published', target_id = ?, reviewer_id = ?, review_note = COALESCE(?, review_note),
         reviewed_at = ?, published_at = ?, updated_at = ?
       WHERE id = ? AND campaign_id = ? AND status IN ('draft', 'pending')`
    ).bind(
      targetId,
      reviewerId,
      reviewNote,
      timestamp,
      timestamp,
      timestamp,
      submission.id,
      submission.campaignId,
    ),
  );

  await env.DB.batch(statements);

  return {
    ...submission,
    status: 'published',
    targetId,
    reviewerId,
    reviewNote: reviewNote ?? submission.reviewNote ?? null,
    reviewedAt: timestamp,
    publishedAt: timestamp,
    updatedAt: timestamp,
  };
}

// ──────────── 归档 / 恢复 / 引用检查（P5） ────────────

export function workshopItemTable(kind: WorkshopKind): string {
  if (kind === 'ability') return 'workshop_abilities';
  if (kind === 'equipment') return 'equipments';
  return 'spells';
}

export async function loadWorkshopItem(
  env: Env,
  campaignId: string,
  kind: WorkshopKind,
  id: string,
): Promise<{ table: string; data: any } | null> {
  const table = workshopItemTable(kind);
  const row = await env.DB
    .prepare(`SELECT id, data FROM ${table} WHERE id = ? AND campaign_id = ?`)
    .bind(id, campaignId)
    .first<{ id: string; data: string }>();
  if (!row) return null;
  let data: any = {};
  try {
    data = JSON.parse(row.data);
  } catch {
    data = {};
  }
  return { table, data };
}

export async function setWorkshopItemArchived(
  env: Env,
  campaignId: string,
  kind: WorkshopKind,
  id: string,
  archived: boolean,
  actorId: string,
  timestamp: number,
): Promise<{ found: boolean; data?: any }> {
  const found = await loadWorkshopItem(env, campaignId, kind, id);
  if (!found) return { found: false };
  const data = found.data || {};

  if (kind === 'ability') {
    data.archived = archived;
    if (archived) {
      data.archivedAt = timestamp;
      data.archivedBy = actorId;
    } else {
      delete data.archivedAt;
      delete data.archivedBy;
    }
  } else {
    data.workshop = { ...(data.workshop || {}), archived };
    if (archived) {
      data.workshop.archivedAt = timestamp;
      data.workshop.archivedBy = actorId;
    } else {
      delete data.workshop.archivedAt;
      delete data.workshop.archivedBy;
    }
  }
  data.updatedAt = timestamp;

  await env.DB
    .prepare(`UPDATE ${found.table} SET data = ?, updated_at = ? WHERE id = ? AND campaign_id = ?`)
    .bind(JSON.stringify(data), timestamp, id, campaignId)
    .run();
  return { found: true, data };
}

export interface WorkshopReference {
  type: string;
  count: number;
}

/**
 * 永久删除前的引用检查。以字符串包含判定 id/名称，覆盖角色卡、角色日志、
 * 团组剧情/战斗工件与法术流程绑定；宁可误报 409（建议归档），不可误删被引用数据。
 */
export async function findWorkshopItemReferences(
  env: Env,
  campaignId: string,
  kind: WorkshopKind,
  id: string,
  name?: string,
): Promise<WorkshopReference[]> {
  const refs: WorkshopReference[] = [];
  const like = `%${id}%`;

  const chars = await env.DB
    .prepare('SELECT id FROM characters WHERE campaign_id = ? AND data LIKE ? LIMIT 50')
    .bind(campaignId, like)
    .all();
  if ((chars.results?.length || 0) > 0) {
    refs.push({ type: 'character', count: chars.results.length });
  }

  const logs = await env.DB
    .prepare(
      'SELECT id FROM character_logs WHERE campaign_id = ? AND (detail LIKE ? OR title LIKE ?) LIMIT 50',
    )
    .bind(campaignId, like, like)
    .all();
  if ((logs.results?.length || 0) > 0) {
    refs.push({ type: 'character_log', count: logs.results.length });
  }

  const artifacts = await env.DB
    .prepare('SELECT id FROM campaign_artifacts WHERE campaign_id = ? AND data LIKE ? LIMIT 50')
    .bind(campaignId, like)
    .all();
  if ((artifacts.results?.length || 0) > 0) {
    refs.push({ type: 'campaign_artifact', count: artifacts.results.length });
  }

  if (kind === 'spell') {
    const bindings = await env.DB
      .prepare('SELECT id FROM spell_flow_bindings WHERE spell_id = ? LIMIT 50')
      .bind(id)
      .all();
    if ((bindings.results?.length || 0) > 0) {
      refs.push({ type: 'spell_flow_binding', count: bindings.results.length });
    }
  }

  if (kind === 'ability' && name && name.trim() && !refs.some((r) => r.type === 'character')) {
    const byName = `%${name.trim()}%`;
    const abilityChars = await env.DB
      .prepare('SELECT id FROM characters WHERE campaign_id = ? AND data LIKE ? LIMIT 50')
      .bind(campaignId, byName)
      .all();
    if ((abilityChars.results?.length || 0) > 0) {
      refs.push({ type: 'character', count: abilityChars.results.length });
    }
  }

  return refs;
}

/** 覆盖行/墓碑行不允许永久删除，须通过恢复种子处理。 */
export function isSeedDerivedItem(data: any): boolean {
  return !!data && (typeof data.seedId === 'string' || String(data.id || '').startsWith('del-'));
}

// ──────────── 事件流（供 V9-4 通知系统消费） ────────────

export type WorkshopEventType =
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'published'
  | 'archived'
  | 'unarchived'
  | 'deleted';

export interface WorkshopEventInput {
  campaignId: string;
  submissionId?: string | null;
  targetId?: string | null;
  kind?: string | null;
  eventType: WorkshopEventType;
  actorId: string;
  recipientId?: string | null;
  summary?: string | null;
  timestamp: number;
}

export async function recordWorkshopEvent(env: Env, input: WorkshopEventInput): Promise<void> {
  await env.DB
    .prepare(
      `INSERT INTO workshop_events
       (id, campaign_id, submission_id, target_id, kind, event_type, actor_id, recipient_id, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      input.campaignId,
      input.submissionId ?? null,
      input.targetId ?? null,
      input.kind ?? null,
      input.eventType,
      input.actorId,
      input.recipientId ?? null,
      input.summary ?? null,
      input.timestamp,
    )
    .run();

  // 桥接通知中心（V9-4）：工坊事件是唯一事实源，这里同步展开为通知行；
  // 通知为附属写入，失败不影响工坊动作
  const notificationType = WORKSHOP_EVENT_NOTIFICATION[input.eventType];
  if (!notificationType) return;
  const sourceId = input.submissionId || input.targetId || '';
  if (!sourceId) return;
  const recipients = notificationType === 'workshop_proposal'
    ? await expandDmRecipients(env, input.campaignId)
    : input.recipientId ? [input.recipientId] : [];
  if (recipients.length === 0) return;

  const label = input.summary || '工坊条目';
  const summaryMap: Partial<Record<NotificationEventType, string>> = {
    workshop_proposal: `工坊提案待审核：${label}`,
    workshop_reviewed: `${input.eventType === 'approved' ? '工坊提案已通过' : '工坊提案被驳回'}：${label}`,
    workshop_published: `工坊条目已发布：${label}`,
  };

  await pushNotificationsQuietly(env, [{
    campaignId: input.campaignId,
    eventType: notificationType,
    sourceType: 'workshop_events',
    sourceId,
    recipientIds: recipients,
    actorId: input.actorId,
    summary: summaryMap[notificationType] ?? `工坊事件：${label}`,
    link: notificationType === 'workshop_proposal' ? '/workshop' : '/player/workshop',
  }]);
}

const WORKSHOP_EVENT_NOTIFICATION: Partial<Record<WorkshopEventType, NotificationEventType>> = {
  submitted: 'workshop_proposal',
  approved: 'workshop_reviewed',
  rejected: 'workshop_reviewed',
  published: 'workshop_published',
};
