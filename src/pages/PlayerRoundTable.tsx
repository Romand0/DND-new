// 玩家圆桌：环形桌面 + 任务流 + 搜索入口 + 跳转卡
// 观战只同步「当前所在战斗」状态（每人同时一场），点击进入 /player/spectate?room=
import { useCallback, useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Inbox, Clock, CheckCircle2, Ban, Eye, History, Sparkles, ScrollText, Shield, UserRound, Users, ListTodo, ShoppingBag, Package, ClipboardList, Check } from 'lucide-react';
import type { Character } from '@/types/character';
import type { TableMessage, CheckRequestPayload, BoundCharacterInfo, SupplyPayload, ObjectiveTaskPayload, PlanRequestPayload } from '@/types/roundTable';
import type { Shop } from '@/types/shop';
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
import ShopCard from '@/components/roundtable/ShopCard';
import SupplyMessageCard from '@/components/roundtable/SupplyMessageCard';
import GlobalSearch from '@/components/search/GlobalSearch';
import JumpCard from '@/components/roundtable/JumpCard';
import PlayerDesk from '@/components/roundtable/PlayerDesk';
import { pickDowntimeDeskTasks, type DowntimeDeskInvite } from '@/lib/playerDeskModel';
import { fetchDowntimePortal } from '@/lib/downtimePortalApi';
import DowntimePlanChoiceDialog from '@/components/downtime/DowntimePlanChoiceDialog';
import { useCurrentSpectate } from '@/hooks/useSpectatePresence';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';

