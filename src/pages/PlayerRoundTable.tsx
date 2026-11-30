// 玩家圆桌：检定任务列表（pending 待答复 / answered 已答复 / cancelled 已撤回）+ 检定弹窗
// 观战只同步「当前所在战斗」状态（每人同时一场），点击进入 /player/spectate?room=
import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Inbox, Clock, CheckCircle2, Ban, Eye, History, Sparkles, ScrollText } from 'lucide-react';
import type { Character } from '@/types/character';
import type { TableMessage, CheckRequestPayload } from '@/types/roundTable';
import type { SpellCastRequestPayload, SpellCastDecisionPayload } from '@/types/spellCast';
import type { CampaignMember } from '@/types/campaign';
import type { GrowthTask } from '@/types/growthTask';
import { useRoundTableInbox } from '@/hooks/useRoundTableInbox';
import { characterStore } from '@/data/characterStore';
import growthTaskStore from '@/data/growthTaskStore';
import * as api from '@/lib/api';
import CheckRequestDialog from '@/components/roundtable/CheckRequestDialog';
import GrowthTaskCard from '@/components/growth/GrowthTaskCard';
import GrowthTaskWizard from '@/components/growth/GrowthTaskWizard';
import TableRing, { type TableSeat } from '@/components/roundtable/TableRing';
import CollapsibleSection from '@/components/roundtable/CollapsibleSection';
import { useCurrentSpectate } from '@/hooks/useSpectatePresence';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';

