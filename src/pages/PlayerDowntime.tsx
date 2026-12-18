// 玩家休整期入口页：投影休整运行态与活动库公开子集，流程式声明计划并跟踪进度。
// 数据通道：/api/story/downtime-portal（GET /api/story 对玩家返回空，此处为玩家侧唯一剧情数据源）。
// 门禁：本人绑定角色存在 DM 投送的休整期入口邀请；「今日剩余可用时间」用本地游戏时钟实时计算。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BedDouble, Clock, Hammer, HeartPulse, GraduationCap, ScrollText, Wrench } from 'lucide-react';
import PlanCard from '@/components/downtime/PlanCard';
import DowntimeDeclareFlow, { type FlowActivity } from '@/components/downtime/DowntimeDeclareFlow';
import RecuperateEffectDialog from '@/components/downtime/RecuperateEffectDialog';
import { fetchDowntimePortal, type DowntimePortalProjection } from '@/lib/downtimePortalApi';
import { fetchMyCharacters } from '@/lib/api';
import { remainingUsableMinutes, formatHoursMinutes, todayNonDowntimeMinutes } from '@/data/downtimeBudget';
import gameTimeStore from '@/data/gameTimeStore';
import type { Character } from '@/types/character';
import type { DowntimeActivityKind } from '@/types/story';

const KIND_LABEL: Record<DowntimeActivityKind, string> = {
  crafting: '手作',
  profession: '专业实践',
  recuperation: '休养',
  training: '训练',
  scrollScribing: '抄录卷轴',
};

const KIND_ICON: Record<DowntimeActivityKind, typeof Hammer> = {
  crafting: Hammer,
  profession: Wrench,
  recuperation: HeartPulse,
  training: GraduationCap,
  scrollScribing: ScrollText,
};

