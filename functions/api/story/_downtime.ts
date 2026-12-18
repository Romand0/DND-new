// 休整运行态统一读写助手（downtime-state 单例）。
// 纠偏版：活动库（downtime-activity 制品）已废弃——活动由玩家自行声明，此处不再读取。
// 兼容旧数据：读不到运行态行时回落旧休整场景 downtimeInfo（前端迁移前的兜底）。
import { normalizeDowntimeInfo } from './_shared';

export const DOWNTIME_STATE_KIND = 'downtime-state';
export const DOWNTIME_STATE_ID = 'singleton';

const STORY_KIND = 'story';
const STORY_NOW_KIND = 'story-now';

export interface DowntimeSnapshot {
  /** 按角色入口邀请（characterId → 邀请）；旧全局 portalOpen 迁移为隔离角色的邀请 */
  invitations: Record<string, { characterId: string; dispatchedAt: number }>;
  isolations: Record<string, any>;
  dispatches: Record<string, { messageIds: string[]; dispatchedAt: number }>;
  updatedAt: number;
  /** 是否来自旧场景兜底（写入后即迁移为运行态行） */
  legacy: boolean;
}

function normalizeInvitations(raw: any, isolations: Record<string, any>): Record<string, { characterId: string; dispatchedAt: number }> {
  const out: Record<string, { characterId: string; dispatchedAt: number }> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [cid, inv] of Object.entries<any>(raw)) {
      if (cid && inv && typeof inv === 'object') {
        out[cid] = {
          characterId: cid,
          dispatchedAt: typeof inv?.dispatchedAt === 'number' && Number.isFinite(inv.dispatchedAt) ? inv.dispatchedAt : 0,
        };
      }
    }
    return out;
  }
  // 旧数据形态（portalOpen 全局开关）：为每个隔离角色展开一条邀请
  if (raw === true) {
    for (const cid of Object.keys(isolations)) out[cid] = { characterId: cid, dispatchedAt: 0 };
  }
  return out;
}

function normalizeDispatches(raw: any): Record<string, { messageIds: string[]; dispatchedAt: number }> {
  const out: Record<string, { messageIds: string[]; dispatchedAt: number }> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [activityId, rec] of Object.entries<any>(raw)) {
    const ids = Array.isArray(rec?.messageIds)
      ? rec.messageIds.filter((v: unknown): v is string => typeof v === 'string')
      : [];
    if (!activityId || ids.length === 0) continue;
    out[activityId] = {
      messageIds: ids,
      dispatchedAt: typeof rec?.dispatchedAt === 'number' && Number.isFinite(rec.dispatchedAt) ? rec.dispatchedAt : 0,
    };
  }
  return out;
}

async function readLegacyDowntime(env: any, campaignId: string): Promise<{ downtime: any; sceneId: string }> {
  const nowRow = await env.DB
    .prepare('SELECT data FROM campaign_artifacts WHERE campaign_id = ? AND kind = ? AND id = ?')
    .bind(campaignId, STORY_NOW_KIND, 'singleton')
    .first<{ data: string }>();
  let sceneId = '';
  if (nowRow?.data) {
    try {
      const parsed = JSON.parse(nowRow.data);
      if (typeof parsed?.sceneId === 'string') sceneId = parsed.sceneId;
    } catch { /* 坏数据按无游标处理 */ }
  }
  if (!sceneId) return { downtime: null, sceneId: '' };

  const arcsResult = await env.DB
    .prepare('SELECT data FROM campaign_artifacts WHERE campaign_id = ? AND kind = ?')
    .bind(campaignId, STORY_KIND)
    .all();
  for (const row of arcsResult.results || []) {
    try {
      const arc = JSON.parse((row as any).data);
      for (const ch of arc?.chapters ?? []) {
        const scene = (ch.scenes ?? []).find((s: any) => s?.id === sceneId);
        if (!scene) continue;
        if (scene.sceneType !== 'downtime') return { downtime: null, sceneId };
        return { downtime: normalizeDowntimeInfo(scene.downtimeInfo) ?? {}, sceneId };
      }
    } catch { continue; }
  }
  return { downtime: null, sceneId };
}

