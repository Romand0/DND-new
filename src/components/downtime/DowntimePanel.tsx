// DM 圆桌休整期面板：按角色休整入口管理（单角色/批量投送与收回）+ 计划进度总览（纠偏版：无 DM 活动库，活动由玩家自行声明）。
// 入口数据源为已绑定玩家账号的角色卡（fetchBoundCharacters），不混入本地临时角色；收回即提前结算（settlePlanDay 判定当日是否计入进度）。
// 午夜自动结算由 advanceGameMinutes 触发（restService），本面板不再提供手动推进。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightCircle, BedDouble, RefreshCw, Send, Undo2 } from 'lucide-react';
import type { CharacterDowntimeState } from '@/types/story';
import type { BoundCharacterInfo } from '@/types/roundTable';
import downtimeRuntimeStore from '@/data/downtimeRuntimeStore';
import { settleCharacterEarly } from '@/lib/downtimeSettlementApply';
import { pushDowntimeNotices } from '@/lib/downtimePortalApi';
import { fetchBoundCharacters } from '@/lib/api';
import RecipientPicker, { type RecipientOption } from '@/components/roundtable/RecipientPicker';
import PlanCard from '@/components/downtime/PlanCard';

export default function DowntimePanel() {
  const [runtime, setRuntime] = useState(() => downtimeRuntimeStore.get());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [boundChars, setBoundChars] = useState<BoundCharacterInfo[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const loadBoundChars = useCallback(() => {
    void fetchBoundCharacters()
      .then(res => setBoundChars((res.characters ?? []) as BoundCharacterInfo[]))
      .catch(() => setBoundChars([]));
  }, []);

  const refresh = useCallback(() => {
    setRuntime(downtimeRuntimeStore.get());
    loadBoundChars();
  }, [loadBoundChars]);

  useEffect(() => {
    refresh();
    const unsubRuntime = downtimeRuntimeStore.subscribe(() => {
      setRuntime(downtimeRuntimeStore.get());
    });
    return () => { unsubRuntime(); };
  }, [refresh]);

  const isolations = runtime.isolations ?? {};
  const invitations = runtime.invitations ?? {};
  const planStates = useMemo(
    () => Object.entries(isolations).filter(([, s]) => s.plan),
    [isolations],
  );

  const nameOf = useCallback(
    (id: string) => boundChars.find(c => c.id === id)?.name ?? '?',
    [boundChars],
  );

  function flash(msg: string) {
    setNotice(msg);
    setError('');
    setTimeout(() => setNotice(''), 5000);
  }

  /** 投送入口：写邀请 + 通知该角色绑定账号（单角色与批量共用，合并为一次通知请求） */
  async function handleInviteBatch(ids: string[]) {
    const targets = ids.filter(id => !invitations[id]);
    if (targets.length === 0) { flash('所选角色均已投送入口'); setSelectedIds(new Set()); return; }
    setBusy(true);
    setError('');
    try {
      for (const id of targets) {
        downtimeRuntimeStore.setInvitation(id, { characterId: id, dispatchedAt: Date.now() });
      }
      try {
        await pushDowntimeNotices({
          notices: targets.map(id => ({
            characterId: id,
            eventType: 'downtime_assigned' as const,
            summary: `休整期入口已投送：${nameOf(id)} 可在圆桌桌面进入休整期`,
            link: '/player/table',
          })),
        });
      } catch { /* 通知失败不阻断投送 */ }
      setRuntime(downtimeRuntimeStore.get());
      setSelectedIds(new Set());
      flash(targets.length === 1
        ? `休整期入口已投送给 ${nameOf(targets[0])}`
        : `已批量投送 ${targets.length} 个角色的休整期入口`);
    } finally {
      setBusy(false);
    }
  }

  /** 收回入口：有进行中计划时先提前结算当日（计入与否由引擎判定），随后撤回计划、释放隔离并通知 */
  async function handleRecallBatch(ids: string[]) {
    const targets = ids.filter(id => invitations[id]);
    if (targets.length === 0) { flash('所选角色均未投送入口'); setSelectedIds(new Set()); return; }
    setBusy(true);
    setError('');
    try {
      const summaries: string[] = [];
      const failures: string[] = [];
      for (const id of targets) {
        try {
          const res = await settleCharacterEarly(id);
          summaries.push(...res.summaries);
        } catch (e: any) {
          failures.push(`${nameOf(id)}：${e?.message || '收回失败'}`);
        }
      }
      setRuntime(downtimeRuntimeStore.get());
      setSelectedIds(new Set());
      if (failures.length > 0) {
        setError(`部分角色收回失败\n${failures.join('\n')}`);
      } else {
        const title = targets.length === 1
          ? `已收回 ${nameOf(targets[0])} 的休整期入口`
          : `已收回 ${targets.length} 个角色的休整期入口`;
        flash(`${title}${summaries.length > 0 ? `\n${summaries.join('\n')}` : ''}`);
      }
    } finally {
      setBusy(false);
    }
  }

  const selectedDispatch = useMemo(
    () => [...selectedIds].filter(id => boundChars.some(c => c.id === id) && !invitations[id]),
    [selectedIds, boundChars, invitations],
  );
  const selectedRecall = useMemo(
    () => [...selectedIds].filter(id => boundChars.some(c => c.id === id) && invitations[id]),
    [selectedIds, boundChars, invitations],
  );

  const recipientOptions: RecipientOption[] = useMemo(() => boundChars.map(c => {
    const invited = Boolean(invitations[c.id]);
    const state: CharacterDowntimeState | undefined = isolations[c.id];
    const plan = state?.plan;
    const occupied = plan?.status === 'pendingApproval' || plan?.status === 'active';
    const badge = (
      <>
        {invited && (
          <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-600">入口已投送</span>
        )}
        {occupied && (
          <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
            {plan!.status === 'active' ? '活动进行中' : '待审批'}（{plan!.progressWorkdays}{plan!.ongoing ? '' : `/${plan!.workdayCost}`} 工日 · 第 {(state?.timerDays ?? 0) + 1} 天）
          </span>
        )}
        {!invited && !occupied && state?.planHistory?.length ? (
          <span className="rounded-full bg-gray-500/10 px-1.5 py-0.5 text-[10px] dark:text-gray-400 light:text-text-light-muted">历史 {state.planHistory.length} 段</span>
        ) : null}
      </>
    );
    const action = invited ? (
      <button
        type="button"
        onClick={() => void handleRecallBatch([c.id])}
        disabled={busy}
        className="flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition-colors hover:border-rose-400 hover:text-rose-500 disabled:opacity-50 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
        title="收回入口并提前结算当日"
      >
        <Undo2 className="w-3 h-3" /> 收回
      </button>
    ) : (
      <button
        type="button"
        onClick={() => void handleInviteBatch([c.id])}
        disabled={busy}
        className="flex items-center gap-1 rounded-lg bg-primary/10 px-2 py-1 text-[11px] text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
        title="向该角色投送休整期入口"
      >
        <ArrowRightCircle className="w-3 h-3" /> 投送
      </button>
    );
    return {
      id: c.id,
      primary: c.name,
      secondary: `${c.class} Lv.${c.level}${c.race ? ` · ${c.race}` : ''} · ${c.boundUserName || '未绑定'}`,
      searchText: `${c.name} ${c.class} ${c.race} ${c.boundUserName ?? ''}`,
      badge,
      action,
    };
  }), [boundChars, invitations, isolations, busy]);

  return (
    <div className="space-y-3">
      {/* 休整期入口：单角色行内操作 + 勾选批量投送/收回 */}
      <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 space-y-2">
        <div className="flex items-center gap-2">
          <BedDouble className="w-4 h-4 text-primary" />
          <span className="text-sm font-semibold dark:text-text-dark light:text-text-light">休整期入口</span>
          {Object.keys(invitations).length > 0 && (
            <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-600">
              已投送 {Object.keys(invitations).length}
            </span>
          )}
          <button
            onClick={() => refresh()}
            disabled={busy}
            className="ml-auto flex items-center gap-1 text-xs px-2 py-1 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted hover:border-primary"
            title="刷新运行态与角色列表"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 刷新
          </button>
        </div>
        <p className="text-[11px] dark:text-gray-400 light:text-text-light-muted">
          向已绑定玩家账号的角色卡投送入口；玩家桌面出现休整期界面并自行声明活动（手作需审批）。收回入口时立即结算当日（非休整 ≤16h 且不欠费记 1 工日）并撤回计划、释放隔离。每日结算由 DM 推进游戏时钟跨午夜自动触发。
        </p>
        {notice && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-600 whitespace-pre-line">{notice}</div>
        )}
        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-xs text-red-500">{error}</div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleInviteBatch(selectedDispatch)}
            disabled={busy || selectedDispatch.length === 0}
            className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-primary text-white disabled:opacity-50"
            title="向勾选且未投送入口的角色一次性投送"
          >
            <Send className="w-3.5 h-3.5" /> 投送所选（{selectedDispatch.length}）
          </button>
          <button
            onClick={() => void handleRecallBatch(selectedRecall)}
            disabled={busy || selectedRecall.length === 0}
            className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light transition-colors hover:border-rose-400 hover:text-rose-500 disabled:opacity-50"
            title="收回勾选且已投送入口的角色（提前结算当日并撤回计划）"
          >
            <Undo2 className="w-3.5 h-3.5" /> 收回所选（{selectedRecall.length}）
          </button>
          <span className="text-[10px] dark:text-gray-500 light:text-text-light-muted">
            行内按钮可逐角色操作；勾选后可按状态批量投送或收回
          </span>
        </div>
        <RecipientPicker
          options={recipientOptions}
          selected={selectedIds}
          onSelectedChange={setSelectedIds}
          disabled={busy}
          searchPlaceholder="搜索角色、职业或玩家名"
          emptyText="本团暂无已绑定账号的角色卡"
          footer="仅显示已绑定玩家账号的角色卡；收回入口即提前结算当日并撤回计划、释放隔离"
        />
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
            plan={{ ...s.plan!, characterName: nameOf(cid) }}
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
