// 当前帷幕：DM 手动维护的「现在」——叙事轨道、节点与地点。
// 时间不在此存储，统一读写 gameTimeStore + calendarStore。
import type { StoryNow, StoryTrack } from '@/types/story';
import { getCampaignId, scopedKey } from '@/data/campaignScope';
import { queueSingletonPut, pullArtifactsOnce } from '@/data/artifactSync';

const storageKey = () => scopedKey('dnd-story-now');
const TRACKS: StoryTrack[] = ['main', 'side', 'personal', 'free'];

type Listener = () => void;
let listeners: Listener[] = [];

function notify(): void {
  listeners.forEach(l => l());
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function normalize(raw: any): StoryNow {
  const location = raw?.location && typeof raw.location === 'object' ? raw.location : {};
  return {
    id: 'singleton',
    campaignId: getCampaignId(),
    track: TRACKS.includes(raw?.track) ? raw.track : 'main',
    label: str(raw?.label),
    ...(str(raw?.arcId) ? { arcId: raw.arcId } : {}),
    ...(str(raw?.sceneId) ? { sceneId: raw.sceneId } : {}),
    location: {
      name: str(location.name),
      ...(str(location.region) ? { region: location.region } : {}),
      ...(str(location.battlegroundId) ? { battlegroundId: location.battlegroundId } : {}),
    },
    ...(typeof raw?.sessionNo === 'number' && Number.isFinite(raw.sessionNo)
      ? { sessionNo: Math.max(0, Math.round(raw.sessionNo)) }
      : {}),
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
