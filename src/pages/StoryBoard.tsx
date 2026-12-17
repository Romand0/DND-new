// DM 剧情工作台：剧情线/章节/场景编辑 + 文本导入 + DM 阅读视图 + 场景账本
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Save,
  BookOpen,
  Upload,
  RefreshCw,
  ChevronRight,
  ChevronDown,
  X,
  FileText,
  RotateCcw,
  LineChart,
} from 'lucide-react';
import type { Character } from '@/types/character';
import type { StoryArc, StoryChapter, StoryNow, StoryScene } from '@/types/story';
import storyStore from '@/data/storyStore';
import storyNowStore from '@/data/storyNowStore';
import { characterStore } from '@/data/characterStore';
import { getCampaignId } from '@/data/campaignScope';
import { useAuth } from '@/contexts/AuthContext';
import { parseStoryText } from '@/lib/storyImport';
import { dispatchDowntimeActivity } from '@/lib/storyDispatch';
import {
  createStoryArc,
  createStoryChapter,
  createStoryScene,
  cloneArc,
  addChapter,
  addScene,
  removeChapter,
  removeScene,
  updateScene,
  sortArc,
  applyImportedChapter,
  nextOrder,
  nextSceneOrder,
  findScene,
  allScenes,
  connectScenes,
  disconnectScenes,
  removeConnectionsTo,
} from '@/lib/storyModel';
import SceneEditor from '@/components/story/SceneEditor';
import StoryNowBar from '@/components/story/StoryNowBar';
import StoryProjector from '@/components/story/StoryProjector';
import StoryGuide from '@/components/story/StoryGuide';
import LedgerPanel from '@/components/story/LedgerPanel';
import HandoutPanel from '@/components/story/HandoutPanel';
import StoryReviewPanel from '@/components/story/StoryReviewPanel';
import { fetchStoryLedger } from '@/lib/storyApi';
import { buildSettlementSummary } from '@/lib/storyReview';

const inputCls = 'w-full px-2 py-1.5 rounded-lg dark:bg-black/20 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light text-sm dark:text-text-dark light:text-text-light focus:border-primary outline-none';
const panelCls = 'rounded-xl border dark:border-border-dark light:border-border-light dark:bg-bg-dark/40 light:bg-card-light p-3';
const btnCls = 'flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border dark:border-border-dark light:border-border-light hover:border-primary/60 hover:text-primary transition-colors disabled:opacity-40';

const STATUS_LABEL: Record<StoryScene['status'], string> = {
  planned: '计划',
  active: '进行',
  done: '完成',
  skipped: '跳过',
};
const STATUS_CLS: Record<StoryScene['status'], string> = {
  planned: 'dark:text-gray-400 light:text-text-light-muted',
  active: 'dark:text-yellow-400 light:text-yellow-700',
  done: 'dark:text-green-400 light:text-green-700',
  skipped: 'dark:text-gray-500 light:text-text-light-muted line-through',
};
const ARC_KIND_LABEL: Record<StoryArc['kind'], string> = {
  main: '主线',
  side: '支线',
  personal: '个人线',
};

