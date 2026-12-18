// DM 圆桌休整期面板：活动库（独立于场景）+ 按角色休整入口管理。
// 活动库：增删改活动、按承担角色投送/收回任务。入口：按角色投送/收回邀请，收回即提前结算（settlePlanDay 判定当日是否计入进度）。
// 午夜自动结算由 advanceGameMinutes 触发（restService），本面板不再提供手动推进。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightCircle, BedDouble, Plus, RefreshCw, Trash2, Undo2, X } from 'lucide-react';
import type { CharacterDowntimeState, DowntimeActivity, DowntimeActivityKind } from '@/types/story';
import downtimeActivityStore from '@/data/downtimeActivityStore';
import downtimeRuntimeStore from '@/data/downtimeRuntimeStore';
import { settleCharacterEarly } from '@/lib/downtimeSettlementApply';
import { pushDowntimeNotices } from '@/lib/downtimePortalApi';
import { dispatchDowntimeActivity, recallDowntimeActivity } from '@/lib/storyDispatch';
import { characterStore } from '@/data/characterStore';
import { equipmentStore } from '@/data/equipmentStore';
import PlanCard from '@/components/downtime/PlanCard';

const KIND_LABEL: Record<DowntimeActivityKind, string> = {
  crafting: '手作',
  profession: '专业实践',
  recuperation: '休养',
  training: '训练',
  scrollScribing: '抄卷轴',
};

const KIND_ORDER: DowntimeActivityKind[] = ['crafting', 'profession', 'recuperation', 'training', 'scrollScribing'];

const inputCls = 'w-full px-2 py-1 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 text-xs dark:text-text-dark light:text-text-light focus:border-primary outline-none';
const labelCls = 'block text-[10px] dark:text-gray-400 light:text-text-light-muted mb-0.5';

