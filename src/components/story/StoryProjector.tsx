// 放映视图：地下城房间隐喻——当前节点大卡（手边就绪面板）+ 邻接节点卡列表
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Swords,
  BedDouble,
  Coins,
  BookOpen,
  Compass,
  ChevronRight,
  MapPin,
  Send,
} from 'lucide-react';
import type { StoryArc, StoryDowntimeActivity, StoryNow, StoryScene, StorySceneType } from '@/types/story';
import { getAdjacentScenes, resolveNow } from '@/lib/storyModel';

interface Props {
  arcs: StoryArc[];
  now: StoryNow;
  /** 手边面板写操作仅当「现在」指向的节点是当前可编辑场景时可用 */
  editingSceneId: string;
  onMoveScene: (sceneId: string) => void;
  onDispatchDowntime?: (activityId: string) => void;
  onTogglePortal?: (open: boolean) => void;
}

const cardCls = 'rounded-xl border dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-white p-3 text-left transition-colors hover:border-primary/60 cursor-pointer';

const SCENE_TYPE_META: Record<StorySceneType, { label: string; icon: typeof Swords }> = {
  standard: { label: '标准', icon: BookOpen },
  encounter: { label: '战斗', icon: Swords },
  travel: { label: '旅行', icon: Compass },
  downtime: { label: '休整', icon: BedDouble },
};

const ACTIVITY_KIND_LABEL: Record<string, string> = {
  crafting: '手作',
  profession: '专业实践',
  recuperation: '休养',
  training: '训练',
  scrollScribing: '抄卷轴',
};

function sceneBadges(scene: StoryScene): string[] {
  const badges: string[] = [];
  if (scene.combatRecordId) badges.push('战斗');
  if (scene.sceneType === 'downtime') badges.push('休整');
  const r = scene.plannedReward;
  if ((r.currency && Object.values(r.currency).some(v => v > 0)) || (r.items?.length ?? 0) > 0 || (r.experience ?? 0) > 0) badges.push('宝藏');
  return badges;
}

