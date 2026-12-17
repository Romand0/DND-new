// DM 圆桌休整期面板：聚合当前休整场景的全部 DM 操作——入口开关、活动投送、
// 计划进度总览、推进天结算、关闭入口裁定。配置明细仍在剧情工作台 SceneEditor（此处提供快捷入口）。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightCircle, BedDouble, ClipboardList, Plus, RefreshCw } from 'lucide-react';
import type { StoryArc, StoryDowntimeActivity, StoryScene } from '@/types/story';
import storyNowStore from '@/data/storyNowStore';
import storyStore from '@/data/storyStore';
import gameTimeStore from '@/data/gameTimeStore';
import { characterStore } from '@/data/characterStore';
import { advanceGameMinutes } from '@/data/restService';
import { settlePlanDay } from '@/data/downtimeSettlement';
import { applyDowntimeAdvance } from '@/lib/downtimeSettlementApply';
import { dispatchDowntimeActivity } from '@/lib/storyDispatch';
import { findArcOfScene, findScene } from '@/lib/storyModel';
import PlanCard from '@/components/downtime/PlanCard';
import DowntimeCloseDialog, { type CloseRulingInput } from '@/components/downtime/DowntimeCloseDialog';

const KIND_LABEL: Record<string, string> = {
  crafting: '手作',
  profession: '专业实践',
  recuperation: '休养',
  training: '训练',
  scrollScribing: '抄卷轴',
};