/** 读取当前休整运行态快照（运行态行优先，缺失时回落旧休整场景） */
export async function loadDowntimeSnapshot(env: any, campaignId: string): Promise<DowntimeSnapshot> {
  const stateRow = await env.DB
    .prepare('SELECT data FROM campaign_artifacts WHERE campaign_id = ? AND kind = ? AND id = ?')
    .bind(campaignId, DOWNTIME_STATE_KIND, DOWNTIME_STATE_ID)
    .first<{ data: string }>();

  if (stateRow?.data) {
    let raw: any = {};
    try { raw = JSON.parse(stateRow.data) ?? {}; } catch { raw = {}; }
    const info = normalizeDowntimeInfo({
      days: raw?.days,
      isolations: raw?.isolations,
    }) ?? {};
    const isolations = info.isolations ?? {};
    return {
      invitations: normalizeInvitations(raw?.invitations ?? raw?.portalOpen, isolations),
      isolations,
      dispatches: normalizeDispatches(raw?.dispatches),
      updatedAt: typeof raw?.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
      legacy: false,
    };
  }

  const { downtime } = await readLegacyDowntime(env, campaignId);
  if (!downtime) {
    return { invitations: {}, isolations: {}, dispatches: {}, updatedAt: 0, legacy: true };
  }
  const normalized = normalizeDowntimeInfo(downtime) ?? {};
  const dispatches: Record<string, { messageIds: string[]; dispatchedAt: number }> = {};
  for (const act of normalized.activities ?? []) {
    if (act?.id && Array.isArray(act.taskMessageIds) && act.taskMessageIds.length > 0) {
      dispatches[act.id] = { messageIds: [...act.taskMessageIds], dispatchedAt: 0 };
    }
  }
  const isolations = normalized.isolations ?? {};
  return {
    invitations: normalizeInvitations(normalized.portalOpen, isolations),
    isolations,
    dispatches,
    updatedAt: 0,
    legacy: true,
  };
}

/** 写回休整运行态（singleton 制品行，仅 DM 调用方或端点内部服务端写入） */
export async function writeDowntimeState(
  env: any,
  campaignId: string,
  userId: string,
  snapshot: Pick<DowntimeSnapshot, 'invitations' | 'isolations' | 'dispatches'>,
): Promise<any> {
  const ts = Date.now();
  const payload = {
    id: DOWNTIME_STATE_ID,
    campaignId,
    invitations: snapshot.invitations ?? {},
    isolations: snapshot.isolations ?? {},
    dispatches: snapshot.dispatches ?? {},
    updatedAt: ts,
  };
  await env.DB
    .prepare(
      `INSERT INTO campaign_artifacts (id, campaign_id, kind, user_id, data, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (campaign_id, kind, id) DO UPDATE SET data = excluded.data, user_id = excluded.user_id, updated_at = excluded.updated_at`
    )
    .bind(DOWNTIME_STATE_ID, campaignId, DOWNTIME_STATE_KIND, userId, JSON.stringify(payload), ts)
    .run();
  return payload;
}

/**
 * 撤回角色的进行中计划（plan → planHistory，status='revoked'，进度保留在归档里）。
 * 隔离/计时/条目保留（休整期未结束），玩家可立即声明新活动。
 * 供 plan-decision（玩家「换个活动」）与 downtime-revoke 端点共用。
 */
export async function revokeIsolationPlan(
  env: any,
  campaignId: string,
  characterId: string,
  userId: string,
): Promise<{ ok: boolean; plan?: any }> {
  const snapshot = await loadDowntimeSnapshot(env, campaignId);
  const isolation = snapshot.isolations?.[characterId];
  if (!isolation?.plan) return { ok: false };
  const plan = { ...isolation.plan, status: 'revoked' };
  const nextState = {
    ...isolation,
    plan: undefined,
    planHistory: [...(isolation.planHistory ?? []), plan],
  };
  await writeDowntimeState(env, campaignId, userId, {
    invitations: snapshot.invitations,
    isolations: { ...snapshot.isolations, [characterId]: nextState },
    dispatches: snapshot.dispatches,
  });
  return { ok: true, plan };
}