export default function StoryBoard() {
  const { user } = useAuth();
  const campaignId = getCampaignId();
  const [arcs, setArcs] = useState<StoryArc[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [arcId, setArcId] = useState('');
  const [draft, setDraft] = useState<StoryArc | null>(null);
  const [dirty, setDirty] = useState(false);
  /** 双向连接跨线时的对称边暂存：目标剧情线 id → 修改后的 arc，随 handleSave 一并落库 */
  const [crossDrafts, setCrossDrafts] = useState<Record<string, StoryArc>>({});
  const [sceneId, setSceneId] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showRead, setShowRead] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [importText, setImportText] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [importDelimiter, setImportDelimiter] = useState('---');
  const [now, setNow] = useState<StoryNow>(() => storyNowStore.get());

  useEffect(() => {
    setArcs(storyStore.getAll());
    const unsub = storyStore.subscribe(() => setArcs(storyStore.getAll()));
    void storyStore.pull().catch(() => undefined);
    setCharacters(characterStore.getAll());
    const unsubNow = storyNowStore.subscribe(() => setNow(storyNowStore.get()));
    return () => { unsub(); unsubNow(); };
  }, []);

  const selectedScene = useMemo(() => findScene(draft, sceneId), [draft, sceneId]);

  /** 连线目标下拉的全库场景清单（跨剧情线） */
  const scenePickerItems = useMemo(() => allScenes(arcs), [arcs]);

  const selectArc = useCallback((id: string) => {
    const arc = storyStore.get(id);
    if (!arc) return;
    setArcId(id);
    setDraft(cloneArc(arc));
    setCrossDrafts({});
    setDirty(false);
    setSceneId('');
    setExpanded(Object.fromEntries(arc.chapters.map(ch => [ch.id, true])));
    setError('');
  }, []);

  useEffect(() => {
    if (!arcId && arcs.length) selectArc(arcs[0].id);
  }, [arcs, arcId, selectArc]);

  function mutate(next: StoryArc) {
    setDraft(next);
    setDirty(true);
  }

  async function handleCreateArc() {
    if (!user?.id) return;
    setError('');
    try {
      const arc = createStoryArc(campaignId, user.id);
      const saved = await storyStore.saveArc(arc);
      setArcs(storyStore.getAll());
      selectArc(saved.id);
    } catch (e: any) {
      setError(e.message || '新建剧情线失败');
    }
  }

  async function handleSave() {
    if (!draft) return;
    setSaving(true);
    setError('');
    try {
      const saved = await storyStore.saveArc(sortArc(draft));
      setDraft(cloneArc(saved));
      // 跨线双向连接会把对称边写进其它剧情线，随本次保存一并落库
      const crossIds = Object.keys(crossDrafts);
      for (const id of crossIds) {
        await storyStore.saveArc(sortArc(crossDrafts[id]));
      }
      setCrossDrafts({});
      setDirty(false);
      setArcs(storyStore.getAll());
    } catch (e: any) {
      setError(e.message || '保存失败，草稿已保留');
    } finally {
      setSaving(false);
    }
  }

  function handleRevert() {
    if (!arcId) return;
    selectArc(arcId);
  }

  /** 跨线场景修改暂存（双向连接的对称边），随 handleSave 一并落库 */
  function mutateCross(arcId: string, next: StoryArc) {
    setCrossDrafts(prev => ({ ...prev, [arcId]: next }));
    setDirty(true);
  }

  /** 取某场景当前所在 arc 的可写草稿：优先跨线暂存，其次主 draft，最后落库值 */
  function writableArcOf(sceneArcId: string): StoryArc | null {
    if (crossDrafts[sceneArcId]) return crossDrafts[sceneArcId];
    if (draft && draft.id === sceneArcId) return draft;
    return storyStore.get(sceneArcId);
  }

  function handleConnect(toId: string, label?: string, bidirectional?: boolean) {
    const bi = bidirectional ?? true;
    if (!draft || !sceneId) return;
    const target = allScenes(arcs).find(e => e.scene.id === toId);
    if (!target || toId === sceneId) return;
    if (bi && target.arc.id === draft.id) {
      // 同线双向：一次 mutate 内对称建边
      mutate(connectScenes(connectScenes(draft, sceneId, toId, label), toId, sceneId, label));
      return;
    }
    mutate(connectScenes(draft, sceneId, toId, label));
    if (!bi) return;
    const targetArc = writableArcOf(target.arc.id);
    if (targetArc) mutateCross(target.arc.id, connectScenes(targetArc, toId, sceneId, label));
  }

  function handleDisconnect(toId: string) {
    if (!draft || !sceneId) return;
    mutate(disconnectScenes(draft, sceneId, toId));
    const target = allScenes(arcs).find(e => e.scene.id === toId);
    // 对称边清理：目标节点上的反向连接也要删（跨线时随保存落库）
    const targetArc = target ? writableArcOf(target.arc.id) : null;
    const backLink = targetArc ? findScene(targetArc, toId)?.connections?.some(c => c.toSceneId === sceneId) : false;
    if (!targetArc || !backLink) return;
    if (targetArc.id === draft.id) {
      mutate(disconnectScenes(draft, toId, sceneId));
    } else {
      mutateCross(targetArc.id, disconnectScenes(targetArc, toId, sceneId));
    }
  }

  /** 放映移动：更新「现在」，编辑器无未保存修改时自动跟随（跨线自动切线） */
  function handleMoveNowScene(targetSceneId: string) {
    storyNowStore.update({ sceneId: targetSceneId });
    const target = allScenes(arcs).find(e => e.scene.id === targetSceneId);
    if (!target) return;
    if (draft?.id === target.arc.id) {
      setSceneId(targetSceneId);
      return;
    }
    if (dirty) {
      setNotice('当前剧情线有未保存修改，编辑器未跟随放映移动；保存后再移动可自动切换剧情线');
      return;
    }
    selectArc(target.arc.id);
    setSceneId(targetSceneId);
  }

  function handleTogglePortal(open: boolean) {
    if (!draft || !sceneId || sceneId !== now.sceneId) return;
    const info = findScene(draft, sceneId)?.downtimeInfo;
    if (!info) return;
    patchScene({ downtimeInfo: { ...info, portalOpen: open } });
  }

  async function handleDeleteArc(id: string) {
    if (!window.confirm('删除整条剧情线及其账本索引？')) return;
    try {
      await storyStore.removeArc(id);
      setArcs(storyStore.getAll());
      if (arcId === id) {
        setArcId('');
        setDraft(null);
        setSceneId('');
      }
    } catch (e: any) {
      setError(e.message || '删除失败');
    }
  }

  function handleAddChapter() {
    if (!draft) return;
    const chapter = createStoryChapter(nextOrder(draft.chapters));
    mutate(addChapter(draft, chapter));
    setExpanded(v => ({ ...v, [chapter.id]: true }));
  }

  function handleAddScene(chapter: StoryChapter) {
    if (!draft) return;
    const scene = createStoryScene(chapter.id, nextSceneOrder(chapter.scenes));
    mutate(addScene(draft, chapter.id, scene));
    setSceneId(scene.id);
    setExpanded(v => ({ ...v, [chapter.id]: true }));
  }

  function handleDeleteScene(id: string) {
    if (!draft || !window.confirm('删除该场景？')) return;
    // 清理本 arc 内指向被删场景的连接；其它剧情线若有指向，暂存跨线修改随保存落库
    const cleaned = removeConnectionsTo(draft, id);
    mutate(removeScene(cleaned, id));
    for (const entry of allScenes(arcs)) {
      if (entry.arc.id === draft.id || entry.scene.id === id) continue;
      if (!entry.scene.connections?.some(c => c.toSceneId === id)) continue;
      const targetArc = crossDrafts[entry.arc.id] ?? storyStore.get(entry.arc.id);
      if (targetArc) mutateCross(entry.arc.id, removeConnectionsTo(targetArc, id));
    }
    if (sceneId === id) setSceneId('');
  }

  function handleDeleteChapter(id: string) {
    if (!draft || !window.confirm('删除该章节及其全部场景？')) return;
    const chapter = draft.chapters.find(c => c.id === id);
    if (chapter?.scenes.some(s => s.id === sceneId)) setSceneId('');
    mutate(removeChapter(draft, id));
  }

  function handleImport() {
    if (!draft) return;
    const parsed = parseStoryText(importText, importDelimiter);
    if (!parsed.length) {
      setError('未解析出场景，请检查分隔符');
      return;
    }
    const next = sortArc(applyImportedChapter(draft, importTitle, parsed));
    mutate(next);
    setShowImport(false);
    setImportText('');
    setImportTitle('');
    setError('');
  }

  function patchScene(patch: Partial<StoryScene>) {
    if (!draft || !sceneId) return;
    const completedNow = patch.status === 'done' && selectedScene?.status !== 'done';
    const targetSceneId = sceneId;
    mutate(updateScene(draft, sceneId, patch));
    if (!completedNow) return;
    // 账本聚合是异步读取；摘要回来后按场景 id 合并进当前草稿，避免覆盖等待期间的其它编辑
    void fetchStoryLedger(targetSceneId)
      .then(ledger => {
        const summary = buildSettlementSummary(ledger.summary, ledger.entries.length);
        setDraft(prev => (prev ? updateScene(prev, targetSceneId, { settlementSummary: summary }) : prev));
        setDirty(true);
      })
      .catch(() => undefined);
  }

  async function handleDispatchDowntime(activityId: string) {
    if (!selectedScene) return;
    const activities = selectedScene.downtimeInfo?.activities ?? [];
    const activity = activities.find(a => a.id === activityId);
    if (!activity) return;
    setError('');
    setNotice('');
    const result = await dispatchDowntimeActivity(selectedScene, activity);
    if (result.skipped) {
      setNotice('该活动已派发过，跳过重复投送');
      return;
    }
    if (result.dispatched.length > 0) {
      const newIds = result.dispatched.map(d => d.messageId);
      patchScene({
        downtimeInfo: {
          ...selectedScene.downtimeInfo,
          activities: activities.map(a =>
            a.id === activityId ? { ...a, taskMessageIds: [...(a.taskMessageIds ?? []), ...newIds] } : a,
          ),
        },
      });
      setNotice(`已派发 ${result.dispatched.length} 条休整任务`);
    }
    if (result.failed.length > 0) {
      setError(`${result.failed.length} 个角色派发失败（可能未绑定账号），可解除绑定后重试`);
    }
  }

  function handleOpenNowScene(targetArcId: string, targetSceneId: string) {
    if (targetArcId !== arcId) {
      if (dirty && !window.confirm('当前剧情线有未保存修改，切换将丢失，继续？')) return;
      selectArc(targetArcId);
    }
    setSceneId(targetSceneId);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold dark:text-text-dark light:text-text-light flex items-center gap-2">
          <BookOpen className="w-6 h-6 text-primary" /> 剧情工作台
        </h1>
        <div className="ml-auto flex items-center gap-2">
          <button className={btnCls} onClick={() => void handleCreateArc()}>
            <Plus className="w-3.5 h-3.5" /> 新建剧情线
          </button>
          <button className={btnCls} onClick={() => { void storyStore.pull(true).then(() => setArcs(storyStore.getAll())); }}>
            <RefreshCw className="w-3.5 h-3.5" /> 刷新
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs dark:text-red-300 light:text-red-700">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError('')}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
          <span className="flex-1">{notice}</span>
          <button onClick={() => setNotice('')}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <StoryGuide />

      <StoryNowBar arcs={arcs} onOpenScene={handleOpenNowScene} />

      <StoryProjector
        arcs={arcs}
        now={now}
        editingSceneId={sceneId}
        onMoveScene={handleMoveNowScene}
        onDispatchDowntime={handleDispatchDowntime}
        onTogglePortal={handleTogglePortal}
      />

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 rounded-xl border dark:border-border-dark light:border-border-light dark:bg-bg-dark/40 light:bg-card-light p-3 lg:col-span-8 lg:contents lg:border-0 lg:bg-transparent lg:p-0">
          <aside className="space-y-3 lg:col-span-3 lg:rounded-xl lg:border lg:border-border-dark lg:bg-bg-dark/40 lg:p-3">
          <h2 className="text-xs font-semibold text-primary">剧情线</h2>
          <div className="space-y-1">
            {arcs.map(arc => (
              <div key={arc.id} className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 ${arcId === arc.id ? 'bg-primary/15' : 'dark:hover:bg-white/5 light:hover:bg-bg-light-2'}`}>
                <button className="min-w-0 flex-1 text-left text-sm truncate" onClick={() => selectArc(arc.id)}>
                  <span className={arcId === arc.id ? 'text-primary' : 'dark:text-text-dark light:text-text-light'}>{arc.title}</span>
                  <span className="ml-1.5 text-[10px] dark:text-gray-500 light:text-text-light-muted">{ARC_KIND_LABEL[arc.kind]}</span>
                </button>
                <button className="opacity-0 group-hover:opacity-100 dark:text-gray-500 light:text-text-light-muted hover:text-red-400" onClick={() => void handleDeleteArc(arc.id)}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {arcs.length === 0 && <p className="text-xs dark:text-gray-500 light:text-text-light-muted">尚无剧情线</p>}
          </div>

          {draft && (
            <div className="border-t dark:border-border-dark light:border-border-light pt-3 space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-primary">章节 / 场景</h2>
                <button className={btnCls} onClick={handleAddChapter}><Plus className="w-3 h-3" /> 章节</button>
              </div>
              <div className="space-y-1">
                {sortArc(draft).chapters.map(ch => (
                  <div key={ch.id}>
                    <div className="group flex items-center gap-1 px-1 py-1 rounded dark:hover:bg-white/5 light:hover:bg-bg-light-2">
                      <button className="dark:text-gray-500 light:text-text-light-muted" onClick={() => setExpanded(v => ({ ...v, [ch.id]: !v[ch.id] }))}>
                        {expanded[ch.id] ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </button>
                      <span className="min-w-0 flex-1 truncate text-xs dark:text-text-dark light:text-text-light">{ch.title}</span>
                      <button className="opacity-0 group-hover:opacity-100 dark:text-gray-500 light:text-text-light-muted hover:text-primary" onClick={() => handleAddScene(ch)} title="添加场景">
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button className="opacity-0 group-hover:opacity-100 dark:text-gray-500 light:text-text-light-muted hover:text-red-400" onClick={() => handleDeleteChapter(ch.id)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {expanded[ch.id] && (
                      <div className="ml-5 space-y-0.5">
                        {[...ch.scenes].sort((a, b) => a.time.order - b.time.order).map(sc => (
                          <div key={sc.id} className={`group flex items-center gap-1 rounded px-2 py-1 ${sceneId === sc.id ? 'bg-primary/15' : 'dark:hover:bg-white/5 light:hover:bg-bg-light-2'}`}>
                            <button className="min-w-0 flex-1 text-left text-xs truncate" onClick={() => setSceneId(sc.id)}>
                              <span className={sceneId === sc.id ? 'text-primary' : 'dark:text-text-dark light:text-text-light'}>{sc.title}</span>
                              <span className={`ml-1.5 text-[10px] ${STATUS_CLS[sc.status]}`}>{STATUS_LABEL[sc.status]}</span>
                            </button>
                            <button className="opacity-0 group-hover:opacity-100 dark:text-gray-500 light:text-text-light-muted hover:text-red-400" onClick={() => handleDeleteScene(sc.id)}>
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                        {ch.scenes.length === 0 && <p className="px-2 text-[11px] dark:text-gray-500 light:text-text-light-muted">暂无场景</p>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          </aside>

          <div className="my-3 border-t dark:border-border-dark light:border-border-light lg:hidden" />

          <main className="space-y-4 lg:col-span-5 lg:rounded-xl lg:border lg:border-border-dark lg:bg-bg-dark/40 lg:p-3">
          {!draft ? (
            <p className="text-sm dark:text-gray-500 light:text-text-light-muted">选择或新建一条剧情线</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <input className={`${inputCls} flex-1 min-w-40`} value={draft.title} onChange={e => mutate({ ...draft, title: e.target.value })} placeholder="剧情线标题" />
                <select className={`${inputCls} w-24`} value={draft.status} onChange={e => mutate({ ...draft, status: e.target.value as StoryArc['status'] })}>
                  <option value="planned">计划</option>
                  <option value="active">进行</option>
                  <option value="closed">完结</option>
                </select>
                <select className={`${inputCls} w-24`} value={draft.kind} onChange={e => mutate({ ...draft, kind: e.target.value as StoryArc['kind'] })}>
                  <option value="main">主线</option>
                  <option value="side">支线</option>
                  <option value="personal">个人线</option>
                </select>
                <button className={btnCls} onClick={handleSave} disabled={!dirty || saving}>
                  <Save className="w-3.5 h-3.5" /> {saving ? '保存中' : '保存'}
                </button>
                <button className={btnCls} onClick={handleRevert} disabled={!dirty}>
                  <RotateCcw className="w-3.5 h-3.5" /> 还原
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className={btnCls} onClick={() => setShowImport(true)}><Upload className="w-3.5 h-3.5" /> 导入文本</button>
                <button className={btnCls} onClick={() => setShowRead(true)}><FileText className="w-3.5 h-3.5" /> 阅读视图</button>
                <button className={btnCls} onClick={() => setShowReview(true)}><LineChart className="w-3.5 h-3.5" /> 回顾</button>
                {dirty && <span className="self-center text-[11px] dark:text-yellow-400 light:text-yellow-700">有未保存修改</span>}
              </div>
              <textarea className={`${inputCls} min-h-14`} value={draft.summary} onChange={e => mutate({ ...draft, summary: e.target.value })} placeholder="剧情线概要" />

              <div className="border-t dark:border-border-dark light:border-border-light pt-3">
                {selectedScene ? (
                  <SceneEditor arc={draft} scene={selectedScene} characters={characters} onChange={patchScene} onDispatchDowntime={handleDispatchDowntime} scenePickerItems={scenePickerItems} onConnect={handleConnect} onDisconnect={handleDisconnect} />
                ) : (
                  <p className="text-sm dark:text-gray-500 light:text-text-light-muted">请先选择一个场景开始编辑</p>
                )}
              </div>
            </>
          )}
          </main>
        </div>

        <aside className={`${panelCls} col-span-12 lg:col-span-4 space-y-4`}>
          {selectedScene ? (
            dirty ? (
              <div className="text-xs dark:text-gray-500 light:text-text-light-muted">
                <p className="mb-2">账本挂载需要场景已保存到云端。</p>
                <button className={btnCls} onClick={() => void handleSave()} disabled={saving}><Save className="w-3.5 h-3.5" /> 先保存</button>
              </div>
            ) : (
              <LedgerPanel sceneId={selectedScene.id} />
            )
          ) : (
            <p className="text-sm dark:text-gray-500 light:text-text-light-muted">选择场景后查看经济账本</p>
          )}
          <div className="border-t dark:border-border-dark light:border-border-light pt-3">
            <HandoutPanel sceneId={selectedScene?.id} />
          </div>
        </aside>
      </div>

      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 light:bg-black/40 p-4" onClick={() => setShowImport(false)}>
          <div className="w-full max-w-3xl rounded-xl border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-card-light p-4 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold dark:text-text-dark light:text-text-light">导入既有剧情文本</h3>
              <button onClick={() => setShowImport(false)}><X className="w-4 h-4 dark:text-gray-400 light:text-text-light-muted" /></button>
            </div>
            <p className="text-[11px] dark:text-gray-500 light:text-text-light-muted">按分隔行切分为场景；每个场景首行 <code># 标题</code> 作为场景名，其余作为讲述片段。</p>
            <div className="grid grid-cols-2 gap-2">
              <input className={inputCls} placeholder="章节标题" value={importTitle} onChange={e => setImportTitle(e.target.value)} />
              <input className={inputCls} placeholder="分隔符（默认 ---）" value={importDelimiter} onChange={e => setImportDelimiter(e.target.value)} />
            </div>
            <textarea className={`${inputCls} min-h-64 font-mono`} placeholder={'# 港口之夜\n海风裹着咸腥…\n---\n# 地窖\n…'} value={importText} onChange={e => setImportText(e.target.value)} />
            <div className="flex items-center justify-between">
              <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted">解析出 {parseStoryText(importText, importDelimiter).length} 个场景</span>
              <div className="flex gap-2">
                <button className={btnCls} onClick={() => setShowImport(false)}>取消</button>
                <button className={btnCls} onClick={handleImport}><Upload className="w-3.5 h-3.5" /> 导入为新章节</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showRead && draft && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 light:bg-black/40 p-4" onClick={() => setShowRead(false)}>
          <div className="mx-auto max-w-4xl rounded-xl border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-card-light p-6 space-y-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-2xl font-bold dark:text-text-dark light:text-text-light">{draft.title}</h2>
                {draft.summary && <p className="text-sm dark:text-gray-400 light:text-text-light-muted mt-1">{draft.summary}</p>}
              </div>
              <button onClick={() => setShowRead(false)}><X className="w-5 h-5 dark:text-gray-400 light:text-text-light-muted" /></button>
            </div>
            {sortArc(draft).chapters.map(ch => (
              <section key={ch.id} className="space-y-4">
                <h3 className="text-lg font-semibold text-primary border-b dark:border-border-dark light:border-border-light pb-1">{ch.title}</h3>
                {[...ch.scenes].sort((a, b) => a.time.order - b.time.order).map(sc => (
                  <article key={sc.id} className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-semibold dark:text-text-dark light:text-text-light">{sc.title}</h4>
                      <span className={`text-[11px] ${STATUS_CLS[sc.status]}`}>{STATUS_LABEL[sc.status]}</span>
                      {sc.location.name && <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted">{sc.location.name}</span>}
                    </div>
                    {sc.snippets.map(sn => (
                      <div key={sn.id} className="text-sm leading-relaxed whitespace-pre-wrap dark:text-text-dark light:text-text-light">
                        {sn.text}
                        {(sn.refs ?? []).length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {(sn.refs ?? []).map(r => (
                              <span key={`${r.kind}:${r.id}`} className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px]">{r.label}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                    {sc.dmNotes && <p className="rounded border-l-2 border-yellow-500/60 pl-2 text-xs text-yellow-200/80 whitespace-pre-wrap">DM：{sc.dmNotes}</p>}
                    {sc.plannedObjectives.length > 0 && (
                      <p className="text-xs dark:text-gray-500 light:text-text-light-muted">目标：{sc.plannedObjectives.map(o => `${o.title}（${o.outcome}）`).join('；')}</p>
                    )}
                  </article>
                ))}
                {ch.scenes.length === 0 && <p className="text-xs dark:text-gray-500 light:text-text-light-muted">本章暂无场景</p>}
              </section>
            ))}
          </div>
        </div>
      )}

      {showReview && (
        <StoryReviewPanel characters={characters} onClose={() => setShowReview(false)} />
      )}
    </div>
  );
}
