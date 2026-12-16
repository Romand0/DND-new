// 角色级休整隔离态读取助手：从当前「现在」场景的 downtimeInfo.isolations 派生隔离角色集合。
// 供团队休息默认目标排除隔离角色（需求 11.1）；非休整耗时自动采集也经由这里写入剧情弧。
import storyStore from '@/data/storyStore';
import storyNowStore from '@/data/storyNowStore';
import { findArcOfScene, findScene, updateScene } from '@/lib/storyModel';
import { recordTimeEntry } from '@/data/downtimeBudget';
import type { DowntimeTimeSource, StoryArc, StoryScene } from '@/types/story';

function currentScene(arcs: StoryArc[]): { arc: StoryArc; scene: StoryScene } | null {
  const now = storyNowStore.get();
  if (!now.sceneId) return null;
  const arc = findArcOfScene(arcs, now.sceneId);
  if (!arc) return null;
  const scene = findScene(arc, now.sceneId);
  return scene ? { arc, scene } : null;
}

/** 当前休整场景中处于隔离态的角色 id 集合 */
export function getActiveIsolatedCharacterIds(arcsArg?: StoryArc[]): Set<string> {
  const found = currentScene(arcsArg ?? storyStore.getAll());
  const iso = found?.scene.sceneType === 'downtime' ? found.scene.downtimeInfo?.isolations : undefined;
  const ids = new Set<string>();
  if (!iso) return ids;
  for (const [characterId, state] of Object.entries(iso)) {
    if (state?.isolated) ids.add(characterId);
  }
  return ids;
}

/**
 * 给当前休整场景中的隔离角色追加一条非休整耗时（休息/小时级施法自动采集）。
 * 角色未隔离、当前场景非休整、时长无效时不写入；返回是否产生写入。
 * 云端保存异步进行（fire-and-forget），本地缓存同步更新并通知订阅者。
 */
export function recordIsolatedTimeEntry(
  characterId: string,
  source: DowntimeTimeSource,
  minutes: number,
  note?: string,
): boolean {
  const found = currentScene(storyStore.getAll());
  if (!found || found.scene.sceneType !== 'downtime') return false;
  const iso = found.scene.downtimeInfo?.isolations ?? {};
  const state = iso[characterId];
  if (!state?.isolated) return false;
  const next = recordTimeEntry(state, source, minutes, note);
  if (next === state) return false;
  const arc = updateScene(found.arc, found.scene.id, {
    downtimeInfo: { ...found.scene.downtimeInfo, isolations: { ...iso, [characterId]: next } },
  });
  void storyStore.saveArc(arc).catch(() => {
    // 云端保存失败保留本地 dirty，刷新时按 updatedAt 合并
  });
  return true;
}