export default function DowntimePanel() {
  const [tick, setTick] = useState(0);
  const [arcs, setArcs] = useState<StoryArc[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [days, setDays] = useState(1);
  const [closeRulings, setCloseRulings] = useState<CloseRulingInput[] | null>(null);

  const refresh = useCallback(async () => {
    await storyStore.pull().catch(() => undefined);
    setArcs(storyStore.getAll());
    setTick(t => t + 1);
  }, []);

  useEffect(() => {
    void refresh();
    const unsubNow = storyNowStore.subscribe(() => setTick(t => t + 1));
    const unsubTime = gameTimeStore.subscribe(() => setTick(t => t + 1));
    const unsubArcs = storyStore.subscribe(() => setArcs(storyStore.getAll()));
    // characterStore 无订阅机制：角色名展示靠 tick 重渲染时重读
    const charTimer = setInterval(() => setTick(t => t + 1), 5000);
    return () => { unsubNow(); unsubTime(); unsubArcs(); clearInterval(charTimer); };
  }, [refresh]);

  const now = useMemo(() => storyNowStore.get(), [tick]);
  const resolved = useMemo(() => {
    const sceneId = now.sceneId ?? '';
    const arc = findArcOfScene(arcs, sceneId);
    const scene = findScene(arc, sceneId);
    return { arc, scene };
  }, [arcs, now]);
  const { arc, scene } = resolved;
  const isDowntime = scene?.sceneType === 'downtime';
  const dt = isDowntime ? scene!.downtimeInfo ?? {} : {};
  const characters = useMemo(() => characterStore.getAll(), [tick]);

  function flash(msg: string) {
    setNotice(msg);
    setError('');
    setTimeout(() => setNotice(''), 5000);
  }

  /** 活动投送：复用投送桥，成功后回填 taskMessageIds 并保存剧情弧 */
  async function handleDispatch(activityId: string) {
    if (!arc || !scene) return;
    const activities = scene.downtimeInfo?.activities ?? [];
    const activity = activities.find(a => a.id === activityId);
    if (!activity) return;
    setBusy(true);
    setError('');
    try {
      const result = await dispatchDowntimeActivity(scene, activity);
      if (result.skipped) {
        flash('该活动已派发过，跳过重复投送');
        return;
      }
      if (result.dispatched.length > 0) {
        const newIds = result.dispatched.map(d => d.messageId);
        const nextScene: StoryScene = {
          ...scene,
          downtimeInfo: {
            ...scene.downtimeInfo,
            activities: activities.map(a =>
              a.id === activityId ? { ...a, taskMessageIds: [...(a.taskMessageIds ?? []), ...newIds] } : a,
            ),
          },
        };
        await storyStore.saveArc({ ...arc, chapters: arc.chapters.map(ch => ({ ...ch, scenes: ch.scenes.map(s => (s.id === scene.id ? nextScene : s)) })) });
        flash(`已派发 ${result.dispatched.length} 条休整任务`);
      }
      if (result.failed.length > 0) {
        setError(`${result.failed.length} 个角色派发失败（可能未绑定账号），可解除绑定后重试`);
      }
    } catch (e: any) {
      setError(e?.message || '派发失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  /** 入口开关：开启直接落库；关闭时若有 active 计划先弹裁定 */
  async function togglePortal(open: boolean) {
    if (!arc || !scene) return;
    const dtNow = scene.downtimeInfo ?? {};
    if (open) {
      setBusy(true);
      try {
        await storyStore.saveArc({
          ...arc,
          chapters: arc.chapters.map(ch => ({
            ...ch,
            scenes: ch.scenes.map(s => (s.id === scene.id ? { ...s, downtimeInfo: { ...dtNow, portalOpen: true } } : s)),
          })),
        });
        flash('休整期入口已开放，玩家可在「休整期」页声明计划');
      } catch (e: any) {
        setError(e?.message || '保存失败，请重试');
      } finally {
        setBusy(false);
      }
      return;
    }
    const activePlans = Object.entries(dtNow.isolations ?? {})
      .filter(([, s]) => s.plan?.status === 'active')
      .map(([cid, s]) => ({
        characterId: cid,
        characterName: characters.find(c => c.id === cid)?.name ?? cid,
        plan: s.plan!,
        entries: s.entries ?? [],
        currentDay: Math.max(1, s.timerDays ?? 1),
      }));
    if (activePlans.length > 0) {
      setCloseRulings(activePlans);
      return;
    }
    setBusy(true);
    try {
      await storyStore.saveArc({
        ...arc,
        chapters: arc.chapters.map(ch => ({
          ...ch,
          scenes: ch.scenes.map(s => (s.id === scene.id ? { ...s, downtimeInfo: { ...dtNow, portalOpen: false } } : s)),
        })),
      });
      flash('休整期入口已关闭');
    } catch (e: any) {
      setError(e?.message || '保存失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  /** 关闭裁定确认：计入的角色结算当日 → 全部计划撤回 + 释放隔离 + 关闭入口 */
  async function resolveCloseRulings(decisions: Record<string, boolean>) {
    if (!arc || !scene) return;
    const rulings = closeRulings ?? [];
    const dtNow = scene.downtimeInfo ?? {};
    const nextIsolations = { ...(dtNow.isolations ?? {}) };
    const notes: string[] = [];
    for (const ruling of rulings) {
      const state = nextIsolations[ruling.characterId];
      const plan = state?.plan;
      if (!plan) continue;
      const counted = decisions[ruling.characterId] === true;
      // 与 DowntimeCloseDialog 同口径的当日资格判定
      const dayMinutes = (state.entries ?? []).filter(e => e.downtimeDay === ruling.currentDay).reduce((s, e) => s + (e.minutes || 0), 0);
      const eligible = dayMinutes <= 960;
      let finalPlan = plan;
      if (counted && eligible) {
        const char = characterStore.get(ruling.characterId);
        const res = settlePlanDay({
          entries: state.entries ?? [],
          day: ruling.currentDay,
          plan,
          characterGp: char?.currency?.gp ?? 0,
        });
        if (char && res.gpSpent > 0) {
          characterStore.update(ruling.characterId, {
            currency: { ...char.currency, gp: Math.max(0, (char.currency?.gp ?? 0) - res.gpSpent) },
          });
        }
        finalPlan = res.plan;
        notes.push(`${ruling.characterName} 计入当日（${finalPlan.progressWorkdays}/${finalPlan.workdayCost}）${res.completed ? ' · 当日完成' : ''}`);
      } else {
        notes.push(`${ruling.characterName} 当日${counted ? '超 16h 无法计入' : '不计入'}（保留 ${plan.progressWorkdays}/${plan.workdayCost}）`);
      }
      nextIsolations[ruling.characterId] = {
        ...state,
        isolated: false,
        plan: undefined,
        planHistory: [...(state.planHistory ?? []), { ...finalPlan, status: 'revoked' as const }],
      };
    }
    setCloseRulings(null);
    setBusy(true);
    try {
      await storyStore.saveArc({
        ...arc,
        chapters: arc.chapters.map(ch => ({
          ...ch,
          scenes: ch.scenes.map(s => (s.id === scene.id ? { ...s, downtimeInfo: { ...dtNow, portalOpen: false, isolations: nextIsolations } } : s)),
        })),
      });
      flash(`关闭裁定完成：\n${notes.join('\n')}`);
    } catch (e: any) {
      setError(e?.message || '保存失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  /** 推进天结算：与剧情工作台 StoryNowBar 同一共享编排 */
  async function handleAdvance(days: number) {
    if (!arc || !scene || scene.sceneType !== 'downtime') return;
    const d = Math.max(1, Math.floor(days));
    setBusy(true);
    setError('');
    try {
      advanceGameMinutes(d * 1440);
      const res = await applyDowntimeAdvance(arc, scene, d);
      flash(
        `休整推进 ${d} 天${res.summaries.length > 0 ? `\n${res.summaries.join('\n')}` : ''}`
        + (res.saved ? '' : '\n（剧情弧版本冲突，进度保存失败，请刷新后核对）')
      );
    } finally {
      setBusy(false);
    }
  }

  if (!scene || !isDowntime) {
    return (
      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-8 text-center space-y-2">
        <BedDouble className="w-10 h-10 mx-auto text-gray-400" />
        <p className="text-sm dark:text-gray-400 light:text-text-light-muted">
          当前帷幕不在休整场景。在剧情工作台把场景类型切到「休整」后，此处聚合该场景的投送与结算操作。
        </p>
      </div>
    );
  }

  const portalOpen = dt.portalOpen === true;
  const activities: StoryDowntimeActivity[] = dt.activities ?? [];
  const isolations = dt.isolations ?? {};
  const planStates = Object.entries(isolations).filter(([, s]) => s.plan);

  return (
    <div className="space-y-3">
      {/* 场景概览 + 入口开关 */}
      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <BedDouble className="w-4 h-4 text-primary" />
          <span className="text-sm font-semibold dark:text-text-dark light:text-text-light">{scene.title || '休整场景'}</span>
          <span className="text-xs dark:text-gray-400 light:text-text-light-muted">休整期 {dt.days ?? 0} 天</span>
          <span
            className={`text-[10px] rounded-full px-1.5 py-0.5 ${
              portalOpen ? 'bg-emerald-500/15 text-emerald-600' : 'bg-gray-500/15 text-gray-400'
            }`}
          >
            {portalOpen ? '入口开放中' : '入口关闭'}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <label className="flex items-center gap-1 text-xs cursor-pointer" title="开放后玩家可在休整期入口声明计划">
              <input type="checkbox" checked={portalOpen} disabled={busy} onChange={e => void togglePortal(e.target.checked)} />
              开放入口
            </label>
            <Link
              to="/notes"
              className="flex items-center gap-1 text-xs text-primary hover:underline"
              title="活动明细（目标/每日支出/检定）在剧情工作台的场景编辑器配置"
            >
              <ClipboardList className="w-3.5 h-3.5" /> 去配置
            </Link>
          </div>
        </div>
        {notice && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-600 whitespace-pre-line">{notice}</div>
        )}
        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-xs text-red-500">{error}</div>
        )}
      </div>

      {/* 活动投送 */}
      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 space-y-2">
        <h4 className="text-xs font-semibold text-primary">活动投送</h4>
        {activities.length === 0 && (
          <p className="text-xs dark:text-gray-400 light:text-text-light-muted">尚未预置活动（「去配置」添加）</p>
        )}
        {activities.map(act => {
          const dispatched = (act.taskMessageIds ?? []).length > 0;
          return (
            <div key={act.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-primary/10 text-primary px-1.5 py-0.5 text-[10px]">{KIND_LABEL[act.kind ?? 'crafting']}</span>
              <span className="dark:text-text-dark light:text-text-light font-medium">{act.label || '（未命名）'}</span>
              {act.targetText && <span className="dark:text-gray-400 light:text-text-light-muted">目标：{act.targetText}</span>}
              <span className="dark:text-gray-400 light:text-text-light-muted">
                {act.costDays} 工日{act.dailyCostGp ? ` · ${act.dailyCostGp} gp/日` : ''}
              </span>
              <span className="dark:text-gray-400 light:text-text-light-muted">
                承担：{(act.assigneeCharacterIds ?? []).map(id => characters.find(c => c.id === id)?.name ?? '?').join('、') || '（未指定）'}
              </span>
              <div className="ml-auto flex items-center gap-1.5">
                {dispatched ? (
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">已派发 {act.taskMessageIds!.length}</span>
                ) : (
                  <button
                    onClick={() => void handleDispatch(act.id)}
                    disabled={busy || (act.assigneeCharacterIds ?? []).length === 0}
                    className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 disabled:opacity-50"
                    title={(act.assigneeCharacterIds ?? []).length === 0 ? '先在配置中指定承担角色' : '按承担角色派发委托任务'}
                  >
                    <ArrowRightCircle className="w-3.5 h-3.5" /> 投送
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 推进天结算 */}
      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 space-y-2">
        <h4 className="text-xs font-semibold text-primary">推进天结算</h4>
        <p className="text-[11px] dark:text-gray-400 light:text-text-light-muted">
          按天推进游戏时钟与全体隔离角色独立计时器，逐日结算计划（非休整 ≤16h 记 1 工日 · 扣每日支出 · 休养每 3 工日解锁效果选择）。
        </p>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            value={days}
            onChange={e => setDays(Math.max(1, Number(e.target.value) || 1))}
            className="w-16 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 px-2 py-1 text-xs dark:text-text-dark light:text-text-light"
          />
          <button
            onClick={() => void handleAdvance(days)}
            disabled={busy}
            className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-primary text-white disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" /> 推进 {days} 天（休整）
          </button>
          <button
            onClick={() => void refresh()}
            disabled={busy}
            className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted hover:border-primary"
            title="拉取云端剧情弧最新状态"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 刷新
          </button>
        </div>
      </div>

      {/* 计划进度总览 */}
      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 space-y-2">
        <h4 className="text-xs font-semibold text-primary">计划进度（{planStates.length}）</h4>
        {planStates.length === 0 && (
          <p className="text-xs dark:text-gray-400 light:text-text-light-muted">暂无角色声明计划</p>
        )}
        {planStates.map(([cid, s]) => (
          <PlanCard
            key={cid}
            plan={{ ...s.plan!, characterName: characters.find(c => c.id === cid)?.name }}
            onChooseRecuperateEffect={undefined}
          />
        ))}
        <p className="text-[10px] dark:text-gray-500 light:text-text-light-muted">
          隔离角色 {Object.entries(isolations).filter(([, s]) => s.isolated).length} 名 · 恢复效果选择入口在玩家端「休整期」页（检定通过后解锁）
        </p>
      </div>

      {closeRulings && (
        <DowntimeCloseDialog
          inputs={closeRulings}
          onClose={() => setCloseRulings(null)}
          onResolve={decisions => void resolveCloseRulings(decisions)}
        />
      )}
    </div>
  );
}