const scrollToSection = (id: string) => {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

export default function PlayerRoundTable() {
  const location = useLocation();
  const navigate = useNavigate();
  const { messages, connectionLost, refresh } = useRoundTableInbox();
  const outbox = useRoundTableInbox({ outbox: true });
  const [activeMessage, setActiveMessage] = useState<TableMessage | null>(null);
  const [activeCharacter, setActiveCharacter] = useState<Character | null>(null);
  const [growthTasks, setGrowthTasks] = useState<GrowthTask[]>(() => growthTaskStore.getAll());
  const [activeGrowthTask, setActiveGrowthTask] = useState<GrowthTask | null>(null);
  const [myChars, setMyChars] = useState<BoundCharacterInfo[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [supplyNotice, setSupplyNotice] = useState('');
  const { current: campaign } = useCampaign();
  const { user, token } = useAuth();
  const { room: currentRoom, refresh: refreshSpectate } = useCurrentSpectate(Boolean(token));
  const [members, setMembers] = useState<CampaignMember[]>([]);
  const [pageTab, setPageTab] = useState<'table' | 'desk'>('table');

  useEffect(() => {
    void growthTaskStore.refresh();
    return growthTaskStore.subscribe(() => setGrowthTasks(growthTaskStore.getAll()));
  }, []);

  useEffect(() => {
    if (!token) { setMyChars([]); return; }
    api.fetchMyCharacters()
      .then(res => setMyChars((res.characters ?? []) as BoundCharacterInfo[]))
      .catch(() => setMyChars([]));
  }, [token]);

  const loadShops = () => {
    api.fetchShops<Shop[]>().then(list => setShops(Array.isArray(list) ? list : [])).catch(() => setShops([]));
  };

  useEffect(() => {
    if (!token) { setShops([]); return; }
    loadShops();
  }, [token]);

  const activeGrowthTasks = growthTasks.filter((task) => task.status !== 'done' && task.status !== 'cancelled');

  // 通知「前往任务」带 hash（如 #hub-growth）：数据到位后滚动到对应分区，只执行一次
  const hashScrolledRef = useRef(false);
  const [hashTick, setHashTick] = useState(0);
  useEffect(() => { setHashTick((n) => n + 1); }, [location.hash]);
  useEffect(() => {
    const targetId = location.hash.replace(/^#/, '');
    if (!targetId || hashScrolledRef.current) return;
    const el = document.getElementById(targetId);
    if (!el) return;
    hashScrolledRef.current = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [location.hash, hashTick, activeGrowthTasks.length, messages.length]);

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

  // 目标委托任务（type=task）：检定是任务的一类，这里处理可标记完成的长驻目标
  const objectiveTasks = useMemo(
    () => messages.filter(m => m.type === 'task').sort((a, b) => b.createdAt - a.createdAt),
    [messages],
  );
  const [completedTaskIds, setCompletedTaskIds] = useState<Set<string>>(new Set());
  const pendingTasks = objectiveTasks.filter(m => m.status === 'pending' && !completedTaskIds.has(m.id));
  const closedTasks = objectiveTasks.filter(m => m.status !== 'pending' || completedTaskIds.has(m.id));

  const completeTask = async (messageId: string) => {
    try {
      await api.completeObjectiveTask({ replyTo: messageId });
      setCompletedTaskIds(prev => new Set(prev).add(messageId));
      refresh();
    } catch (e: any) {
      alert(e?.message || '标记完成失败');
    }
  };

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

  // 休整规划请求（第 2 天结算闸/DM 投送）：pending 逐条排队，自动弹出选择弹窗（一次一个）
  const pendingPlanRequests = useMemo(
    () => messages.filter(m => m.type === 'plan_request' && m.status === 'pending').sort((a, b) => a.createdAt - b.createdAt),
    [messages],
  );

  const pendingTotal = activeGrowthTasks.length + pendingSpells.length + pending.length + pendingTasks.length + pendingPlanRequests.length;
  const supplyMessages = useMemo(
    () => messages.filter(m => m.type === 'supply').sort((a, b) => b.createdAt - a.createdAt),
    [messages],
  );
  /** 桌面「休整」主题：待完成的休整活动任务 */
  const downtimeTasks = useMemo(
    () => pickDowntimeDeskTasks(objectiveTasks, completedTaskIds),
    [objectiveTasks, completedTaskIds],
  );

  // 按角色休整期入口（DM 投送的邀请）：轮询投影 + 本地时钟实时显示剩余可用时间
  const [downtimeInvites, setDowntimeInvites] = useState<DowntimeDeskInvite[]>([]);
  const loadDowntimePortal = useCallback(() => {
    fetchDowntimePortal()
      .then(proj => {
        setDowntimeInvites((proj.my ?? [])
          .filter(m => m.invitation)
          .map(m => ({
            characterId: m.characterId,
            characterName: m.characterName,
            timerDays: m.isolation?.timerDays ?? 0,
            entries: (m.isolation?.entries ?? []).map(e => ({ downtimeDay: e.downtimeDay, minutes: e.minutes })),
          })));
      })
      .catch(() => setDowntimeInvites([]));
  }, []);
  useEffect(() => {
    if (!token) { setDowntimeInvites([]); return; }
    loadDowntimePortal();
    const t = setInterval(loadDowntimePortal, 30000);
    return () => clearInterval(t);
  }, [token, loadDowntimePortal]);
  const hasTaskContent = pendingTotal > 0 || closed.length > 0 || closedTasks.length > 0 || closedSpells.length > 0 || shops.length > 0 || supplyMessages.length > 0;

  const refreshAll = () => {
    refresh();
    refreshSpectate();
    loadShops();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold dark:text-text-dark light:text-text-light">
            圆桌
            {pendingTotal > 0 && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-600">
                待办 {pendingTotal}
              </span>
            )}
          </h1>
          <p className="mt-1 text-sm dark:text-text-dark-muted light:text-text-light-muted">
            接收 DM 抛送的任务（检定与目标委托）与施法审批，查看角色与当前战斗
            {connectionLost && <span className="ml-2 text-xs text-red-500">（连接中断，重试中）</span>}
          </p>
        </div>
        <button
          onClick={refreshAll}
          className="text-xs px-2.5 py-1.5 rounded-lg border dark:border-border-dark dark:text-text-dark-muted light:border-border-light light:text-text-light-muted hover:text-primary transition-colors"
        >
          刷新
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPageTab('table')}
          className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
            pageTab === 'table'
              ? 'bg-primary text-white'
              : 'border dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:text-primary'
          }`}
        >
          <Users className="h-4 w-4" /> 圆桌
        </button>
        <button
          type="button"
          onClick={() => setPageTab('desk')}
          className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
            pageTab === 'desk'
              ? 'bg-primary text-white'
              : 'border dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:text-primary'
          }`}
        >
          <Sparkles className="h-4 w-4" /> 桌面
        </button>
        <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted">
          {pageTab === 'table' ? '任务流 / 商店 / 物资 / 角色' : '当前主题：战斗 / 商店 / 休整入口'}
        </span>
      </div>

      {pageTab === 'table' ? (
      <>

      <GlobalSearch />

      <div className="flex gap-2 overflow-x-auto pb-1">
        {currentRoom && (
          <JumpCard
            icon={Eye}
            title="当前战斗"
            subtitle={`${currentRoom.title} · ${new Date(currentRoom.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`}
            badge="进行中"
            tone="emerald"
            to={`/player/spectate?room=${encodeURIComponent(currentRoom.roomId)}`}
          />
        )}
        {myChars.length === 0 && (
          <JumpCard
            icon={UserRound}
            title="我的角色"
            subtitle="尚未绑定角色，请联系 DM"
            disabled
          />
        )}
        {myChars.map(char => (
          <JumpCard
            key={char.id}
            icon={UserRound}
            title={char.name}
            subtitle={`${char.race || '未知种族'} · ${char.class || '未知职业'} ${char.level}级`}
            to={`/player/${char.id}`}
          />
        ))}
        <JumpCard
          icon={History}
          title="成长任务"
          subtitle="填写升级选择"
          badge={activeGrowthTasks.length || undefined}
          tone="amber"
          disabled={activeGrowthTasks.length === 0}
          onClick={() => scrollToSection('hub-growth')}
        />
        <JumpCard
          icon={Sparkles}
          title="待审批施法"
          subtitle="等待 DM 裁定"
          badge={pendingSpells.length || undefined}
          tone="accent"
          disabled={pendingSpells.length === 0}
          onClick={() => scrollToSection('hub-pending-spells')}
        />
        <JumpCard
          icon={ClipboardList}
          title="任务"
          subtitle="检定与目标委托"
          badge={(pending.length + pendingTasks.length) || undefined}
          tone="amber"
          disabled={pending.length + pendingTasks.length === 0}
          onClick={() => scrollToSection(pending.length > 0 ? 'hub-pending-checks' : 'hub-pending-tasks')}
        />
        <JumpCard
          icon={ShoppingBag}
          title="在售商店"
          subtitle="用角色货币自助购买"
          badge={shops.length || undefined}
          tone="emerald"
          disabled={shops.length === 0}
          onClick={() => scrollToSection('hub-shops')}
        />
        <JumpCard
          icon={Package}
          title="物资通知"
          subtitle="宝藏与装备到货"
          badge={supplyMessages.length || undefined}
          tone="accent"
          disabled={supplyMessages.length === 0}
          onClick={() => scrollToSection('hub-supplies')}
        />
        <JumpCard icon={ScrollText} title="剧情道具" subtitle="信件、地图与告示" to="/player/story" />
        <JumpCard icon={Shield} title="装备库" subtitle="武器、护甲、魔法物品" to="/equipment" />
        <JumpCard icon={Sparkles} title="法术库" subtitle="环阶、学派与材料" to="/spells" />
        <JumpCard icon={Users} title="角色选项" subtitle="种族、背景、职业" to="/options" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="rounded-xl border p-3 sm:p-4 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
            <TableRing seats={seats} readOnly />
          </div>
        </div>

        <div className="space-y-3 lg:col-span-5">
          <div className="flex items-end justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold dark:text-text-dark light:text-text-light">
                <ListTodo className="h-4 w-4 text-primary" />
                任务流
              </h2>
              <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">待处理事项与最近记录</p>
            </div>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              待办 {pendingTotal}
            </span>
          </div>

          {activeGrowthTasks.length > 0 && (
            <div id="hub-growth" className="scroll-mt-4">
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
            </div>
          )}

          {supplyNotice && (
            <div className="text-xs rounded-lg p-2.5 bg-emerald-500/10 text-emerald-600">{supplyNotice}</div>
          )}

          {!hasTaskContent && (
            <div className="rounded-xl border p-10 text-center dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
              <Inbox className="mx-auto h-10 w-10 opacity-40 dark:text-text-dark-muted light:text-text-light-muted" />
              <div className="mt-3 text-sm dark:text-text-dark-muted light:text-text-light-muted">
                暂无待办，DM 发起后会出现在这里
              </div>
            </div>
          )}

          {shops.length > 0 && (
            <div id="hub-shops" className="scroll-mt-4">
              <CollapsibleSection title="在售商店" icon={ShoppingBag} count={shops.length} tone="emerald">
                <div className="space-y-2">
                  {shops.map(shop => (
                    <ShopCard
                      key={shop.id}
                      shop={shop}
                      characters={myChars}
                      onPurchased={(msg) => { setSupplyNotice(msg); refreshAll(); }}
                    />
                  ))}
                </div>
              </CollapsibleSection>
            </div>
          )}

          {supplyMessages.length > 0 && (
            <div id="hub-supplies" className="scroll-mt-4">
              <CollapsibleSection title="物资通知" icon={Package} count={supplyMessages.length} tone="accent">
                <div className="space-y-2">
                  {supplyMessages.map(msg => (
                    <SupplyMessageCard
                      key={msg.id}
                      payload={msg.payload as SupplyPayload}
                      createdAt={msg.createdAt}
                    />
                  ))}
                </div>
              </CollapsibleSection>
            </div>
          )}

          {pending.length > 0 && (
            <div id="hub-pending-checks" className="scroll-mt-4">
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
            </div>
          )}

          {pendingTasks.length > 0 && (
            <div id="hub-pending-tasks" className="scroll-mt-4">
              <CollapsibleSection title="待完成目标" icon={ClipboardList} count={pendingTasks.length} tone="amber">
                {pendingTasks.map(msg => {
                  const payload = msg.payload as ObjectiveTaskPayload;
                  return (
                    <div
                      key={msg.id}
                      className="rounded-lg border p-4 dark:border-border-dark light:border-border-light"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-bold dark:text-text-dark light:text-text-light">
                          {payload.title}
                        </div>
                        <span className="flex items-center gap-1 text-xs text-amber-500 shrink-0">
                          <Clock className="w-3.5 h-3.5" />
                          进行中
                        </span>
                      </div>
                      {payload.detail && (
                        <div className="mt-1 text-xs whitespace-pre-wrap dark:text-text-dark-muted light:text-text-light-muted">
                          {payload.detail}
                        </div>
                      )}
                      {(payload.reward || payload.dueNote) && (
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                          {payload.reward && <span>奖励：{payload.reward}</span>}
                          {payload.dueNote && <span>备注：{payload.dueNote}</span>}
                        </div>
                      )}
                      <div className="mt-1 text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                        {payload.characterName} · {new Date(msg.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </div>
                      <button
                        onClick={() => completeTask(msg.id)}
                        className="mt-2 flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        标记完成
                      </button>
                    </div>
                  );
                })}
              </CollapsibleSection>
            </div>
          )}

          {pendingSpells.length > 0 && (
            <div id="hub-pending-spells" className="scroll-mt-4">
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
            </div>
          )}

          {closed.length > 0 && (
            <div id="hub-history" className="scroll-mt-4">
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
            </div>
          )}

          {closedTasks.length > 0 && (
            <div className="scroll-mt-4">
              <CollapsibleSection
                title="目标记录"
                icon={ClipboardList}
                count={closedTasks.length}
                defaultOpen={false}
                pageSize={5}
                hint="已完成 / 已撤回"
              >
                {closedTasks.map(msg => {
                  const payload = msg.payload as ObjectiveTaskPayload;
                  const done = msg.status === 'answered' || completedTaskIds.has(msg.id);
                  return (
                    <div
                      key={msg.id}
                      className="rounded-lg border p-4 opacity-70 dark:border-border-dark light:border-border-light"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm dark:text-text-dark light:text-text-light">{payload.title}</div>
                        {done ? (
                          <span className="flex items-center gap-1 text-xs text-emerald-500 shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            已完成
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
            </div>
          )}

          {closedSpells.length > 0 && (
            <div className="scroll-mt-4">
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
            </div>
          )}
        </div>
      </div>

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
      </>
      ) : (
        <PlayerDesk
          currentRoom={currentRoom}
          shops={shops}
          downtimeTasks={downtimeTasks}
          downtimeInvites={downtimeInvites}
          characters={myChars}
          onPurchased={(msg) => { setSupplyNotice(msg); refreshAll(); }}
        />
      )}

      {pendingPlanRequests.length > 0 && (
        <DowntimePlanChoiceDialog
          key={pendingPlanRequests[0].id}
          messageId={pendingPlanRequests[0].id}
          payload={pendingPlanRequests[0].payload as PlanRequestPayload}
          onClose={refresh}
          onDecided={(choice) => {
            refresh();
            if (choice === 'switch') navigate('/player/downtime');
          }}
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