export default function StoryProjector({ arcs, now, editingSceneId, onMoveScene, onDispatchDowntime, onTogglePortal }: Props) {
  const resolved = useMemo(() => resolveNow(now, arcs), [now, arcs]);
  const adjacent = useMemo(() => (now.sceneId ? getAdjacentScenes(arcs, now.sceneId) : []), [arcs, now.sceneId]);

  const scene = resolved.scene;
  const currentArc = resolved.arc;
  const canEdit = Boolean(scene && scene.id === editingSceneId);
  const downtimeInfo = scene?.downtimeInfo;
  const reward = scene?.plannedReward;
  const hasReward =
    (reward?.currency && Object.values(reward.currency).some(v => v > 0)) ||
    (reward?.items?.length ?? 0) > 0 ||
    (reward?.experience ?? 0) > 0;
  /** 「现在」指向的节点与编辑器上下文不同步时提示（手边写操作被禁用） */
  const contextHint = scene && !canEdit ? '「现在」指向的场景与当前编辑场景不同步；在目录中点选该场景后即可操作手边面板。' : '';

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold dark:text-text-dark light:text-text-light flex items-center gap-1.5">
          <ChevronRight className="w-4 h-4 text-primary" /> 放映
        </h3>
        <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted">当前节点与可去的房间；点击邻接卡移动「现在」</span>
      </div>

      {!scene ? (
        <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-white p-4 text-sm dark:text-gray-500 light:text-text-light-muted">
          「现在」处于自由推进状态。从下方目录选择一个场景并置为现在，开始放映。
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-start">
          {/* 当前节点 */}
          <div className="rounded-xl border-2 border-primary/50 dark:bg-primary/5 light:bg-primary/5 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary">现在</span>
              <TypeBadge type={scene.sceneType} />
              <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted truncate">{currentArc?.title}</span>
              <MapPin className="w-3 h-3 dark:text-gray-500 light:text-text-light-muted" />
              <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted truncate">{scene.location.name || '—'}</span>
            </div>
            <h4 className="text-base font-bold dark:text-text-dark light:text-text-light">{scene.title}</h4>

            <div className="space-y-1.5 pt-1 border-t dark:border-border-dark/60 light:border-border-light/60">
              {scene.combatRecordId && (
                <div className="flex items-center gap-2 text-sm">
                  <Swords className="w-4 h-4 text-red-400" />
                  <span className="dark:text-text-dark light:text-text-light">战斗就绪</span>
                  <Link className="ml-auto text-xs text-primary hover:underline" to={`/combat/${scene.combatRecordId}`}>
                    进入战斗放映 →
                  </Link>
                </div>
              )}
              {scene.sceneType === 'downtime' && downtimeInfo && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm">
                    <BedDouble className="w-4 h-4 text-sky-400" />
                    <span className="dark:text-text-dark light:text-text-light">休整期 {downtimeInfo.portalOpen ? '· 入口开放' : '· 入口关闭'}</span>
                    {canEdit && onTogglePortal && (
                      <button className="ml-auto text-xs text-primary hover:underline" onClick={() => onTogglePortal(!downtimeInfo.portalOpen)}>
                        {downtimeInfo.portalOpen ? '关闭入口' : '开放入口'}
                      </button>
                    )}
                  </div>
                  {(downtimeInfo.activities ?? []).map(a => (
                    <div key={a.id} className="flex items-center gap-2 pl-6 text-xs dark:text-gray-400 light:text-text-light-muted">
                      <span className="px-1 py-0.5 rounded dark:bg-black/30 light:bg-bg-light-2">{ACTIVITY_KIND_LABEL[a.kind ?? ''] ?? '活动'}</span>
                      <span className="truncate">{a.label}</span>
                      {onDispatchDowntime && canEdit && (
                        <button className="ml-auto flex items-center gap-1 text-primary hover:underline" onClick={() => onDispatchDowntime(a.id)}>
                          <Send className="w-3 h-3" /> 投送
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {hasReward && (
                <div className="flex items-center gap-2 text-sm">
                  <Coins className="w-4 h-4 text-amber-400" />
                  <span className="dark:text-text-dark light:text-text-light">宝藏就绪</span>
                  <Link className="ml-auto text-xs text-primary hover:underline" to="/treasures">
                    去分配 →
                  </Link>
                </div>
              )}
            </div>
          </div>

          {/* 邻接卡列表 */}
          <div className="flex md:flex-col items-center justify-center gap-1 md:pt-8">
            <ChevronRight className="w-5 h-5 dark:text-gray-600 light:text-text-light-muted rotate-90 md:rotate-0" />
            <span className="text-[10px] dark:text-gray-500 light:text-text-light-muted whitespace-nowrap">去 {adjacent.length} 房间</span>
          </div>
          <div className="space-y-2">
            {adjacent.map(adj => {
              const meta = SCENE_TYPE_META[adj.scene.sceneType ?? 'standard'];
              const Icon = meta.icon;
              return (
                <button key={adj.scene.id} className={`${cardCls} w-full`} onClick={() => onMoveScene(adj.scene.id)}>
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-primary" />
                    <span className="text-sm font-semibold dark:text-text-dark light:text-text-light truncate">{adj.scene.title}</span>
                    <span className="text-[10px] px-1 py-0.5 rounded dark:bg-black/30 light:bg-bg-light-2 dark:text-gray-400 light:text-text-light-muted">{meta.label}</span>
                    {sceneBadges(adj.scene).map(b => (
                      <span key={b} className="text-[10px] px-1 py-0.5 rounded border border-primary/40 text-primary">{b}</span>
                    ))}
                    <ChevronRight className="w-4 h-4 ml-auto dark:text-gray-500 light:text-text-light-muted" />
                  </div>
                  {adj.label && <p className="mt-1 text-[11px] dark:text-gray-500 light:text-text-light-muted">通道：{adj.label}</p>}
                </button>
              );
            })}
            {adjacent.length === 0 && (
              <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-white p-3 text-xs dark:text-gray-500 light:text-text-light-muted">
                此房间暂无连接。在场景编辑器「场景连接」里添加相邻房间，放映时可一键移动过去。
              </div>
            )}
          </div>
        </div>
      )}

      {contextHint && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs dark:text-amber-300 light:text-amber-700">
          <span className="flex-1">{contextHint}</span>
        </div>
      )}
    </div>
  );
}

function TypeBadge({ type }: { type?: StorySceneType }) {
  const meta = SCENE_TYPE_META[type ?? 'standard'];
  const Icon = meta.icon;
  return (
    <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-primary/40 text-primary">
      <Icon className="w-3 h-3" /> {meta.label}
    </span>
  );
}
