// 休整期运行态（团组单例）：按角色休整入口邀请、角色隔离态与计划、活动投送记录。
// 本地优先 + 云端制品 downtime-state；首次加载可从旧场景 downtimeInfo 迁移（旧全局入口开关展开为隔离角色的邀请）。
import type {
  CharacterDowntimeState,
  DowntimeDispatchRecord,
  DowntimeInvitation,
  DowntimeRuntimeState,
  StoryArc,
} from '@/types/story';
import { getCampaignId, scopedKey } from '@/data/campaignScope';
import { queueSingletonPut, pullArtifactsOnce } from '@/data/artifactSync';
import storyStore from '@/data/storyStore';
import storyNowStore from '@/data/storyNowStore';
import downtimeActivityStore from '@/data/downtimeActivityStore';

const storageKey = () => scopedKey('dnd-downtime-state');
const MIGRATED_KEY = () => scopedKey('dnd-downtime-migrated');
type Listener = () => void;

let listeners: Listener[] = [];
let cache: DowntimeRuntimeState | null = null;
let migratedChecked = false;

function notify(): void {
  listeners.forEach(l => l());
}

function emptyState(): DowntimeRuntimeState {
  return {
    id: 'singleton',
    campaignId: getCampaignId(),
    invitations: {},
    isolations: {},
    dispatches: {},
    updatedAt: 0,
  };
}

function normalizeIsolation(characterId: string, raw: any): CharacterDowntimeState | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    characterId,
    isolated: Boolean(raw.isolated),
    timerDays: Math.max(0, Math.round(Number(raw.timerDays) || 0)),
    entries: Array.isArray(raw.entries) ? raw.entries : [],
    ...(raw.plan && typeof raw.plan === 'object' ? { plan: raw.plan } : {}),
    ...(Array.isArray(raw.planHistory) ? { planHistory: raw.planHistory } : {}),
  };
}

