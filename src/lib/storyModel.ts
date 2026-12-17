// 剧情树构造与不可变更新（纯函数）
import type {
  StoryArc,
  StoryChapter,
  StoryLocation,
  StoryNow,
  StoryScene,
  StorySnippet,
  StoryTime,
  StoryTrack,
} from '@/types/story';

function uid(): string {
  return crypto.randomUUID();
}

export function createStoryArc(campaignId: string, userId: string, title = '未命名剧情线', kind: StoryArc['kind'] = 'main'): StoryArc {
  const ts = Date.now();
  return {
    id: uid(),
    campaignId,
    title,
    summary: '',
    status: 'planned',
    kind,
    chapters: [],
    createdBy: userId,
    createdAt: ts,
    updatedAt: ts,
  };
}

export function createStoryChapter(order: number): StoryChapter {
  const ts = Date.now();
  return {
    id: uid(),
    title: `第 ${order + 1} 章`,
    summary: '',
    order,
    scenes: [],
    createdAt: ts,
    updatedAt: ts,
  };
}

export function createStoryScene(chapterId: string, order: number): StoryScene {
  const ts = Date.now();
  return {
    id: uid(),
    chapterId,
    title: `场景 ${order + 1}`,
    status: 'planned',
    time: { order },
    location: { name: '' },
    roster: { characterIds: [], npcIds: [], absentCharacterIds: [] },
    snippets: [],
    plannedObjectives: [],
    plannedReward: {},
    dependsOn: [],
    connections: [],
    createdAt: ts,
    updatedAt: ts,
  };
}

export function createSnippet(text = ''): StorySnippet {
  return { id: uid(), text };
}

export function nextOrder(items: { order: number }[]): number {
  return items.reduce((max, it) => Math.max(max, it.order), -1) + 1;
}

export function nextSceneOrder(scenes: StoryScene[]): number {
  return scenes.reduce((max, sc) => Math.max(max, sc.time.order), -1) + 1;
}

export function findScene(arc: StoryArc | null, sceneId: string): StoryScene | null {
  if (!arc) return null;
  for (const ch of arc.chapters) {
    const sc = ch.scenes.find(s => s.id === sceneId);
    if (sc) return sc;
  }
  return null;
}

export function findChapterOfScene(arc: StoryArc | null, sceneId: string): StoryChapter | null {
  if (!arc) return null;
  return arc.chapters.find(ch => ch.scenes.some(s => s.id === sceneId)) ?? null;
}

/** 按场景 id 反查所属剧情线（「现在」只存场景游标，弧线由此派生） */
export function findArcOfScene(arcs: StoryArc[], sceneId: string): StoryArc | null {
  if (!sceneId) return null;
  return arcs.find(a => a.chapters.some(ch => ch.scenes.some(s => s.id === sceneId))) ?? null;
}

/** 深拷贝并刷新 updatedAt，编辑草稿与已保存数据隔离 */
export function cloneArc(arc: StoryArc): StoryArc {
  return { ...structuredClone(arc), updatedAt: Date.now() };
}

export function updateScene(arc: StoryArc, sceneId: string, patch: Partial<StoryScene> | ((sc: StoryScene) => Partial<StoryScene>)): StoryArc {
  return {
    ...arc,
    chapters: arc.chapters.map(ch => ({
      ...ch,
      scenes: ch.scenes.map(sc => {
        if (sc.id !== sceneId) return sc;
        const delta = typeof patch === 'function' ? patch(sc) : patch;
        return { ...sc, ...delta, updatedAt: Date.now() };
      }),
    })),
  };
}

export function addChapter(arc: StoryArc, chapter: StoryChapter): StoryArc {
  return { ...arc, chapters: [...arc.chapters, chapter] };
}

export function removeChapter(arc: StoryArc, chapterId: string): StoryArc {
  return { ...arc, chapters: arc.chapters.filter(ch => ch.id !== chapterId) };
}

export function addScene(arc: StoryArc, chapterId: string, scene: StoryScene): StoryArc {
  return {
    ...arc,
    chapters: arc.chapters.map(ch => (ch.id === chapterId ? { ...ch, scenes: [...ch.scenes, scene] } : ch)),
  };
}

export function removeScene(arc: StoryArc, sceneId: string): StoryArc {
  return {
    ...arc,
    chapters: arc.chapters.map(ch => ({ ...ch, scenes: ch.scenes.filter(sc => sc.id !== sceneId) })),
  };
}

export function sortArc(arc: StoryArc): StoryArc {
  return {
    ...arc,
    chapters: [...arc.chapters]
      .sort((a, b) => a.order - b.order)
      .map(ch => ({ ...ch, scenes: [...ch.scenes].sort((a, b) => a.time.order - b.time.order) })),
  };
}

export function applyImportedChapter(arc: StoryArc, title: string, parsed: { title: string; text: string }[]): StoryArc {
  const chapter = createStoryChapter(nextOrder(arc.chapters));
  chapter.title = title || chapter.title;
  chapter.scenes = parsed.map((p, idx) => {
    const scene = createStoryScene(chapter.id, idx);
    scene.title = p.title;
    scene.snippets = p.text ? [{ id: uid(), text: p.text }] : [];
    return scene;
  });
  return addChapter(arc, chapter);
}

