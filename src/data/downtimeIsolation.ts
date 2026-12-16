// 角色级休整隔离态读取助手：从当前「现在」场景的 downtimeInfo.isolations 派生隔离角色集合。
// 供团队休息默认目标排除隔离角色（需求 11.1）；不修改剧情数据。
import storyStore from '@/data/storyStore';
import storyNowStore from '@/data/storyNowStore';
import { findArcOfScene, findScene } from '@/lib/storyModel';
import type { StoryArc, StoryScene } from '@/types/story';

function currentScene(arcs: StoryArc[]): StoryScene | null {
  const now = storyNowStore.get();
  if (!now.sceneId) return null;
  const arc = findArcOfScene(arcs, now.sceneId);
  return arc ? findScene(arc, now.sceneId) : null;
}

/** 当前休整场景中处于隔离态的角色 id 集合 */
export function getActiveIsolatedCharacterIds(arcsArg?: StoryArc[]): Set<string> {
  const scene = currentScene(arcsArg ?? storyStore.getAll());
  const iso = scene?.sceneType === 'downtime' ? scene.downtimeInfo?.isolations : undefined;
  const ids = new Set<string>();
  if (!iso) return ids;
  for (const [characterId, state] of Object.entries(iso)) {
    if (state?.isolated) ids.add(characterId);
  }
  return ids;
}