export default function PlayerRoundTable() {
  const { messages, connectionLost, refresh } = useRoundTableInbox();
  const outbox = useRoundTableInbox({ outbox: true });
  const [activeMessage, setActiveMessage] = useState<TableMessage | null>(null);
  const [activeCharacter, setActiveCharacter] = useState<Character | null>(null);
  const [growthTasks, setGrowthTasks] = useState<GrowthTask[]>(() => growthTaskStore.getAll());
  const [activeGrowthTask, setActiveGrowthTask] = useState<GrowthTask | null>(null);
  const { current: campaign } = useCampaign();
  const { user, token } = useAuth();
  const { room: currentRoom, refresh: refreshSpectate } = useCurrentSpectate(Boolean(token));
  const [members, setMembers] = useState<CampaignMember[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    void growthTaskStore.refresh();
    return growthTaskStore.subscribe(() => setGrowthTasks(growthTaskStore.getAll()));
  }, []);

  const activeGrowthTasks = growthTasks.filter((task) => task.status !== 'done' && task.status !== 'cancelled');

  useEffect(() => {
    if (!campaign?.id) { setMembers([]); return; }
    api.fetchCampaignMembers<CampaignMember[]>(campaign.id)
      .then(list => setMembers(Array.isArray(list) ? list : []))
      .catch(() => setMembers([]));
  }, [campaign?.id]);

  const seats = useMemo<TableSeat[]>(
    () => members
      .filter(m => m.userId !== user?.id)
      .map(m => ({
        userId: m.userId,
        username: m.username || '未知账号',
        avatar: m.avatar || '',
        role: m.role,
      })),
    [members, user?.id]
  );

  const requests = useMemo(
    () => messages.filter(m => m.type === 'check_request'),
    [messages]
  );
  const pending = requests.filter(m => m.status === 'pending');
  const closed = requests.filter(m => m.status !== 'pending').sort((a, b) => b.updatedAt - a.updatedAt);

  // 战斗外施法：自己发起的申报在 outbox，DM 裁定结果在 inbox
  const spellRequests = useMemo(
    () => outbox.messages.filter(m => m.type === 'spell_request').sort((a, b) => b.createdAt - a.createdAt),
    [outbox.messages]
  );
  const spellResultById = useMemo(() => {
    const map = new Map<string, SpellCastDecisionPayload>();
    for (const m of messages) {
      if (m.type === 'spell_result') {
        const p = m.payload as SpellCastDecisionPayload;
        map.set(p.replyTo, p);
      }
    }
    return map;
  }, [messages]);
  const pendingSpells = spellRequests.filter(
    m => !spellResultById.has(m.id) && m.status !== 'cancelled' && !cancelledSpellIds.has(m.id),
  );
  const closedSpells = spellRequests.filter(
    m => spellResultById.has(m.id) || m.status === 'cancelled' || cancelledSpellIds.has(m.id),
  );

  // 审批通过后从云端刷新本地角色卡，确保法术位与背包一致
  const syncedResultIds = useRef<Set<string>>(new Set());
  const [cancelledSpellIds, setCancelledSpellIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    let changed = false;
    for (const m of messages) {
      if (m.type !== 'spell_result') continue;
      if (syncedResultIds.current.has(m.id)) continue;
      syncedResultIds.current.add(m.id);
      const p = m.payload as SpellCastDecisionPayload;
      if (p.approved && p.applied) changed = true;
    }
    if (changed) void characterStore.replaceAllFromBackend();
  }, [messages]);

  const cancelSpell = async (messageId: string) => {
    try {
      await api.cancelSpellRequest(messageId);
      setCancelledSpellIds(prev => new Set(prev).add(messageId));
      outbox.refresh();
    } catch (e: any) {
      alert(e?.message || '撤回失败');
    }
  };

  // 打开弹窗时确保本地有角色卡数据（玩家端 characterStore 缺卡时从云端拉一次，不入库）
  const openDialog = async (msg: TableMessage) => {
    const payload = msg.payload as CheckRequestPayload;
    const local = characterStore.get(payload.characterId);
    if (local) {
      setActiveCharacter(local);
    } else {
      try {
        const remote = await api.fetchCharacter<Character>(payload.characterId);
        setActiveCharacter(remote ?? null);
      } catch {
        setActiveCharacter(null);
      }
    }
    setActiveMessage(msg);
  };

  // 无 pending 且当前弹窗任务已答复 → 自动关闭弹窗
  useEffect(() => {
    if (activeMessage && requests.find(m => m.id === activeMessage.id)?.status !== 'pending') {
      setActiveMessage(null);
    }
  }, [requests, activeMessage]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold dark:text-text-dark light:text-text-light">圆桌</h1>
          <p className="text-sm dark:text-text-dark-muted light:text-text-light-muted mt-1">
            DM 抛送的检定任务在此接收与答复
            {connectionLost && <span className="ml-2 text-xs text-red-500">（连接中断，重试中）</span>}
          </p>
        </div>
        <button
          onClick={() => { refresh(); refreshSpectate(); }}
          className="text-xs px-2.5 py-1.5 rounded-lg border dark:border-border-dark dark:text-text-dark-muted light:border-border-light light:text-text-light-muted hover:text-primary transition-colors"
        >
          刷新
        </button>
      </div>

      <div className="rounded-xl border p-3 sm:p-4 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
        <TableRing seats={seats} readOnly />
      </div>

      {activeGrowthTasks.length > 0 && (
        <CollapsibleSection title="成长任务" icon={History} count={activeGrowthTasks.length} tone="amber">
          {activeGrowthTasks.map((task) => (
            <GrowthTaskCard
              key={task.id}
              task={task}
              characterName={task.characterName}
              mode="player"
              onOpen={setActiveGrowthTask}
            />
          ))}
        </CollapsibleSection>
      )}

      {pending.length === 0 && closed.length === 0 && pendingSpells.length === 0 && closedSpells.length === 0 && !currentRoom && (
        <div className="rounded-xl border p-10 text-center dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
          <Inbox className="mx-auto h-10 w-10 opacity-40 dark:text-text-dark-muted light:text-text-light-muted" />
          <div className="mt-3 text-sm dark:text-text-dark-muted light:text-text-light-muted">
            暂无检定任务，DM 发起后会出现在这里
          </div>
        </div>
      )}

      {pending.length > 0 && (
        <CollapsibleSection title="待答复" icon={Clock} count={pending.length} tone="amber">
          {pending.map(msg => {
            const payload = msg.payload as CheckRequestPayload;
            return (
              <button
                key={msg.id}
                onClick={() => openDialog(msg)}
                className="w-full rounded-lg border p-4 text-left transition-colors hover:border-primary dark:border-border-dark light:border-border-light"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold dark:text-text-dark light:text-text-light">
                    {payload.checkLabel}
                  </div>
                  <span className="flex items-center gap-1 text-xs text-amber-500 shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                    等待答复
                  </span>
                </div>
                <div className="mt-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  {payload.characterName} · DC {payload.dcMode === 'open' ? payload.dc : payload.dcMode === 'hidden_dc' ? '已隐藏' : '无需判定'}
                  {payload.note ? ` · ${payload.note}` : ''}
                </div>
                <div className="mt-0.5 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  {new Date(msg.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                </div>
              </button>
            );
          })}
        </CollapsibleSection>
      )}

      {pendingSpells.length > 0 && (
        <CollapsibleSection title="待审批施法" icon={Sparkles} count={pendingSpells.length} tone="accent">
          {pendingSpells.map(msg => (
            <SpellRequestCard
              key={msg.id}
              message={msg}
              payload={msg.payload as SpellCastRequestPayload}
              onCancel={() => cancelSpell(msg.id)}
            />
          ))}
        </CollapsibleSection>
      )}

      {currentRoom && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium dark:text-text-dark-muted light:text-text-light-muted">当前战斗</h2>
          <button
            type="button"
            onClick={() => navigate(`/player/spectate?room=${encodeURIComponent(currentRoom.roomId)}`)}
            className="flex w-full items-center justify-between gap-2 rounded-xl border p-4 text-left transition-colors hover:border-primary dark:border-primary/50 dark:bg-card-dark light:border-primary/50 light:bg-card-light"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="shrink-0 rounded-lg bg-emerald-600/15 p-2">
                <Eye className="h-5 w-5 text-emerald-500" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold dark:text-text-dark light:text-text-light">
                  {currentRoom.title}
                </div>
                <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  DM 正在投送 · {new Date(currentRoom.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            </div>
            <span className="shrink-0 text-xs text-primary">进入观战 →</span>
          </button>
        </section>
      )}

      {closed.length > 0 && (
        <CollapsibleSection
          title="历史记录"
          icon={History}
          count={closed.length}
          defaultOpen={false}
          pageSize={5}
          hint="已答复 / 已撤回"
        >
          {closed.map(msg => {
            const payload = msg.payload as CheckRequestPayload;
            return (
              <div
                key={msg.id}
                className="rounded-lg border p-4 opacity-70 dark:border-border-dark light:border-border-light"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm dark:text-text-dark light:text-text-light">
                    {payload.checkLabel}
                  </div>
                  {msg.status === 'answered' ? (
                    <span className="flex items-center gap-1 text-xs text-emerald-500 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      已答复
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-xs shrink-0 dark:text-text-dark-muted light:text-text-light-muted">
                      <Ban className="w-3.5 h-3.5" />
                      已撤回
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </CollapsibleSection>
      )}

      {closedSpells.length > 0 && (
        <CollapsibleSection
          title="施法记录"
          icon={ScrollText}
          count={closedSpells.length}
          defaultOpen={false}
          pageSize={5}
          hint="已裁定 / 已撤回"
        >
          {closedSpells.map(msg => (
            <SpellRequestCard
              key={msg.id}
              message={msg}
              payload={msg.payload as SpellCastRequestPayload}
              result={spellResultById.get(msg.id)}
              cancelled={cancelledSpellIds.has(msg.id) || msg.status === 'cancelled'}
            />
          ))}
        </CollapsibleSection>
      )}

      {activeMessage && (
        <CheckRequestDialog
          message={activeMessage}
          payload={activeMessage.payload as CheckRequestPayload}
          character={activeCharacter}
          onSubmitted={refresh}
          onClose={() => { setActiveMessage(null); refresh(); }}
        />
      )}

      {activeGrowthTask && (
        <GrowthTaskWizard
          task={activeGrowthTask}
          onClose={() => setActiveGrowthTask(null)}
          onSaved={(task) => setActiveGrowthTask(task.status === 'review' ? null : task)}
        />
      )}
    </div>
  );
}

/** 玩家端施法申报卡：待审批可撤回；已裁定展示结果与扣费摘要 */
function SpellRequestCard({
  message,
  payload,
  result,
  cancelled,
  onCancel,
}: {
  message: TableMessage;
  payload: SpellCastRequestPayload;
  result?: SpellCastDecisionPayload;
  cancelled?: boolean;
  onCancel?: () => void;
}) {
  const methodLabel = payload.cost.method === 'ritual'
    ? '仪式施法'
    : payload.cost.method === 'scroll'
      ? `卷轴施法（${payload.cost.scrollName || '卷轴'}）`
      : typeof payload.cost.slotLevel === 'number'
        ? `法术位施法（${payload.cost.slotLevel} 环）`
        : '法术位施法';
  return (
    <div className="rounded-lg border p-4 dark:border-border-dark light:border-border-light">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-bold dark:text-text-dark light:text-text-light">
          {payload.spellName}
        </div>
        {result ? (
          <span className={`flex items-center gap-1 text-xs shrink-0 ${result.approved ? 'text-emerald-500' : 'text-red-500'}`}>
            {result.approved ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
            {result.approved ? '已通过' : '已驳回'}
          </span>
        ) : cancelled ? (
          <span className="flex items-center gap-1 text-xs shrink-0 dark:text-text-dark-muted light:text-text-light-muted">
            <Ban className="w-3.5 h-3.5" />
            已撤回
          </span>
        ) : (
          <span className="flex items-center gap-1 text-xs text-amber-500 shrink-0">
            <Clock className="w-3.5 h-3.5" />
            {message.status === 'processing' ? 'DM 处理中' : '等待 DM 审批'}
          </span>
        )}
      </div>
      <div className="mt-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">
        {methodLabel}
        {payload.note
          ? ` · ${payload.note}`
          : payload.targetText
            ? ` · 目标：${payload.targetText}`
            : ''}
        {!payload.note && payload.roll ? ` · 骰值 ${payload.roll.total}` : ''}
      </div>
      {result?.reason && (
        <div className="mt-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">DM 理由：{result.reason}</div>
      )}
      {result?.applied && (
        <div className="mt-1 text-xs text-emerald-600">
          {typeof result.applied.slotLevel === 'number'
            ? `已消耗 ${result.applied.slotLevel} 环法术位 `
            : ''}
          {result.applied.consumed.length > 0
            ? `扣除 ${result.applied.consumed.map(c => `${c.name} x${c.quantity}`).join('、')}`
            : ''}
          {result.applied.waivedMaterials ? '（材料已豁免）' : ''}
        </div>
      )}
      {!result && !cancelled && onCancel && (
        <button
          onClick={onCancel}
          className="mt-2 flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-colors"
        >
          <Ban className="w-3.5 h-3.5" />
          撤回申报
        </button>
      )}
    </div>
  );
}