/** 全库场景扁平视图：放映与连线编辑跨剧情线取节点 */
export function allScenes(arcs: StoryArc[]): { scene: StoryScene; arc: StoryArc }[] {
  const out: { scene: StoryScene; arc: StoryArc }[] = [];
  for (const arc of arcs) {
    for (const ch of arc.chapters) {
      for (const sc of ch.scenes) out.push({ scene: sc, arc });
    }
  }
  return out;
}

export interface AdjacentScene {
  scene: StoryScene;
  arc: StoryArc;
  /** 本节点上标注的通道语义 */
  label?: string;
}

/** 展开当前节点的邻接表，跨剧情线查目标并过滤悬空连接（目标已删）与自连 */
export function getAdjacentScenes(arcs: StoryArc[], sceneId: string): AdjacentScene[] {
  const from = findArcOfScene(arcs, sceneId);
  const fromScene = from ? findScene(from, sceneId) : null;
  const connections = fromScene?.connections ?? [];
  const out: AdjacentScene[] = [];
  for (const conn of connections) {
    if (!conn.toSceneId || conn.toSceneId === sceneId) continue;
    const arc = findArcOfScene(arcs, conn.toSceneId);
    const scene = arc ? findScene(arc, conn.toSceneId) : null;
    if (scene) out.push({ scene, arc, label: conn.label });
  }
  return out;
}

function dedupeConnections(scene: StoryScene): StoryScene {
  const seen = new Set<string>();
  const connections = (scene.connections ?? []).filter(c => {
    if (!c.toSceneId || c.toSceneId === scene.id || seen.has(c.toSceneId)) return false;
    seen.add(c.toSceneId);
    return true;
  });
  return { ...scene, connections };
}

/** 在 arc 内为目标场景追加一条连接（重复目标自动去重） */
export function connectScenes(arc: StoryArc, fromId: string, toId: string, label?: string): StoryArc {
  return updateScene(arc, fromId, sc => {
    const rest = (sc.connections ?? []).filter(c => c.toSceneId !== toId);
    return {
      connections: dedupeConnections({
        ...sc,
        connections: [...rest, { toSceneId: toId, ...(label ? { label } : {}) }],
      }).connections,
    };
  });
}

/** 移除 arc 内 from 节点上指向 toId 的连接 */
export function disconnectScenes(arc: StoryArc, fromId: string, toId: string): StoryArc {
  return updateScene(arc, fromId, sc => ({
    connections: (sc.connections ?? []).filter(c => c.toSceneId !== toId),
  }));
}

/** 场景被删除前，清理本 arc 内所有指向它的连接（防悬空） */
export function removeConnectionsTo(arc: StoryArc, sceneId: string): StoryArc {
  return {
    ...arc,
    chapters: arc.chapters.map(ch => ({
      ...ch,
      scenes: ch.scenes.map(sc => {
        const connections = (sc.connections ?? []).filter(c => c.toSceneId !== sceneId);
        return connections.length === (sc.connections ?? []).length ? sc : { ...sc, connections, updatedAt: Date.now() };
      }),
    })),
  };
}

export function timeLabel(time: StoryTime, sessionNo?: number): string {
  const parts: string[] = [];
  if (time.gameDate) {
    const hh = Math.floor((time.gameMinute ?? 0) / 60);
    const mm = (time.gameMinute ?? 0) % 60;
    parts.push(`${time.gameDate} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);
  }
  if (sessionNo !== undefined) parts.push(`第 ${sessionNo} 场`);
  return parts.join(' · ');
}

export interface SceneNodeProgress {
  index: number;
  total: number;
  chapterTitle: string;
  sceneTitle: string;
}

/** 场景在整条剧情线中的节点序号（按章节顺序 + 场景顺序；1-based） */
export function sceneNodeProgress(arc: StoryArc, sceneId: string): SceneNodeProgress | null {
  const sorted = sortArc(arc);
  const nodes = sorted.chapters.flatMap(ch => ch.scenes.map(sc => ({ chapterTitle: ch.title, scene: sc })));
  const idx = nodes.findIndex(n => n.scene.id === sceneId);
  if (idx < 0) return null;
  return {
    index: idx + 1,
    total: nodes.length,
    chapterTitle: nodes[idx].chapterTitle,
    sceneTitle: nodes[idx].scene.title,
  };
}

export interface NowResolution {
  arc: StoryArc | null;
  scene: StoryScene | null;
  /** 叙事轨道：由场景所属剧情线的 kind 派生；无场景时为自由推进 */
  track: StoryTrack;
  location: StoryLocation;
  sessionNo?: number;
  progress: SceneNodeProgress | null;
  /** 展示用标签：场景标题；无场景时回退 freeLabel */
  label: string;
}

/**
 * 解析「现在」：把场景游标展开为派生视图。sceneId 指向的场景缺失（弧线被删）时
 * 降级为自由推进，避免出现悬空引用。
 */
export function resolveNow(now: StoryNow, arcs: StoryArc[]): NowResolution {
  const sceneId = now.sceneId ?? '';
  const arc = findArcOfScene(arcs, sceneId);
  const scene = arc ? findScene(arc, sceneId) : null;
  if (!arc || !scene) {
    return {
      arc: null,
      scene: null,
      track: 'free',
      location: { name: '' },
      progress: null,
      label: now.freeLabel?.trim() || '',
    };
  }
  return {
    arc,
    scene,
    track: arc.kind,
    location: scene.location,
    sessionNo: scene.time.sessionNo,
    progress: sceneNodeProgress(arc, sceneId),
    label: scene.title,
  };
}