function normalize(raw: any): DowntimeRuntimeState {
  const isolations: Record<string, CharacterDowntimeState> = {};
  if (raw?.isolations && typeof raw.isolations === 'object') {
    for (const [cid, st] of Object.entries(raw.isolations)) {
      const norm = normalizeIsolation(cid, st);
      if (norm) isolations[cid] = norm;
    }
  }
  const dispatches: Record<string, DowntimeDispatchRecord> = {};
  if (raw?.dispatches && typeof raw.dispatches === 'object') {
    for (const [aid, rec] of Object.entries<any>(raw.dispatches)) {
      const ids = Array.isArray(rec?.messageIds)
        ? rec.messageIds.filter((v: unknown): v is string => typeof v === 'string')
        : [];
      if (aid && ids.length > 0) {
        dispatches[aid] = {
          messageIds: ids,
          dispatchedAt: typeof rec?.dispatchedAt === 'number' ? rec.dispatchedAt : 0,
        };
      }
    }
  }
  const invitations: Record<string, DowntimeInvitation> = {};
  if (raw?.invitations && typeof raw.invitations === 'object') {
    for (const [cid, inv] of Object.entries<any>(raw.invitations)) {
      if (cid && inv && typeof inv === 'object') {
        invitations[cid] = {
          characterId: cid,
          dispatchedAt: typeof inv?.dispatchedAt === 'number' && Number.isFinite(inv.dispatchedAt) ? inv.dispatchedAt : 0,
        };
      }
    }
  } else if (raw?.portalOpen === true) {
    // 旧全局入口开关迁移：为每个隔离角色展开一条邀请
    for (const cid of Object.keys(raw?.isolations ?? {})) {
      invitations[cid] = { characterId: cid, dispatchedAt: 0 };
    }
  }
  const state = emptyState();
  return {
    ...state,
    invitations,
    isolations,
    dispatches,
    updatedAt: typeof raw?.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

function load(): DowntimeRuntimeState {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return (cache = emptyState());
    return (cache = normalize(JSON.parse(raw)));
  } catch {
    return (cache = emptyState());
  }
}

function save(state: DowntimeRuntimeState): void {
  cache = state;
  try {
    localStorage.setItem(storageKey(), JSON.stringify(state));
    queueSingletonPut('downtime-state', state);
    notify();
  } catch (e) {
    console.error('休整运行态保存失败:', e);
  }
}

/** 旧数据迁移：首次加载把旧休整场景的 activities → 活动库、portalOpen/days/isolations/dispatches → 运行态 */
function ensureMigrated(): void {
  if (migratedChecked) return;
  migratedChecked = true;
  try {
    if (localStorage.getItem(MIGRATED_KEY())) return;
    const current = load();
    const hasRuntime = current.updatedAt > 0 || Object.keys(current.isolations).length > 0;
    if (!hasRuntime) {
      const arcs: StoryArc[] = storyStore.getAll();
      const now = storyNowStore.get();
      const allDowntime: { scene: any }[] = [];
      for (const arc of arcs) {
        for (const ch of arc.chapters ?? []) {
          for (const s of ch.scenes ?? []) {
            if (s.sceneType === 'downtime' && s.downtimeInfo) allDowntime.push({ scene: s });
          }
        }
      }
      const picked = allDowntime.find(e => e.scene.id === now.sceneId) ?? allDowntime[0];
      if (picked) {
        const dt = picked.scene.downtimeInfo ?? {};
        const legacyActivities = Array.isArray(dt.activities) ? dt.activities : [];
        downtimeActivityStore.importLegacy(legacyActivities);
        const dispatches: Record<string, DowntimeDispatchRecord> = {};
        for (const act of legacyActivities) {
          if (act?.id && Array.isArray(act.taskMessageIds) && act.taskMessageIds.length > 0) {
            dispatches[act.id] = { messageIds: [...act.taskMessageIds], dispatchedAt: picked.scene.updatedAt ?? Date.now() };
          }
        }
        const next = normalize({
          portalOpen: dt.portalOpen === true,
          days: dt.days ?? 0,
          isolations: dt.isolations ?? {},
          dispatches,
          updatedAt: picked.scene.updatedAt ?? Date.now(),
        });
        save(next);
      } else if (current.updatedAt === 0) {
        // 无旧数据也落一次运行态，避免后续把迁移误判为首次写入
        save({ ...current, updatedAt: Date.now() });
      }
    }
    localStorage.setItem(MIGRATED_KEY(), String(Date.now()));
  } catch {
    // 迁移失败不阻塞：用户可继续在新面板重建
  }
}

function pullRuntime(): void {
  void pullArtifactsOnce<any>('downtime-state', data => {
    const raw = Array.isArray(data) ? data[0] : data;
    if (!raw || typeof raw !== 'object') return;
    const remote = normalize(raw);
    if (remote.updatedAt < load().updatedAt) return;
    cache = remote;
    try {
      localStorage.setItem(storageKey(), JSON.stringify(remote));
    } catch { /* 存储满时忽略 */ }
    notify();
  });
}

const downtimeRuntimeStore = {
  get(): DowntimeRuntimeState {
    ensureMigrated();
    pullRuntime();
    return load();
  },

  update(patch: Partial<Omit<DowntimeRuntimeState, 'id'>>): DowntimeRuntimeState {
    const base = load();
    const next = normalize({ ...base, ...patch, updatedAt: Date.now() });
    save(next);
    return next;
  },

  setInvitation(characterId: string, invitation: DowntimeInvitation | null): DowntimeRuntimeState {
    const invitations = { ...load().invitations };
    if (invitation) invitations[characterId] = invitation;
    else delete invitations[characterId];
    return this.update({ invitations });
  },

  setIsolation(characterId: string, state: CharacterDowntimeState | null): DowntimeRuntimeState {
    return this.patchIsolations({ [characterId]: state ?? undefined });
  },

  patchIsolations(patch: Record<string, CharacterDowntimeState | undefined>): DowntimeRuntimeState {
    const iso = { ...load().isolations };
    for (const [cid, state] of Object.entries(patch)) {
      if (state) iso[cid] = state;
      else delete iso[cid];
    }
    return this.update({ isolations: iso });
  },

  setDispatch(activityId: string, record: DowntimeDispatchRecord): DowntimeRuntimeState {
    const dispatches = { ...load().dispatches, [activityId]: record };
    return this.update({ dispatches });
  },

  clearDispatch(activityId: string): DowntimeRuntimeState {
    const dispatches = { ...load().dispatches };
    delete dispatches[activityId];
    return this.update({ dispatches });
  },

  subscribe(listener: Listener): () => void {
    listeners.push(listener);
    return () => { listeners = listeners.filter(l => l !== listener); };
  },
};

export default downtimeRuntimeStore;
