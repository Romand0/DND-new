// 当前帷幕：DM 维护的「现在」——场景游标。
// 只存 sceneId（或自由推进标签），标题/地点/场次/轨道由场景派生；时间统一读写 gameTimeStore + calendarStore。
import type { StoryNow } from '@/types/story';
import { getCampaignId, scopedKey } from '@/data/campaignScope';
import { queueSingletonPut, pullArtifactsOnce } from '@/data/artifactSync';

const storageKey = () => scopedKey('dnd-story-now');

type Listener = () => void;
let listeners: Listener[] = [];

function notify(): void {
  listeners.forEach(l => l());
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

/**
 * 归一化并迁移旧数据：旧版 StoryNow 冗余存储了 track/label/arcId/location/sessionNo。
 * 迁移策略——有 sceneId 时这些字段全部丢弃（改由场景派生）；无 sceneId 时把旧 label 收为自由推进标签。
 */
function normalize(raw: any): StoryNow {
  const sceneId = str(raw?.sceneId);
  const freeLabel = sceneId ? '' : (str(raw?.freeLabel) || str(raw?.label));
  return {
    id: 'singleton',
    campaignId: getCampaignId(),
    ...(sceneId ? { sceneId } : {}),
    ...(freeLabel ? { freeLabel } : {}),
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

function load(): StoryNow {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return normalize({});
    return normalize(JSON.parse(raw));
  } catch {
    return normalize({});
  }
}

function save(now: StoryNow): void {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(now));
    queueSingletonPut('story-now', now);
    notify();
  } catch (e) {
    console.error('当前帷幕保存失败:', e);
  }
}

const storyNowStore = {
  get(): StoryNow {
    void pullArtifactsOnce<any>('story-now', data => {
      const raw = Array.isArray(data) ? data[0] : data;
      if (!raw || typeof raw !== 'object') return;
      const remote = normalize(raw);
      const local = load();
      if (remote.updatedAt < local.updatedAt) return;
      try {
        localStorage.setItem(storageKey(), JSON.stringify(remote));
      } catch { /* 存储满时忽略 */ }
      notify();
    });
    return load();
  },

  update(patch: Partial<StoryNow>): StoryNow {
    const next = normalize({ ...load(), ...patch, updatedAt: Date.now() });
    save(next);
    return next;
  },

  subscribe(listener: Listener): () => void {
    listeners.push(listener);
    return () => {
      listeners = listeners.filter(l => l !== listener);
    };
  },
};

export default storyNowStore;
