// 当前帷幕条：DM 在剧情工作台顶部维护「现在」——时间、地点、是否主线、主线节点。
import { useEffect, useMemo, useState } from 'react';
import { Clock, MapPin, Route, Target, Plus, ChevronRight, X, Edit3 } from 'lucide-react';
import type { StoryArc, StoryNow, StoryTrack } from '@/types/story';
import storyNowStore from '@/data/storyNowStore';
import gameTimeStore, { getTimeOfDay } from '@/data/gameTimeStore';
import calendarStore from '@/data/calendarStore';
import { performRest, advanceGameMinutes } from '@/data/restService';
import { applyDowntimeAdvance } from '@/lib/downtimeSettlementApply';
import { findArcOfScene, resolveNow } from '@/lib/storyModel';
import ShortRestDialog from './ShortRestDialog';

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
  free: 'border-gray-500/40 bg-gray-500/10 dark:text-gray-300 light:text-text-light',
};

const inputCls = 'w-full px-2 py-1.5 rounded-lg dark:bg-black/20 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light text-sm dark:text-text-dark light:text-text-light focus:border-primary outline-none';
const btnCls = 'flex items-center gap-1 px-2 py-1 rounded-lg text-xs border dark:border-border-dark light:border-border-light hover:border-primary/60 hover:text-primary transition-colors';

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
  const [shortRestOpen, setShortRestOpen] = useState(false);
  const [downtimeDays, setDowntimeDays] = useState(1);
  const [restSummary, setRestSummary] = useState('');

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

  const resolved = useMemo(() => resolveNow(now, arcs), [now, arcs]);
  const { arc: linkedArc, scene: linkedScene, progress } = resolved;

  const nodeText = (() => {
    if (!linkedArc || !linkedScene) return resolved.label || '自由推进';
    if (progress) return `${linkedArc.title} · ${progress.chapterTitle} · ${progress.sceneTitle}（${progress.index}/${progress.total}）`;
    return `${linkedArc.title} · ${linkedScene.title}`;
  })();

  function handleRest(kind: 'short' | 'long', hitDiceToSpend?: Record<string, number>) {
    const result = performRest(kind, hitDiceToSpend ? { hitDiceToSpend } : undefined);
    const changed = result.characters.filter(c =>
      c.spellSlots.length > 0
      || c.featurePools.length > 0
      || c.exhaustionAfter < c.exhaustionBefore
      || c.hpRestored > 0
      || c.hitDiceRestored > 0
      || c.hitDiceSpent > 0
      || c.statusesEnded.length > 0
    );
    const label = kind === 'long' ? '长休' : '短休';
    const base = changed.length > 0
      ? `${label}完成：${changed.map(c => c.name).join('、')}（+${result.minutesAdvanced} 分钟）`
      : `${label}完成：全团无资源变化（+${result.minutesAdvanced} 分钟）`;
    const hpDetail = result.characters
      .filter(c => c.hitDiceSpent > 0)
      .map(c => `${c.name} 花 ${c.hitDiceSpent} 颗生命骰，生命 +${c.hpRestored}`)
      .join('；');
    setRestSummary(hpDetail ? `${base}\n${hpDetail}` : base);
  }

  /** 休整推进：团队时钟 + 共享编排（隔离角色独立计时器/逐日结算/产出落账，见 downtimeSettlementApply） */
  async function handleAdvanceDowntime(days: number) {
    const d = Math.max(1, Math.floor(days));
    advanceGameMinutes(d * 1440);
    if (!linkedArc || !linkedScene || linkedScene.sceneType !== 'downtime') {
      setRestSummary(`休整推进 ${d} 天（+${d * 1440} 分钟）`);
      return;
    }
    const res = await applyDowntimeAdvance(linkedArc, linkedScene, d);
    const planText = res.summaries.length > 0 ? `\n${res.summaries.join('\n')}` : '';
    setRestSummary(`休整推进 ${d} 天（+${d * 1440} 分钟）${planText}`);
    if (!res.saved) {
      alert('休整结算保存失败（剧情弧版本冲突），请刷新后核对进度');
    }
  }

  return (
    <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-bg-dark/40 light:bg-card-light p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-primary">
          <Clock className="w-4 h-4" /> 现在
        </span>
        <span className="text-sm font-semibold dark:text-text-dark light:text-text-light">
          {world.dateText} · {pad(world.hour)}:{pad(world.minute)} <span className="text-xs dark:text-gray-400 light:text-text-light-muted">（{world.timeOfDay}）</span>
        </span>
        {resolved.sessionNo !== undefined && (
          <span className="text-[11px] dark:text-gray-400 light:text-text-light-muted">第 {resolved.sessionNo} 场</span>
        )}
        <span className="flex items-center gap-1 text-xs dark:text-gray-400 light:text-text-light-muted">
          <MapPin className="w-3.5 h-3.5" />
          {resolved.location.name || '地点未定'}
          {resolved.location.region ? ` · ${resolved.location.region}` : ''}
        </span>
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${TRACK_CLS[resolved.track]}`}>
          <Route className="w-3 h-3" /> {TRACK_LABEL[resolved.track]}
        </span>
        <span className="flex min-w-0 items-center gap-1 text-xs dark:text-gray-300 light:text-text-light">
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

      <div className="flex flex-wrap items-center gap-1.5 border-t dark:border-border-dark/70 light:border-border-light/70 pt-2">
        <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted">时间推进</span>
        <button className={btnCls} onClick={() => advanceGameMinutes(10)}><Plus className="w-3 h-3" /> 10 分钟</button>
        <button className={btnCls} onClick={() => advanceGameMinutes(60)}><Plus className="w-3 h-3" /> 1 小时</button>
        <button className={btnCls} onClick={() => setShortRestOpen(true)} title="全团短休：花费生命骰恢复生命，恢复短休资源并推进 1 小时">短休（全团 +1 时）</button>
        <button className={btnCls} onClick={() => handleRest('long')} title="全团长休：恢复全部资源、生命与生命骰，并推进 8 小时">长休（全团 +8 时）</button>
        {linkedScene?.sceneType === 'downtime' && (
          <>
            <input
              type="number"
              min={1}
              value={downtimeDays}
              onChange={e => setDowntimeDays(Math.max(1, Number(e.target.value) || 1))}
              className="w-16 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 px-2 py-1 text-xs"
            />
            <button className={btnCls} onClick={() => handleAdvanceDowntime(downtimeDays)} title="休整场景：按天数推进游戏时钟">
              推进 {downtimeDays} 天（休整）
            </button>
          </>
        )}
        <span className="ml-auto text-[11px] dark:text-gray-500 light:text-text-light-muted">时间以游戏时钟为准，同步到全站</span>
      </div>

      {restSummary && (
        <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] text-primary">
          <span className="flex-1 whitespace-pre-line">{restSummary}</span>
          <button onClick={() => setRestSummary('')} title="关闭"><X className="w-3 h-3" /></button>
        </div>
      )}

      {shortRestOpen && (
        <ShortRestDialog
          onClose={() => setShortRestOpen(false)}
          onConfirm={spend => {
            setShortRestOpen(false);
            handleRest('short', spend);
          }}
        />
      )}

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
  const [arcId, setArcId] = useState(() => findArcOfScene(arcs, now.sceneId ?? '')?.id ?? '');
  const [sceneId, setSceneId] = useState(now.sceneId ?? '');
  const [freeLabel, setFreeLabel] = useState(now.freeLabel ?? '');

  const selectedArc = useMemo(() => arcs.find(a => a.id === arcId) ?? null, [arcs, arcId]);
  const sceneOptions = useMemo(
    () => (selectedArc ? selectedArc.chapters.flatMap(ch => ch.scenes.map(sc => ({ chapter: ch.title, scene: sc }))) : []),
    [selectedArc]
  );
  const selectedScene = sceneOptions.find(o => o.scene.id === sceneId)?.scene ?? null;

  function handleSave() {
    onSave({
      sceneId: sceneId || undefined,
      freeLabel: sceneId ? undefined : (freeLabel.trim() || undefined),
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 light:bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-lg space-y-3 rounded-xl border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-card-light p-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold dark:text-text-dark light:text-text-light">编辑「现在」</h3>
          <button onClick={onClose}><X className="w-4 h-4 dark:text-gray-400 light:text-text-light-muted" /></button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs dark:text-gray-400 light:text-text-light-muted mb-1">剧情线</label>
            <select
              className={inputCls}
              value={arcId}
              onChange={e => { setArcId(e.target.value); setSceneId(''); }}
            >
              <option value="">自由推进</option>
              {arcs.map(a => <option key={a.id} value={a.id}>{a.title}（{TRACK_LABEL[a.kind]}）</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs dark:text-gray-400 light:text-text-light-muted mb-1">当前场景</label>
            <select className={inputCls} value={sceneId} onChange={e => setSceneId(e.target.value)} disabled={!selectedArc}>
              <option value="">未指定场景</option>
              {sceneOptions.map(({ chapter, scene }) => (
                <option key={scene.id} value={scene.id}>{chapter} / {scene.title}</option>
              ))}
            </select>
          </div>
        </div>

        {selectedScene ? (
          <div className="rounded-lg border dark:border-border-dark light:border-border-light dark:bg-black/10 light:bg-bg-light-2 px-2.5 py-2 text-xs dark:text-gray-400 light:text-text-light-muted">
            <span className="dark:text-gray-500 light:text-text-light-muted">派生自场景：</span>
            <span className="ml-1 dark:text-text-dark light:text-text-light">{selectedScene.title}</span>
            <span className="ml-2">{selectedScene.location.name || '地点未定'}</span>
            {selectedScene.time.sessionNo !== undefined && <span className="ml-2">第 {selectedScene.time.sessionNo} 场</span>}
          </div>
        ) : (
          <div>
            <label className="block text-xs dark:text-gray-400 light:text-text-light-muted mb-1">自由推进标签</label>
            <input className={inputCls} value={freeLabel} onChange={e => setFreeLabel(e.target.value)} placeholder="例如：夜探灰港仓库" />
          </div>
        )}

        <p className="text-[11px] dark:text-gray-500 light:text-text-light-muted">「现在」指向场景后，标题、地点、场次与轨道均由场景派生；未选场景即为自由推进。时间在顶部按行动推进，不在此处预设。</p>

        <div className="flex justify-end gap-2">
          <button className={btnCls} onClick={onClose}>取消</button>
          <button className={btnCls} onClick={handleSave}>保存现在</button>
        </div>
      </div>
    </div>
  );
}
