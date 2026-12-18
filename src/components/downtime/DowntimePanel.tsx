// DM 圆桌休整期面板：按角色休整入口管理（单投/批量投送）+ 计划进度总览（纠偏版：无 DM 活动库，活动由玩家自行声明）。
// 入口：按角色投送/收回邀请，收回即提前结算（settlePlanDay 判定当日是否计入进度）。
// 午夜自动结算由 advanceGameMinutes 触发（restService），本面板不再提供手动推进。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightCircle, BedDouble, RefreshCw, Send, Undo2 } from 'lucide-react';
import type { CharacterDowntimeState } from '@/types/story';
import type { BoundCharacterInfo } from '@/types/roundTable';
import downtimeRuntimeStore from '@/data/downtimeRuntimeStore';
import { settleCharacterEarly } from '@/lib/downtimeSettlementApply';
import { pushDowntimeNotices } from '@/lib/downtimePortalApi';
import { fetchBoundCharacters } from '@/lib/api';
import { characterStore } from '@/data/characterStore';
import RecipientPicker, { type RecipientOption } from '@/components/roundtable/RecipientPicker';
import PlanCard from '@/components/downtime/PlanCard';

export default function DowntimePanel() {
  const [runtime, setRuntime] = useState(() => downtimeRuntimeStore.get());
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [boundChars, setBoundChars] = useState<BoundCharacterInfo[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const refresh = useCallback(() => {
    setRuntime(downtimeRuntimeStore.get());
    setTick(t => t + 1);
  }, []);

  useEffect(() => {
    refresh();
    const unsubRuntime = downtimeRuntimeStore.subscribe(() => {
      setRuntime(downtimeRuntimeStore.get());
      setTick(t => t + 1);
    });
    void fetchBoundCharacters()
      .then(res => setBoundChars((res.characters ?? []) as BoundCharacterInfo[]))
      .catch(() => setBoundChars([]));
    // characterStore 无订阅：靠定时 tick 重渲染时重读
    const charTimer = setInterval(() => setTick(t => t + 1), 5000);
    return () => { unsubRuntime(); clearInterval(charTimer); };
  }, [refresh]);

  const characters = useMemo(() => characterStore.getAll(), [tick]);
  const characterName = useCallback(
    (id: string) => characters.find(c => c.id === id)?.name ?? '?',
    [characters],
  );
  const isolations = runtime.isolations ?? {};
  const invitations = runtime.invitations ?? {};
  const planStates = useMemo(
    () => Object.entries(isolations).filter(([, s]) => s.plan),
    [isolations],
  );

  const recipientOptions: RecipientOption[] = useMemo(() => boundChars.map(c => ({
    id: c.id,
    primary: c.name,
    secondary: `${c.class} Lv.${c.level}${c.race ? ` · ${c.race}` : ''} · ${c.boundUserName || '未绑定'}`,
    searchText: `${c.name} ${c.class} ${c.race} ${c.boundUserName ?? ''}`,
    badge: invitations[c.id] ? (
      <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-600">入口已投送</span>
    ) : undefined,
  })), [boundChars, invitations]);

  function flash(msg: string) {
    setNotice(msg);
    setError('');
    setTimeout(() => setNotice(''), 5000);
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

  /** 批量投送入口：勾选多个已绑定角色一次投送，合并为一次通知请求 */
  async function handleInviteBatch() {
    const targets = [...selectedIds].filter(id => !invitations[id]);
    if (targets.length === 0) { flash('所选角色均已投送入口'); setSelectedIds(new Set()); return; }
    setBusy(true);
    setError('');
    try {
      const invitationsNext = { ...(downtimeRuntimeStore.get().invitations ?? {}) };
      for (const id of targets) {
        downtimeRuntimeStore.setInvitation(id, { characterId: id, dispatchedAt: Date.now() });
        invitationsNext[id] = { characterId: id, dispatchedAt: Date.now() };
      }
      try {
        await pushDowntimeNotices({
          notices: targets.map(id => ({
            characterId: id,
            eventType: 'downtime_assigned' as const,
            summary: `休整期入口已投送：${characterName(id)} 可在圆桌桌面进入休整期`,
            link: '/player/table',
          })),
        });
      } catch { /* 通知失败不阻断投送 */ }
      setRuntime(downtimeRuntimeStore.get());
      setSelectedIds(new Set());
      flash(`已批量投送 ${targets.length} 个角色的休整期入口`);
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
            title="刷新运行态"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 刷新
          </button>
        </div>
        <p className="text-[11px] dark:text-gray-400 light:text-text-light-muted">
          判定角色适合休整后投送入口；玩家桌面出现休整期界面并自行声明活动（手作需审批）。收回入口时立即结算当日（非休整 ≤16h 且不欠费记 1 工日）并撤回计划、释放隔离。每日结算由 DM 推进游戏时钟跨午夜自动触发。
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
                    （{plan!.progressWorkdays}{plan!.ongoing ? '' : `/${plan!.workdayCost}`} 工日 · 第 {(state?.timerDays ?? 0) + 1} 天）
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
        {boundChars.length > 0 && (
          <div className="rounded-lg border border-dashed dark:border-border-dark light:border-border-light p-2 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-primary">批量投送入口</span>
              <button
                onClick={() => void handleInviteBatch()}
                disabled={busy || selectedIds.size === 0}
                className="ml-auto flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-primary text-white disabled:opacity-50"
                title="向勾选角色一次性投送休整期入口"
              >
                <Send className="w-3.5 h-3.5" /> 批量投送（{selectedIds.size}）
              </button>
            </div>
            <RecipientPicker
              options={recipientOptions}
              selected={selectedIds}
              onSelectedChange={setSelectedIds}
              disabled={busy}
              footer="勾选后一次投送；已投送入口的角色会标注，重复勾选不会重复投送"
            />
          </div>
        )}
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
