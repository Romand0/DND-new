// 当前帷幕条：DM 在剧情工作台顶部维护「现在」——时间、地点、是否主线、主线节点。
import { useEffect, useMemo, useState } from 'react';
import { Clock, MapPin, Route, Target, Plus, ChevronRight, X, Edit3 } from 'lucide-react';
import type { StoryArc, StoryNow, StoryTrack } from '@/types/story';
import storyNowStore from '@/data/storyNowStore';
import gameTimeStore, { getTimeOfDay } from '@/data/gameTimeStore';
import calendarStore from '@/data/calendarStore';
import { findScene, sceneNodeProgress } from '@/lib/storyModel';

interface Props {
  arcs: StoryArc[];
  onOpenScene: (arcId: string, sceneId: string) => void;
}

const TRACK_LABEL: Record<StoryTrack, string> = {
  main: '主线',
  side: '支线',
  personal: '个人线',
  free: '自由推进',
};
const TRACK_CLS: Record<StoryTrack, string> = {
  main: 'border-primary/50 bg-primary/10 text-primary',
  side: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  personal: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
  free: 'border-gray-500/40 bg-gray-500/10 text-gray-300',
};

const inputCls = 'w-full px-2 py-1.5 rounded-lg bg-black/20 border border-border-dark text-sm dark:text-text-dark light:text-text-light focus:border-primary outline-none';
const btnCls = 'flex items-center gap-1 px-2 py-1 rounded-lg text-xs border border-border-dark hover:border-primary/60 hover:text-primary transition-colors';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function readWorld() {
  const t = gameTimeStore.get();
  const date = calendarStore.getDateInfo();
  return {
    hour: t.hour,
    minute: t.minute,
    dateText: date.isFestival && date.festivalName
      ? `${date.month} 月 ${date.festivalName}`
      : `${date.month} 月 ${date.day} 日`,
    timeOfDay: getTimeOfDay(t.hour, t.minute),
  };
}

