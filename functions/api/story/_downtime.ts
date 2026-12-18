// 休整活动库 / 运行态统一读写助手（downtime-activity 列表 + downtime-state 单例）。
// 兼容旧数据：读不到运行态行时回落旧休整场景 downtimeInfo（前端迁移前的兜底）。
import { normalizeDowntimeActivity, normalizeDowntimeInfo } from './_shared';

export const DOWNTIME_STATE_KIND = 'downtime-state';
export const DOWNTIME_ACTIVITY_KIND = 'downtime-activity';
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
  activities: any[];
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

async function readActivityRows(env: any, campaignId: string): Promise<any[]> {
  const result = await env.DB
    .prepare('SELECT id, data FROM campaign_artifacts WHERE campaign_id = ? AND kind = ?')
    .bind(campaignId, DOWNTIME_ACTIVITY_KIND)
    .all();
  const list: any[] = [];
  for (const row of result.results || []) {
    try {
      const parsed = JSON.parse((row as any).data);
      const normalized = normalizeDowntimeActivity({ ...parsed, id: (row as any).id ?? parsed?.id });
      list.push(normalized);
    } catch { continue; }
  }
  return list;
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
    const activities = await readActivityRows(env, campaignId);
    const isolations = info.isolations ?? {};
    return {
      invitations: normalizeInvitations(raw?.invitations ?? raw?.portalOpen, isolations),
      isolations,
      dispatches: normalizeDispatches(raw?.dispatches),
      updatedAt: typeof raw?.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
      legacy: false,
      activities,
    };
  }

  const { downtime } = await readLegacyDowntime(env, campaignId);
  if (!downtime) {
    return { invitations: {}, isolations: {}, dispatches: {}, updatedAt: 0, legacy: true, activities: [] };
  }
  const normalized = normalizeDowntimeInfo(downtime) ?? {};
  const activities = (normalized.activities ?? []).map((a: any) => normalizeDowntimeActivity(a));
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
    activities,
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

/** 玩家侧活动公开投影（隐藏 rewardNote / taskMessageIds / 承担名单） */
export function projectActivityForPortal(a: any) {
  return {
    id: a.id,
    label: a.label,
    kind: a.kind ?? 'crafting',
    targetText: a.targetText ?? '',
    costDays: a.costDays ?? 0,
    dailyCostGp: a.dailyCostGp ?? 0,
    checkKind: a.checkKind,
    dc: a.dc,
  };
}