export default function PlayerDowntime() {
  const [data, setData] = useState<DowntimePortalProjection | null>(null);
  const [myCharacters, setMyCharacters] = useState<Character[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [declaring, setDeclaring] = useState<FlowActivity | null>(null);
  const [historyPlan, setHistoryPlan] = useState<(DowntimePortalProjection['planHistory'][number]) | null>(null);
  const [recuperating, setRecuperating] = useState<string | null>(null);
  const [flash, setFlash] = useState('');
  const [clock, setClock] = useState(() => gameTimeStore.get());

  const refresh = useCallback(async () => {
    try {
      const [proj, mine] = await Promise.all([
        fetchDowntimePortal(),
        fetchMyCharacters().catch(() => ({ characters: [] })),
      ]);
      setData(proj);
      setMyCharacters((mine.characters ?? []) as Character[]);
      setError('');
    } catch (e: any) {
      setError(e?.message || '加载休整期数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 30000);
    return () => clearInterval(t);
  }, [refresh]);

  // 实时剩余可用时间：订阅本地游戏时钟 + 兜底 tick
  useEffect(() => {
    const unsub = gameTimeStore.subscribe(() => setClock(gameTimeStore.get()));
    const timer = setInterval(() => setClock(gameTimeStore.get()), 30000);
    return () => { unsub(); clearInterval(timer); };
  }, []);

  const myInvites = useMemo(() => (data?.my ?? []).filter(m => m.invitation), [data]);
  const invitedCharacterIds = useMemo(() => new Set(myInvites.map(m => m.characterId)), [myInvites]);
  const occupyingCharacterIds = useMemo(() => {
    const ids = new Set<string>();
    (data?.plans ?? []).forEach(p => {
      if (p.status === 'pendingApproval' || p.status === 'active') ids.add(p.characterId);
    });
    return ids;
  }, [data]);

  function showFlash(msg: string) {
    setFlash(msg);
    setTimeout(() => setFlash(''), 4000);
  }

  async function handleDeclared(msg: string) {
    setDeclaring(null);
    setHistoryPlan(null);
    showFlash(msg);
    await refresh();
  }

  function openDeclare(activity: FlowActivity, fromHistory?: typeof historyPlan) {
    if (myCharacters.filter(c => invitedCharacterIds.has(c.id)).length === 0) {
      showFlash('当前账号没有已投送入口的角色卡，等待 DM 投送休整期入口');
      return;
    }
    setHistoryPlan(fromHistory ?? null);
    setDeclaring(activity);
  }

  if (loading && !data) {
    return <div className="text-sm dark:text-gray-400 light:text-text-light-muted">加载休整期…</div>;
  }

  if (!data) {
    return <div className="text-sm text-red-500">{error || '休整期数据不可用'}</div>;
  }

  if (myInvites.length === 0) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <h1 className="text-xl font-bold dark:text-text-dark light:text-text-light flex items-center gap-2">
          <BedDouble className="w-5 h-5 text-primary" /> 休整期
        </h1>
        <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-8 text-center space-y-2">
          <BedDouble className="w-10 h-10 mx-auto text-gray-400" />
          <p className="text-sm dark:text-gray-400 light:text-text-light-muted">
            休整期入口未对你的角色开放。DM 判定角色适合休整后会向你投送入口
          </p>
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold dark:text-text-dark light:text-text-light flex items-center gap-2">
          <BedDouble className="w-5 h-5 text-primary" /> 休整期
        </h1>
        <button
          onClick={() => void refresh()}
          className="text-xs px-2.5 py-1.5 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted hover:border-primary"
        >
          刷新
        </button>
      </div>

      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 space-y-1.5">
        <div className="text-sm font-semibold dark:text-text-dark light:text-text-light">休整期进行中</div>
        {myInvites.map(inv => {
          const iso = inv.isolation;
          const remaining = remainingUsableMinutes(clock.hour, clock.minute, iso ? todayNonDowntimeMinutes(iso) : 0);
          const plan = iso?.plan;
          return (
            <div key={inv.characterId} className="flex flex-wrap items-center gap-2 text-xs dark:text-gray-400 light:text-text-light-muted">
              <span className="font-medium dark:text-text-dark light:text-text-light">{inv.characterName}</span>
              {plan ? (
                <span>第 {(iso?.timerDays ?? 0) + 1} 天 · {plan.targetText} {plan.progressWorkdays}/{plan.workdayCost} 工日</span>
              ) : (
                <span>尚未开始活动，今天可作为第 1 天</span>
              )}
              <span className="ml-auto flex items-center gap-1 text-amber-500" title="在该额度内安排时间不影响当日工日结算">
                <Clock className="w-3 h-3" /> 今日剩余可用 {formatHoursMinutes(remaining)}
              </span>
            </div>
          );
        })}
      </div>

      {flash && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600">{flash}</div>
      )}
      {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">{error}</div>}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-primary">新的活动</h2>
        {data.activities.length === 0 && (
          <p className="text-xs dark:text-gray-400 light:text-text-light-muted">DM 尚未预置活动</p>
        )}
        {data.activities.map(act => {
          const Icon = KIND_ICON[act.kind] ?? Hammer;
          return (
            <div key={act.id} className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 flex items-center gap-3">
              <Icon className="w-4 h-4 text-primary shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium dark:text-text-dark light:text-text-light">
                  {act.label || KIND_LABEL[act.kind]}
                  <span className="ml-1.5 text-[10px] rounded-full bg-primary/10 px-1.5 py-0.5 text-primary">{KIND_LABEL[act.kind]}</span>
                </div>
                <div className="text-xs dark:text-gray-400 light:text-text-light-muted mt-0.5">
                  需 {act.costDays} 个工日{act.dailyCostGp > 0 ? ` · 每日 ${act.dailyCostGp} gp` : ''}
                  {act.checkKind ? ` · 检定 ${act.checkKind}${act.dc ? ` DC${act.dc}` : ''}` : ''}
                </div>
                {act.targetText && (
                  <div className="text-xs dark:text-gray-400 light:text-text-light-muted mt-0.5">目标：{act.targetText}</div>
                )}
              </div>
              <button
                onClick={() => openDeclare(act)}
                className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg bg-primary text-white hover:bg-primary/90"
              >
                {act.kind === 'crafting' ? '申请手作' : '开启活动'}
              </button>
            </div>
          );
        })}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-primary">以前的活动</h2>
        {(data.plans ?? []).filter(p => p.status === 'pendingApproval' || p.status === 'active').length === 0
          && (data.planHistory ?? []).length === 0 && (
          <p className="text-xs dark:text-gray-400 light:text-text-light-muted">暂无历史活动</p>
        )}
        {(data.plans ?? [])
          .filter(p => p.status === 'pendingApproval' || p.status === 'active')
          .map(p => (
            <div key={`${p.characterId}:${p.activityId}`} className="relative">
              <PlanCard
                plan={p}
                onChooseRecuperateEffect={p.kind === 'recuperation' && p.recuperationPending && invitedCharacterIds.has(p.characterId)
                  ? () => setRecuperating(p.characterId)
                  : undefined}
              />
            </div>
          ))}
        {(data.planHistory ?? []).map((p, i) => (
          <div key={`${p.characterId}:${p.activityId}:${i}`} className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium dark:text-text-dark light:text-text-light">
                {p.targetText}
                <span className={`ml-1.5 text-[10px] rounded-full px-1.5 py-0.5 ${p.status === 'completed' ? 'bg-emerald-500/15 text-emerald-600' : 'bg-gray-500/15 text-gray-400'}`}>
                  {p.status === 'completed' ? '已完成' : '已中断'}
                </span>
              </div>
              <div className="text-xs dark:text-gray-400 light:text-text-light-muted mt-0.5">
                {p.characterName} · 进度 {p.progressWorkdays}/{p.workdayCost} 工日
              </div>
            </div>
            {p.status === 'revoked' && p.progressWorkdays > 0 && p.progressWorkdays < p.workdayCost && invitedCharacterIds.has(p.characterId) && (
              <button
                onClick={() => {
                  const act = data.activities.find(a => a.id === p.activityId);
                  if (!act) { showFlash('原活动已下架，可从「新的活动」重新选择'); return; }
                  openDeclare(act, p);
                }}
                className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg border border-primary text-primary hover:bg-primary/10"
              >
                继续此活动
              </button>
            )}
          </div>
        ))}
      </section>

      {declaring && (
        <DowntimeDeclareFlow
          activity={declaring}
          characters={myCharacters.filter(c => invitedCharacterIds.has(c.id))}
          occupyingCharacterIds={occupyingCharacterIds}
          historyPlan={historyPlan ?? undefined}
          onClose={() => { setDeclaring(null); setHistoryPlan(null); }}
          onDeclared={handleDeclared}
        />
      )}

      {recuperating && <RecuperateEffectDialog characterId={recuperating} onClose={() => setRecuperating(null)} onDone={() => { setRecuperating(null); void refresh(); }} />}
    </div>
  );
}