export default function StoryNowBar({ arcs, onOpenScene }: Props) {
  const [now, setNow] = useState<StoryNow>(() => storyNowStore.get());
  const [world, setWorld] = useState(() => readWorld());
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    setNow(storyNowStore.get());
    const unsubNow = storyNowStore.subscribe(() => setNow(storyNowStore.get()));
    const unsubTime = gameTimeStore.subscribe(() => setWorld(readWorld()));
    const unsubCal = calendarStore.subscribe(() => setWorld(readWorld()));
    return () => {
      unsubNow();
      unsubTime();
      unsubCal();
    };
  }, []);

  const linkedArc = useMemo(() => arcs.find(a => a.id === now.arcId) ?? null, [arcs, now.arcId]);
  const linkedScene = useMemo(
    () => (linkedArc ? findScene(linkedArc, now.sceneId ?? '') : null),
    [linkedArc, now.sceneId]
  );
  const progress = useMemo(
    () => (linkedArc && now.sceneId ? sceneNodeProgress(linkedArc, now.sceneId) : null),
    [linkedArc, now.sceneId]
  );

  const nodeText = (() => {
    if (now.track === 'free') return now.label || '未定节点';
    const arcText = linkedArc?.title ?? (now.track === 'main' ? '主线未定位' : '未关联剧情线');
    if (progress) return `${arcText} · ${progress.chapterTitle} · ${progress.sceneTitle}（${progress.index}/${progress.total}）`;
    return `${arcText}${now.label ? ` · ${now.label}` : ''}`;
  })();

  function advanceMinutes(minutes: number) {
    const cal = calendarStore.get();
    const t = gameTimeStore.get();
    if (cal.linkedToClock) {
      // 日历已挂钩时钟：时间存储自身处理跨天
      gameTimeStore.addMinutes(minutes);
      return;
    }
    const total = t.hour * 60 + t.minute + minutes;
    const dayDelta = Math.floor(total / 1440);
    const rem = ((total % 1440) + 1440) % 1440;
    gameTimeStore.set(Math.floor(rem / 60), rem % 60);
    if (dayDelta !== 0) calendarStore.addDays(dayDelta);
  }

  return (
    <div className="rounded-xl border border-border-dark bg-bg-dark/40 p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-primary">
          <Clock className="w-4 h-4" /> 现在
        </span>
        <span className="text-sm font-semibold dark:text-text-dark light:text-text-light">
          {world.dateText} · {pad(world.hour)}:{pad(world.minute)} <span className="text-xs text-gray-400">（{world.timeOfDay}）</span>
        </span>
        {now.sessionNo !== undefined && (
          <span className="text-[11px] text-gray-400">第 {now.sessionNo} 场</span>
        )}
        <span className="flex items-center gap-1 text-xs text-gray-400">
          <MapPin className="w-3.5 h-3.5" />
          {now.location.name || '地点未定'}
          {now.location.region ? ` · ${now.location.region}` : ''}
        </span>
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${TRACK_CLS[now.track]}`}>
          <Route className="w-3 h-3" /> {TRACK_LABEL[now.track]}
        </span>
        <span className="flex min-w-0 items-center gap-1 text-xs text-gray-300">
          <Target className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{nodeText}</span>
        </span>
        <div className="ml-auto flex items-center gap-1">
          {linkedArc && linkedScene && (
            <button className={btnCls} onClick={() => onOpenScene(linkedArc.id, linkedScene.id)}>
              打开场景 <ChevronRight className="w-3 h-3" />
            </button>
          )}
          <button className={btnCls} onClick={() => setEditing(true)}>
            <Edit3 className="w-3.5 h-3.5" /> 编辑
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-border-dark/70 pt-2">
        <span className="text-[11px] text-gray-500">时间推进</span>
        <button className={btnCls} onClick={() => advanceMinutes(10)}><Plus className="w-3 h-3" /> 10 分钟</button>
        <button className={btnCls} onClick={() => advanceMinutes(60)}><Plus className="w-3 h-3" /> 1 小时</button>
        <button className={btnCls} onClick={() => advanceMinutes(60)}>短休 +1 时</button>
        <button className={btnCls} onClick={() => advanceMinutes(480)}>长休 +8 时</button>
        <span className="ml-auto text-[11px] text-gray-500">时间以游戏时钟为准，同步到全站</span>
      </div>

      {editing && (
        <NowEditor
          arcs={arcs}
          now={now}
          onClose={() => setEditing(false)}
          onSave={patch => {
            storyNowStore.update(patch);
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

interface EditorProps {
  arcs: StoryArc[];
  now: StoryNow;
  onClose: () => void;
  onSave: (patch: Partial<StoryNow>) => void;
}

function NowEditor({ arcs, now, onClose, onSave }: EditorProps) {
  const [track, setTrack] = useState<StoryTrack>(now.track);
  const [label, setLabel] = useState(now.label);
  const [arcId, setArcId] = useState(now.arcId ?? '');
  const [sceneId, setSceneId] = useState(now.sceneId ?? '');
  const [locationName, setLocationName] = useState(now.location.name);
  const [locationRegion, setLocationRegion] = useState(now.location.region ?? '');
  const [sessionNo, setSessionNo] = useState(now.sessionNo === undefined ? '' : String(now.sessionNo));

  const selectedArc = arcs.find(a => a.id === arcId) ?? null;
  const sceneOptions = useMemo(
    () => (selectedArc ? selectedArc.chapters.flatMap(ch => ch.scenes.map(sc => ({ chapter: ch.title, scene: sc }))) : []),
    [selectedArc]
  );

  function chooseScene(id: string) {
    setSceneId(id);
    if (!selectedArc) return;
    const scene = findScene(selectedArc, id);
    if (!scene) return;
    setTrack(selectedArc.kind);
    setLabel(scene.title);
    if (scene.location.name) {
      setLocationName(scene.location.name);
      setLocationRegion(scene.location.region ?? '');
    }
    if (scene.time.sessionNo !== undefined) setSessionNo(String(scene.time.sessionNo));
  }

  function handleSave() {
    const parsedSession = sessionNo.trim() === '' ? undefined : Math.max(0, Math.round(Number(sessionNo)));
    onSave({
      track,
      label: label.trim(),
      arcId: arcId || undefined,
      sceneId: sceneId || undefined,
      location: {
        name: locationName.trim(),
        ...(locationRegion.trim() ? { region: locationRegion.trim() } : {}),
      },
      sessionNo: parsedSession !== undefined && Number.isFinite(parsedSession) ? parsedSession : undefined,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-lg space-y-3 rounded-xl border border-border-dark bg-bg-dark p-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold dark:text-text-dark light:text-text-light">编辑「现在」</h3>
          <button onClick={onClose}><X className="w-4 h-4 text-gray-400" /></button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs text-gray-400 mb-1">叙事轨道</label>
            <select className={inputCls} value={track} onChange={e => setTrack(e.target.value as StoryTrack)}>
              {Object.entries(TRACK_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">场次</label>
            <input type="number" min={0} className={inputCls} value={sessionNo} onChange={e => setSessionNo(e.target.value)} placeholder="可选" />
          </div>
        </div>

        <div>
          <label className="block text-xs text-gray-400 mb-1">当前节点</label>
          <input className={inputCls} value={label} onChange={e => setLabel(e.target.value)} placeholder="例如：夜探灰港仓库" />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs text-gray-400 mb-1">关联剧情线</label>
            <select
              className={inputCls}
              value={arcId}
              onChange={e => { setArcId(e.target.value); setSceneId(''); }}
            >
              <option value="">不关联</option>
              {arcs.map(a => <option key={a.id} value={a.id}>{a.title}（{TRACK_LABEL[a.kind]}）</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">主线节点场景</label>
            <select className={inputCls} value={sceneId} onChange={e => chooseScene(e.target.value)} disabled={!selectedArc}>
              <option value="">不关联场景</option>
              {sceneOptions.map(({ chapter, scene }) => (
                <option key={scene.id} value={scene.id}>{chapter} / {scene.title}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs text-gray-400 mb-1">地点</label>
            <input className={inputCls} value={locationName} onChange={e => setLocationName(e.target.value)} placeholder="例如：灰港下城区" />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">区域</label>
            <input className={inputCls} value={locationRegion} onChange={e => setLocationRegion(e.target.value)} placeholder="可选" />
          </div>
        </div>

        <p className="text-[11px] text-gray-500">选择场景会带入该场景的名称、地点与场次；时间在顶部按行动推进，不在此处预设。</p>

        <div className="flex justify-end gap-2">
          <button className={btnCls} onClick={onClose}>取消</button>
          <button className={btnCls} onClick={handleSave}>保存现在</button>
        </div>
      </div>
    </div>
  );
}
