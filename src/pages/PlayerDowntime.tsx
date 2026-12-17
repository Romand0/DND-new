// 玩家休整期入口页：投影当前休整场景公开子集，声明计划并跟踪进度。
// 数据通道：/api/story/downtime-portal（GET /api/story 对玩家返回空，此处为玩家侧唯一剧情数据源）。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BedDouble, Clock, Hammer, HeartPulse, GraduationCap, ScrollText, Wrench } from 'lucide-react';
import PlanCard from '@/components/downtime/PlanCard';
import DeclareDialog from '@/components/downtime/DeclareDialog';
import RecuperateEffectDialog from '@/components/downtime/RecuperateEffectDialog';
import { fetchDowntimePortal, type DowntimePortalProjection } from '@/lib/downtimePortalApi';
import { fetchMyCharacters } from '@/lib/api';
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
  const [declaring, setDeclaring] = useState<string | null>(null);
  const [recuperating, setRecuperating] = useState<string | null>(null);
  const [flash, setFlash] = useState('');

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
    showFlash(msg);
    await refresh();
  }

  function openDeclare(activityId: string) {
    if (myCharacters.length === 0) {
      showFlash('当前账号未绑定角色卡，无法声明休整计划');
      return;
    }
    setDeclaring(activityId);
  }

  if (loading && !data) {
    return <div className="text-sm dark:text-gray-400 light:text-text-light-muted">加载休整期…</div>;
  }

  if (!data) {
    return <div className="text-sm text-red-500">{error || '休整期数据不可用'}</div>;
  }

  if (!data.portalOpen) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <h1 className="text-xl font-bold dark:text-text-dark light:text-text-light flex items-center gap-2">
          <BedDouble className="w-5 h-5 text-primary" /> 休整期
        </h1>
        <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-8 text-center space-y-2">
          <BedDouble className="w-10 h-10 mx-auto text-gray-400" />
          <p className="text-sm dark:text-gray-400 light:text-text-light-muted">
            {data.scene
              ? '当前休整场景的入口未开放，等待 DM 开放后即可声明计划'
              : '当前没有进行中的休整场景，DM 开放后此处会显示可声明的活动'}
          </p>
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
      </div>
    );
  }

  const scene = data.scene!;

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

      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3">
        <div className="text-sm font-semibold dark:text-text-dark light:text-text-light">{scene.title || '休整场景'}</div>
        <div className="text-xs dark:text-gray-400 light:text-text-light-muted flex items-center gap-3 mt-1">
          {scene.locationName && <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{scene.locationName}</span>}
          <span>休整期共 {scene.days} 天</span>
        </div>
      </div>

      {flash && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600">{flash}</div>
      )}
      {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">{error}</div>}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-primary">可声明的活动</h2>
        {data.activities.length === 0 && (
          <p className="text-xs dark:text-gray-400 light:text-text-light-muted">DM 尚未预置活动</p>
        )}
        {data.activities.map(act => {
          const Icon = KIND_ICON[act.kind] ?? Hammer;
          const occupied = occupyingCharacterIds.size > 0;
          return (
            <div key={act.id} className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 flex items-center gap-3">
              <Icon className="w-4 h-4 text-primary shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium dark:text-text-dark light:text-text-light">
                  {act.label}
                  <span className="ml-2 text-[10px] rounded-full bg-primary/10 text-primary px-1.5 py-0.5">{KIND_LABEL[act.kind]}</span>
                </div>
                <div className="text-xs dark:text-gray-400 light:text-text-light-muted mt-0.5">
                  {act.targetText && <span>目标：{act.targetText} · </span>}
                  需 {act.costDays} 个工日{act.dailyCostGp > 0 ? ` · 每日 ${act.dailyCostGp} gp` : ''}
                  {act.kind === 'recuperation' && act.checkKind ? ` · 每 3 工日 ${act.checkKind} 检定${act.dc ? ` DC${act.dc}` : ''}` : ''}
                </div>
              </div>
              <button
                onClick={() => openDeclare(act.id)}
                className="shrink-0 text-xs px-3 py-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
              >
                声明
              </button>
              {occupied && (
                <span className="shrink-0 text-[10px] text-amber-500">已有计划占用</span>
              )}
            </div>
          );
        })}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-primary">我的计划</h2>
        {data.plans.length === 0 && (
          <p className="text-xs dark:text-gray-400 light:text-text-light-muted">尚未声明任何休整计划</p>
        )}
        {data.plans.map(p => (
          <PlanCard
            key={`${p.characterId}-${p.activityId}-${p.declaredAt}`}
            plan={p}
            onChooseRecuperateEffect={() => setRecuperating(p.characterId)}
          />
        ))}
      </section>

      {data.planHistory.length > 0 && (
        <details className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3">
          <summary className="text-xs dark:text-gray-400 light:text-text-light-muted cursor-pointer">历史计划（{data.planHistory.length}）</summary>
          <div className="mt-2 space-y-1">
            {data.planHistory.map(p => (
              <div key={`${p.characterId}-${p.declaredAt}`} className="text-xs dark:text-gray-400 light:text-text-light-muted">
                {p.characterName} · {p.targetText} · 已累计 {p.progressWorkdays}/{p.workdayCost} 工日 ·
                {p.status === 'completed' ? ' 已完成' : ' 已撤回'}
              </div>
            ))}
          </div>
        </details>
      )}

      {declaring && (
        <DeclareDialog
          activity={data.activities.find(a => a.id === declaring)!}
          characters={myCharacters}
          onClose={() => setDeclaring(null)}
          onDeclared={handleDeclared}
        />
      )}

      {recuperating && (
        <RecuperateEffectDialog
          characterId={recuperating}
          onClose={() => setRecuperating(null)}
          onDone={async name => {
            setRecuperating(null);
            showFlash(`已终止「${name}」，该状态不再妨碍生命恢复`);
            await refresh();
          }}
        />
      )}
    </div>
  );
}