export default function DowntimePanel() {
  const [activities, setActivities] = useState<DowntimeActivity[]>([]);
  const [runtime, setRuntime] = useState(() => downtimeRuntimeStore.get());
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const refresh = useCallback(() => {
    setActivities(downtimeActivityStore.getAll());
    setRuntime(downtimeRuntimeStore.get());
    setTick(t => t + 1);
  }, []);

  useEffect(() => {
    refresh();
    const unsubAct = downtimeActivityStore.subscribe(() => {
      setActivities(downtimeActivityStore.getAll());
      setTick(t => t + 1);
    });
    const unsubRuntime = downtimeRuntimeStore.subscribe(() => {
      setRuntime(downtimeRuntimeStore.get());
      setTick(t => t + 1);
    });
    // characterStore / equipmentStore 无订阅：靠定时 tick 重渲染时重读
    const charTimer = setInterval(() => setTick(t => t + 1), 5000);
    return () => { unsubAct(); unsubRuntime(); clearInterval(charTimer); };
  }, [refresh]);

  const characters = useMemo(() => characterStore.getAll(), [tick]);
  const characterName = useCallback(
    (id: string) => characters.find(c => c.id === id)?.name ?? '?',
    [characters],
  );
  const isolations = runtime.isolations ?? {};
  const invitations = runtime.invitations ?? {};
  const dispatches = runtime.dispatches ?? {};
  const planStates = useMemo(
    () => Object.entries(isolations).filter(([, s]) => s.plan),
    [isolations],
  );

  function flash(msg: string) {
    setNotice(msg);
    setError('');
    setTimeout(() => setNotice(''), 5000);
  }

  function addActivity(kind: DowntimeActivityKind) {
    const created = downtimeActivityStore.create({ kind, label: '', costDays: 1 });
    setActivities(downtimeActivityStore.getAll());
    setTick(t => t + 1);
    return created;
  }

  function updateActivity(id: string, patch: Partial<Omit<DowntimeActivity, 'id' | 'createdAt'>>) {
    downtimeActivityStore.update(id, patch);
    setActivities(downtimeActivityStore.getAll());
  }

  function removeActivity(id: string) {
    if (!window.confirm('删除该休整活动？已投送的任务不会被自动收回。')) return;
    downtimeActivityStore.delete(id);
    setActivities(downtimeActivityStore.getAll());
  }

  function toggleAssignee(act: DowntimeActivity, characterId: string) {
    const has = act.assigneeCharacterIds.includes(characterId);
    updateActivity(act.id, {
      assigneeCharacterIds: has
        ? act.assigneeCharacterIds.filter(x => x !== characterId)
        : [...act.assigneeCharacterIds, characterId],
    });
  }

  async function handleDispatch(act: DowntimeActivity) {
    setBusy(true);
    setError('');
    try {
      const result = await dispatchDowntimeActivity(act);
      if (result.dispatched.length > 0) {
        flash(`「${act.label || '未命名活动'}」已派发 ${result.dispatched.length} 条休整任务`);
      }
      if (result.failed.length > 0) {
        setError(`${result.failed.length} 个角色派发失败（可能未绑定账号），可调整承担角色后重试`);
      }
      setRuntime(downtimeRuntimeStore.get());
    } catch (e: any) {
      setError(e?.message || '派发失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecall(act: DowntimeActivity) {
    setBusy(true);
    setError('');
    try {
      const result = await recallDowntimeActivity(act.id);
      if (result.cancelled.length > 0) {
        flash(`「${act.label || '未命名活动'}」已收回 ${result.cancelled.length} 条任务，可重新投送`);
      } else if (result.failed.length === 0) {
        flash('没有可收回的待处理任务，投送记录已清除');
      }
      if (result.failed.length > 0) {
        setError(`${result.failed.length} 条任务无法撤回（可能已被处理），已保留投送记录供核对`);
      }
      setRuntime(downtimeRuntimeStore.get());
    } catch (e: any) {
      setError(e?.message || '收回失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  /** 按角色投送休整期入口：写邀请 + 通知该角色绑定账号 */
  async function handleInvite(characterId: string) {
    setBusy(true);
    setError('');
    try {
      downtimeRuntimeStore.setInvitation(characterId, { characterId, dispatchedAt: Date.now() });
      try {
        await pushDowntimeNotices({
          notices: [{
            characterId,
            eventType: 'downtime_assigned',
            summary: `休整期入口已投送：${characterName(characterId)} 可在圆桌桌面进入休整期`,
            link: '/player/table',
          }],
        });
      } catch { /* 通知失败不阻断投送 */ }
      setRuntime(downtimeRuntimeStore.get());
      flash(`休整期入口已投送给 ${characterName(characterId)}`);
    } finally {
      setBusy(false);
    }
  }

  /** 收回入口：有进行中计划时先提前结算当日（计入与否由引擎判定），随后撤回计划、释放隔离并通知 */
  async function handleUninvite(characterId: string) {
    setBusy(true);
    setError('');
    try {
      const res = await settleCharacterEarly(characterId);
      setRuntime(downtimeRuntimeStore.get());
      flash(`已收回 ${characterName(characterId)} 的休整期入口${res.summaries.length > 0 ? `\n${res.summaries.join('\n')}` : ''}`);
    } catch (e: any) {
      setError(e?.message || '收回失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* 按角色休整入口 */}
      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 space-y-2">
        <div className="flex items-center gap-2">
          <BedDouble className="w-4 h-4 text-primary" />
          <span className="text-sm font-semibold dark:text-text-dark light:text-text-light">休整期入口（按角色投送）</span>
          <button
            onClick={() => refresh()}
            disabled={busy}
            className="ml-auto flex items-center gap-1 text-xs px-2 py-1 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted hover:border-primary"
            title="刷新活动库与运行态"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 刷新
          </button>
        </div>
        <p className="text-[11px] dark:text-gray-400 light:text-text-light-muted">
          判定角色适合休整后投送入口；玩家桌面出现休整期界面。收回入口时立即结算当日（非休整 ≤16h 且不欠费记 1 工日）并撤回计划、释放隔离。每日结算由 DM 推进游戏时钟跨午夜自动触发。
        </p>
        {notice && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-600 whitespace-pre-line">{notice}</div>
        )}
        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-xs text-red-500">{error}</div>
        )}
        <div className="space-y-1.5">
          {characters.length === 0 && (
            <p className="text-xs text-gray-500">当前团组暂无角色</p>
          )}
          {characters.map(c => {
            const invited = Boolean(invitations[c.id]);
            const state: CharacterDowntimeState | undefined = isolations[c.id];
            const plan = state?.plan;
            const occupied = plan?.status === 'pendingApproval' || plan?.status === 'active';
            return (
              <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg border dark:border-border-dark light:border-border-light px-2 py-1.5">
                <span className="text-xs font-medium dark:text-text-dark light:text-text-light">{c.name}</span>
                {invited && (
                  <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-600">入口已投送</span>
                )}
                {occupied ? (
                  <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
                    {plan!.status === 'active' ? '活动进行中' : '待审批'}
                    （{plan!.progressWorkdays}/{plan!.workdayCost} 工日 · 第 {(state?.timerDays ?? 0) + 1} 天）
                  </span>
                ) : state?.planHistory?.length ? (
                  <span className="text-[10px] dark:text-gray-500 light:text-text-light-muted">历史 {state.planHistory.length} 段</span>
                ) : null}
                <div className="ml-auto flex items-center gap-1.5">
                  {invited ? (
                    <button
                      onClick={() => void handleUninvite(c.id)}
                      disabled={busy}
                      className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg border dark:border-border-dark light:border-border-light disabled:opacity-50"
                      title="收回入口并提前结算当日"
                    >
                      <Undo2 className="w-3.5 h-3.5" /> 收回入口
                    </button>
                  ) : (
                    <button
                      onClick={() => void handleInvite(c.id)}
                      disabled={busy}
                      className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 disabled:opacity-50"
                      title="向该角色投送休整期入口"
                    >
                      <ArrowRightCircle className="w-3.5 h-3.5" /> 投送入口
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 活动库 */}
      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <h4 className="text-xs font-semibold text-primary mr-auto">休整活动库（{activities.length}）</h4>
          {KIND_ORDER.map(kind => (
            <button
              key={kind}
              onClick={() => addActivity(kind)}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs border dark:border-border-dark light:border-border-light hover:border-primary/60 hover:text-primary"
            >
              <Plus className="w-3 h-3" /> {KIND_LABEL[kind]}
            </button>
          ))}
        </div>
        {activities.length === 0 && (
          <p className="text-xs dark:text-gray-400 light:text-text-light-muted">尚未添加休整活动，用上方快捷按钮新建</p>
        )}
        {activities.map(act => {
          const record = dispatches[act.id];
          const dispatchedIds = record?.messageIds ?? [];
          return (
            <div key={act.id} className="rounded-lg border dark:border-border-dark light:border-border-light p-2 space-y-2">
              <div className="flex items-center gap-2">
                <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">
                  {KIND_LABEL[act.kind] ?? '活动'}
                </span>
                <input
                  className={inputCls}
                  placeholder="活动（制作 / 训练 / 研究 / 社交…）"
                  value={act.label}
                  onChange={e => updateActivity(act.id, { label: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className={labelCls}>占用天数</label>
                  <input
                    type="number"
                    min={0}
                    className={inputCls}
                    value={act.costDays}
                    onChange={e => updateActivity(act.id, { costDays: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </div>
                <div>
                  <label className={labelCls}>每日支出 gp</label>
                  <input
                    type="number"
                    min={0}
                    className={inputCls}
                    value={act.dailyCostGp ?? ''}
                    onChange={e => updateActivity(act.id, { dailyCostGp: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })}
                  />
                </div>
                <div>
                  <label className={labelCls}>检定（可选）</label>
                  <input
                    className={inputCls}
                    placeholder="察觉 / 生存…"
                    value={act.checkKind ?? ''}
                    onChange={e => updateActivity(act.id, { checkKind: e.target.value || undefined })}
                  />
                </div>
                <div>
                  <label className={labelCls}>DC（可选）</label>
                  <input
                    type="number"
                    min={0}
                    className={inputCls}
                    value={act.dc ?? ''}
                    onChange={e => updateActivity(act.id, { dc: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className={labelCls}>目标（玩家可见展示文本）</label>
                  <input
                    className={inputCls}
                    placeholder={act.kind === 'training' ? '训练内容概览，具体语言/工具由玩家声明时择取' : '如 制一把银匕首 / 抄录 火球术 卷轴'}
                    value={act.targetText ?? ''}
                    onChange={e => updateActivity(act.id, { targetText: e.target.value || undefined })}
                  />
                </div>
                <div>
                  <label className={labelCls}>绑定条目（产出/卷轴）</label>
                  <input
                    className={inputCls}
                    placeholder="装备库条目 id（可选）"
                    value={act.targetItemId ?? ''}
                    onChange={e => updateActivity(act.id, { targetItemId: e.target.value || undefined })}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>承担角色（留空 = 全员可选）</label>
                <div className="flex flex-wrap gap-1.5">
                  {characters.map(c => {
                    const on = act.assigneeCharacterIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        onClick={() => toggleAssignee(act, c.id)}
                        className={`px-2 py-0.5 rounded-lg text-[11px] border ${on ? 'border-primary text-primary bg-primary/10' : 'dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted'}`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                  {characters.length === 0 && <span className="text-xs text-gray-500">当前团组暂无角色</span>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="dark:text-gray-400 light:text-text-light-muted">
                  {act.targetItemId && equipmentStore.getById(act.targetItemId)
                    ? `产出：${equipmentStore.getById(act.targetItemId)!.name}`
                    : act.rewardNote ?? ''}
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  {dispatchedIds.length > 0 ? (
                    <>
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">已投送 {dispatchedIds.length}</span>
                      <button
                        onClick={() => void handleRecall(act)}
                        disabled={busy}
                        className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg border dark:border-border-dark light:border-border-light disabled:opacity-50"
                        title="收回该活动的待处理任务并清除投送记录，之后可重新投送"
                      >
                        <Undo2 className="w-3.5 h-3.5" /> 收回
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => void handleDispatch(act)}
                      disabled={busy || act.assigneeCharacterIds.length === 0}
                      className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 disabled:opacity-50"
                      title={act.assigneeCharacterIds.length === 0 ? '先指定承担角色' : '按承担角色派发委托任务'}
                    >
                      <ArrowRightCircle className="w-3.5 h-3.5" /> 投送
                    </button>
                  )}
                  <button
                    className="text-gray-500 hover:text-red-400"
                    onClick={() => removeActivity(act.id)}
                    title="删除活动"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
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
            plan={{ ...s.plan!, characterName: characterName(cid) }}
            onChooseRecuperateEffect={undefined}
          />
        ))}
        <p className="text-[10px] dark:text-gray-500 light:text-text-light-muted">
          隔离角色 {Object.entries(isolations).filter(([, s]) => s.isolated).length} 名 · 恢复效果选择入口在玩家端「休整期」页（检定通过后解锁）
        </p>
      </div>
    </div>
  );
}
