import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, ChevronRight, Clock, Coins, MapPin, Sparkles, Swords, Target } from 'lucide-react';
import gameTimeStore, { getTimeOfDay } from '@/data/gameTimeStore';
import calendarStore from '@/data/calendarStore';
import storyNowStore from '@/data/storyNowStore';
import storyStore from '@/data/storyStore';
import combatStore from '@/data/combatStore';
import type { CombatRecord } from '@/types/combat';
import type { StoryArc, StoryNow, StoryTrack } from '@/types/story';
import { resolveNow } from '@/lib/storyModel';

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

export default function StoryNowPanel() {
  const [gameTime, setGameTime] = useState({ hour: 8, minute: 0 });
  const [calendarDate, setCalendarDate] = useState('');
  const [now, setNow] = useState<StoryNow>(() => storyNowStore.get());
  const [arcs, setArcs] = useState<StoryArc[]>(() => storyStore.getAll());
  const [combats, setCombats] = useState<CombatRecord[]>(() => combatStore.getAll());

  useEffect(() => {
    const updateTime = () => {
      const t = gameTimeStore.get();
      setGameTime({ hour: t.hour, minute: t.minute });
    };
    const updateCalendar = () => {
      const info = calendarStore.getDateInfo();
      const m = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][info.month - 1];
      setCalendarDate(info.isFestival ? `${m}月·${info.festivalName}` : `${m}月${info.day}日`);
    };
    updateTime();
    updateCalendar();
    setNow(storyNowStore.get());
    setArcs(storyStore.getAll());
    setCombats(combatStore.getAll());
    const unsubTime = gameTimeStore.subscribe(updateTime);
    const unsubCal = calendarStore.subscribe(updateCalendar);
    const unsubNow = storyNowStore.subscribe(() => setNow(storyNowStore.get()));
    const unsubStory = storyStore.subscribe(() => setArcs(storyStore.getAll()));
    const unsubCombat = combatStore.subscribe(() => setCombats(combatStore.getAll()));
    return () => {
      unsubTime();
      unsubCal();
      unsubNow();
      unsubStory();
      unsubCombat();
    };
  }, []);

  const timeStr = `${String(gameTime.hour).padStart(2, '0')}:${String(gameTime.minute).padStart(2, '0')}`;
  const timeOfDay = getTimeOfDay(gameTime.hour, gameTime.minute);

  const resolved = useMemo(() => resolveNow(now, arcs), [now, arcs]);
  const progress = resolved.progress;

  const nodeTitle = (() => {
    if (!resolved.arc || !resolved.scene) return resolved.label || '自由推进';
    if (progress) return `${resolved.arc.title} · ${progress.chapterTitle} · ${progress.sceneTitle}`;
    return `${resolved.arc.title} · ${resolved.scene.title}`;
  })();

  const hasScene = Boolean(resolved.scene);

  const sceneCombat = useMemo(() => {
    const recordId = resolved.scene?.combatRecordId;
    return recordId ? combats.find((r) => r.id === recordId) ?? null : null;
  }, [combats, resolved.scene]);
  const objectives = resolved.scene?.plannedObjectives ?? [];
  const metObjectives = objectives.filter((o) => o.outcome === 'met').length;
  const rewardText = useMemo(() => {
    const reward = resolved.scene?.plannedReward;
    if (!reward) return '';
    const parts: string[] = [];
    const cur = reward.currency;
    if (cur) {
      const money = (['pp', 'gp', 'ep', 'sp', 'cp'] as const)
        .filter((k) => Number(cur[k]) > 0)
        .map((k) => `${cur[k]}${k}`);
      if (money.length) parts.push(money.join('·'));
    }
    if (reward.items?.length) parts.push(`${reward.items.length} 件物品`);
    if (reward.experience) parts.push(`${reward.experience} 经验`);
    return parts.join(' · ');
  }, [resolved.scene]);

  return (
    <section className="rounded-xl border p-4 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] ${TRACK_CLS[resolved.track]}`}>
              {TRACK_LABEL[resolved.track]}
            </span>
            <span className="text-[11px] uppercase tracking-wide text-gray-500">现在</span>
          </div>
          <h2 className="mt-1.5 truncate text-lg font-semibold dark:text-text-dark light:text-text-light">
            {nodeTitle}
          </h2>
          {progress && (
            <p className="mt-0.5 text-xs dark:text-text-dark-muted light:text-text-light-muted">
              场景进度 {progress.index}/{progress.total}
            </p>
          )}
        </div>
        <Link
          to="/story"
          className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/20"
        >
          打开剧情工作台 <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border px-3 py-2 dark:border-border-dark/70 light:border-border-light/70">
          <div className="flex items-center gap-1 text-[11px] text-gray-500">
            <MapPin className="h-3.5 w-3.5" /> 地点
          </div>
          <div className="mt-0.5 truncate text-sm dark:text-text-dark light:text-text-light">
            {resolved.location.name || '地点未定'}
          </div>
          {resolved.location.region && (
            <div className="truncate text-[11px] text-gray-500">{resolved.location.region}</div>
          )}
        </div>
        <div className="rounded-lg border px-3 py-2 dark:border-border-dark/70 light:border-border-light/70">
          <div className="flex items-center gap-1 text-[11px] text-gray-500">
            <Target className="h-3.5 w-3.5" /> 场次
          </div>
          <div className="mt-0.5 truncate text-sm dark:text-text-dark light:text-text-light">
            {resolved.sessionNo !== undefined ? `第 ${resolved.sessionNo} 场` : '未设置'}
          </div>
        </div>
        <Link
          to="/clock"
          className="rounded-lg border px-3 py-2 transition-colors hover:border-primary/50 dark:border-border-dark/70 light:border-border-light/70"
        >
          <div className="flex items-center gap-1 text-[11px] text-gray-500">
            <Clock className="h-3.5 w-3.5" /> 时间
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold dark:text-text-dark light:text-text-light">
            {timeStr}
          </div>
          <div className="truncate text-[11px] text-gray-500">{timeOfDay}</div>
        </Link>
        <Link
          to="/calendar"
          className="rounded-lg border px-3 py-2 transition-colors hover:border-primary/50 dark:border-border-dark/70 light:border-border-light/70"
        >
          <div className="flex items-center gap-1 text-[11px] text-gray-500">
            <Calendar className="h-3.5 w-3.5" /> 日期
          </div>
          <div className="mt-0.5 truncate text-sm dark:text-text-dark light:text-text-light">
            {calendarDate || '—'}
          </div>
          <div className="truncate text-[11px] text-gray-500">哈普托斯历</div>
        </Link>
      </div>

      {hasScene && resolved.scene && (
        <div className="mt-3 border-t pt-3 dark:border-border-dark/70 light:border-border-light/70">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-gray-400">
            <Sparkles className="h-3.5 w-3.5 text-primary" /> 本场景实时内容
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <Link
              to={sceneCombat ? `/combat/${sceneCombat.id}` : '/combat'}
              className="rounded-lg border px-3 py-2 transition-colors hover:border-primary/50 dark:border-border-dark/70 light:border-border-light/70"
            >
              <div className="flex items-center gap-1 text-[11px] text-gray-500"><Swords className="h-3.5 w-3.5" /> 战斗</div>
              <div className="mt-0.5 truncate text-sm dark:text-text-dark light:text-text-light">
                {sceneCombat ? sceneCombat.title : resolved.scene.combatRecordId ? '记录已删除' : '未关联'}
              </div>
              <div className="truncate text-[11px] text-gray-500">
                {sceneCombat ? (sceneCombat.settledAt ? '已结算' : '进行中') : '去战斗记录关联'}
              </div>
            </Link>
            <div className="rounded-lg border px-3 py-2 dark:border-border-dark/70 light:border-border-light/70">
              <div className="flex items-center gap-1 text-[11px] text-gray-500"><Target className="h-3.5 w-3.5" /> 任务</div>
              <div className="mt-0.5 truncate text-sm dark:text-text-dark light:text-text-light">
                {objectives.length > 0 ? `${metObjectives}/${objectives.length} 达成` : '暂无计划目标'}
              </div>
              <div className="truncate text-[11px] text-gray-500">
                {objectives.length > 0
                  ? objectives.slice(0, 3).map((o) => o.title).filter(Boolean).join('、')
                  : '在场景编辑中添加目标'}
              </div>
            </div>
            <Link
              to="/inventory/treasures"
              className="rounded-lg border px-3 py-2 transition-colors hover:border-primary/50 dark:border-border-dark/70 light:border-border-light/70"
            >
              <div className="flex items-center gap-1 text-[11px] text-gray-500"><Coins className="h-3.5 w-3.5" /> 宝藏</div>
              <div className="mt-0.5 truncate text-sm dark:text-text-dark light:text-text-light">
                {rewardText || '暂无计划奖励'}
              </div>
              <div className="truncate text-[11px] text-gray-500">去宝藏库分配</div>
            </Link>
          </div>
          {resolved.scene.settlementSummary && (
            <p className="mt-2 rounded-lg border border-primary/20 bg-primary/5 px-2 py-1 text-[11px] text-primary">
              结算摘要：{resolved.scene.settlementSummary}
            </p>
          )}
        </div>
      )}

      {!hasScene && (
        <p className="mt-3 text-[11px] text-gray-500">
          当前未定位到具体场景，可在剧情工作台把「现在」指向一个场景，即可在此查看其战斗、任务与宝藏。
        </p>
      )}
    </section>
  );
}
