// DM 圆桌页：环形桌面 + 任务流 + 搜索入口 + 跳转卡
import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Send, Ban, Hourglass, Eye, Gavel, Check, X, History, ListChecks, Sparkles, ScrollText, Shield, Skull, Settings, Swords, ListTodo, Gift, Package, ShoppingBag, ClipboardList, GitPullRequest, AlertTriangle, ClipboardCheck, BedDouble, Users, BookOpen, type LucideIcon } from 'lucide-react';
import type { TableMessage, CheckRequestPayload, CheckResultPayload, CheckKind, DcMode, DecisionRequestPayload, ObjectiveTaskPayload, ObjectiveTaskResultPayload } from '@/types/roundTable';
import type { SpellCastRequestPayload, SpellCastDecisionPayload } from '@/types/spellCast';
import { SKILL_LABELS, ABILITY_LABELS } from '@/types/roundTable';
import { useRoundTableInbox } from '@/hooks/useRoundTableInbox';
import type { BoundCharacterInfo } from '@/types/roundTable';
import type { CampaignMember } from '@/types/campaign';
import type { GrowthTask } from '@/types/growthTask';
import type { ChangeRequest } from '@/types/changeRequest';
import growthTaskStore from '@/data/growthTaskStore';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import TableRing, { type TableDeliverable, type TableSeat } from '@/components/roundtable/TableRing';
import CollapsibleSection from '@/components/roundtable/CollapsibleSection';
import EquipmentDeliverPicker from '@/components/roundtable/EquipmentDeliverPicker';
import CharacterRecipientPicker from '@/components/roundtable/CharacterRecipientPicker';
import TreasureHandoutPicker from '@/components/roundtable/TreasureHandoutPicker';
import ShopComposer from '@/components/roundtable/ShopComposer';
import GlobalSearch from '@/components/search/GlobalSearch';
import JumpCard from '@/components/roundtable/JumpCard';
import SpellDeclarationCard from '@/components/roundtable/SpellDeclarationCard';
import GrowthTaskCard from '@/components/growth/GrowthTaskCard';
import GrowthTaskReview from '@/components/growth/GrowthTaskReview';
import BattlePushPanel from '@/components/roundtable/BattlePushPanel';
import { useSpectateOverview } from '@/hooks/useSpectatePresence';
import * as api from '@/lib/api';
import storyStore from '@/data/storyStore';
import storyNowStore from '@/data/storyNowStore';
import { characterStore } from '@/data/characterStore';
import { equipmentStore } from '@/data/equipmentStore';
import { findArcOfScene, updateScene } from '@/lib/storyModel';
import { pushCharacterLog } from '@/lib/characterLog';
import DowntimePanel from '@/components/downtime/DowntimePanel';
import StoryProjector from '@/components/story/StoryProjector';
import StoryNowBar from '@/components/story/StoryNowBar';
import type { StoryArc, StoryNow } from '@/types/story';

const ABILITY_KEYS = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
type AbilityKeyStr = (typeof ABILITY_KEYS)[number];

const CHECK_KIND_OPTIONS: { value: CheckKind; label: string }[] = [
  { value: 'ability', label: '属性检定' },
  { value: 'skill', label: '技能检定' },
  { value: 'save', label: '豁免检定' },
];

const DC_MODE_OPTIONS: { value: DcMode; label: string; hint: string }[] = [
  { value: 'open', label: '明牌 DC', hint: '玩家可见 DC 与判定结论' },
  { value: 'hidden_dc', label: '隐藏 DC', hint: '玩家只见成功/失败' },
  { value: 'value_only', label: '仅回传数值', hint: '玩家不判定，由 DM 判定' },
];

const fmt = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/** 手作审批卡附属：展示角色背包中的工具（DM 判定工具熟练/是否具备条件用） */
function DowntimeCraftTools({ characterId }: { characterId: string }) {
  const char = characterStore.get(characterId);
  const tools = (char?.equipment ?? []).filter(eq => {
    const item = equipmentStore.getById(eq.id);
    return item?.category === '工具';
  });
  const proficient = char?.proficiencies?.tools ?? [];
  if (!char) return null;
  return (
    <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
      背包工具：{tools.length === 0 ? '（无）' : tools.map(t => `${t.name}${t.quantity > 1 ? ` ×${t.quantity}` : ''}`).join('、')}
      {proficient.length > 0 && <div>工具熟练：{proficient.join('、')}</div>}
    </div>
  );
}

const scrollToSection = (id: string) => {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

type RtTab = 'task' | 'battle' | 'equipment' | 'treasure' | 'shop' | 'downtime';

const RT_TABS: { id: RtTab; label: string; icon: LucideIcon }[] = [
  { id: 'task', label: '发起任务', icon: ClipboardList },
  { id: 'battle', label: '战斗投送', icon: Eye },
  { id: 'equipment', label: '装备投送', icon: Gift },
  { id: 'treasure', label: '宝藏投送', icon: Package },
  { id: 'shop', label: '商店管理', icon: ShoppingBag },
  { id: 'downtime', label: '休整期', icon: BedDouble },
];

type PageTab = 'ops' | 'story';

export default function RoundTable() {
  const inbox = useRoundTableInbox();
  const outbox = useRoundTableInbox({ outbox: true });
  const navigate = useNavigate();
  const { current: campaign } = useCampaign();
  const { user } = useAuth();
  const { overview: spectateOverview, loading: overviewLoading, refresh: refreshOverview } = useSpectateOverview(campaign?.id, Boolean(user));

  const [boundChars, setBoundChars] = useState<BoundCharacterInfo[]>([]);
  const [members, setMembers] = useState<CampaignMember[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [taskCharIds, setTaskCharIds] = useState<Set<string>>(() => new Set());
  const [checkKind, setCheckKind] = useState<CheckKind>('ability');
  const [checkKey, setCheckKey] = useState<AbilityKeyStr>('strength');
  const [dcText, setDcText] = useState('15');
  const [dcMode, setDcMode] = useState<DcMode>('open');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // 任务投送：检定与目标委托共用一个「发起任务」区，taskType 切换表单
  const [taskType, setTaskType] = useState<'check' | 'objective'>('check');
  const [objTitle, setObjTitle] = useState('');
  const [objDetail, setObjDetail] = useState('');
  const [objReward, setObjReward] = useState('');
  const [objDueNote, setObjDueNote] = useState('');

  const [growthTasks, setGrowthTasks] = useState<GrowthTask[]>(() => growthTaskStore.getAll());
  const [reviewTask, setReviewTask] = useState<GrowthTask | null>(null);
  const [activeTab, setActiveTab] = useState<RtTab>('task');
  const [pageTab, setPageTab] = useState<PageTab>('ops');
  const [deliverTargetCharId, setDeliverTargetCharId] = useState('');
  const [deliverTargetNonce, setDeliverTargetNonce] = useState(0);
  const [pendingChangeRequests, setPendingChangeRequests] = useState(0);

  useEffect(() => {
    void growthTaskStore.refresh();
    return growthTaskStore.subscribe(() => setGrowthTasks(growthTaskStore.getAll()));
  }, []);

  useEffect(() => {
    api.fetchBoundCharacters()
      .then(res => setBoundChars((res.characters ?? []) as BoundCharacterInfo[]))
      .catch(e => setError(e?.message || '加载绑定角色失败'));
  }, []);

  // 角色卡变更待审批数：DM 待办场景之一（详细审批在角色列表的 ChangeRequestPanel）
  useEffect(() => {
    api.fetchChangeRequests<ChangeRequest[]>()
      .then(list => setPendingChangeRequests((Array.isArray(list) ? list : []).filter(r => r.status === 'pending').length))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!campaign?.id) { setMembers([]); return; }
    api.fetchCampaignMembers<CampaignMember[]>(campaign.id)
      .then(list => setMembers(Array.isArray(list) ? list : []))
      .catch(() => setMembers([]));
  }, [campaign?.id]);

  const activeGrowthTasks = growthTasks.filter((task) => task.status !== 'done' && task.status !== 'cancelled');

  // 座位以团组成员为准，缺成员列表时回退到已绑定角色；自己不上桌
  const ringSeats = useMemo<TableSeat[]>(() => {
    const boundByUser = new Map<string, BoundCharacterInfo>();
    for (const c of boundChars) {
      if (c.boundUserId) boundByUser.set(c.boundUserId, c);
    }
    const seats: TableSeat[] = [];
    const seen = new Set<string>();
    for (const m of members) {
      if (m.userId === user?.id) continue;
      const c = boundByUser.get(m.userId);
      seats.push({
        userId: m.userId,
        username: m.username || '未知账号',
        avatar: m.avatar || '',
        role: m.role,
        characterId: c?.id,
        characterName: c?.name,
      });
      seen.add(m.userId);
    }
    for (const c of boundChars) {
      const uid = c.boundUserId;
      if (!uid || uid === user?.id || seen.has(uid)) continue;
      seats.push({
        userId: uid,
        username: c.boundUserName || '未知账号',
        avatar: '',
        role: 'player',
        characterId: c.id,
        characterName: c.name,
      });
    }
    return seats;
  }, [boundChars, members, user?.id]);

  const goTab = useCallback((tab: RtTab) => {
    setActiveTab(tab);
    setTimeout(() => scrollToSection('rt-panel'), 0);
  }, []);

  const handleSeatDeliver = useCallback((kind: TableDeliverable, seat: TableSeat) => {
    if (kind === 'equipment') {
      if (!seat.characterId) {
        setError(`${seat.username} 未绑定角色卡，无法定向投送装备`);
        return;
      }
      setError('');
      setSelectedUserId(seat.userId);
      setDeliverTargetCharId(seat.characterId);
      setDeliverTargetNonce(n => n + 1);
      goTab('equipment');
      setNotice(`装备投送目标已选中：${seat.username} · ${seat.characterName}`);
      return;
    }
    if (kind !== 'task') {
      setNotice('该投送方式为全桌投放，请从发起面板投放');
      return;
    }
    if (!seat.characterId) {
      setError(`${seat.username} 未绑定角色卡，无法发起任务`);
      return;
    }
    setError('');
    setSelectedUserId(seat.userId);
    setTaskCharIds(new Set([seat.characterId]));
    goTab('task');
    setNotice(`任务目标已选中：${seat.username} · ${seat.characterName}`);
  }, [goTab]);

  const handleBroadcastDeliver = useCallback((kind: TableDeliverable) => {
    if (kind === 'treasure') {
      goTab('treasure');
      return;
    }
    if (kind === 'shop') {
      goTab('shop');
    }
  }, [goTab]);

  const handleSeatSelect = useCallback((seat: TableSeat) => {
    setSelectedUserId(seat.userId);
    if (seat.characterId) {
      // 点座位将任务目标设为该单一角色；批量选择走面板内的多选框
      setTaskCharIds(new Set([seat.characterId]));
      setError('');
    }
  }, []);

  // 双击座位头像直接进入该玩家角色详情页
  const handleSeatDoubleClick = useCallback((seat: TableSeat) => {
    if (seat.characterId) navigate(`/characters/${seat.characterId}`);
  }, [navigate]);

  // 检定项选项随类型联动
  const checkKeyOptions = useMemo(() => {
    if (checkKind === 'skill') {
      return Object.entries(SKILL_LABELS).map(([key, v]) => ({ key, label: `${v.label}（${ABILITY_LABELS[v.ability]}）` }));
    }
    return ABILITY_KEYS.map(k => ({ key: k, label: ABILITY_LABELS[k] }));
  }, [checkKind]);

  useEffect(() => { setCheckKey(checkKeyOptions[0]?.key as AbilityKeyStr || 'strength'); }, [checkKind, checkKeyOptions]);

  const selectedLabel = useMemo(() => {
    if (checkKind === 'skill') return `${SKILL_LABELS[checkKey]?.label ?? ''}检定`;
    if (checkKind === 'save') return `${ABILITY_LABELS[checkKey as AbilityKeyStr]}豁免`;
    return `${ABILITY_LABELS[checkKey as AbilityKeyStr]}检定`;
  }, [checkKind, checkKey]);

  // 消息配对：发起的 request → 对应 result（via replyMessageId）；观战状态走独立 presence 接口
  const { requests, resultById, decisions, objectiveTasks, objectiveResultById } = useMemo(() => {
    const rbs = new Map<string, TableMessage & { payload: CheckResultPayload }>();
    const objRbs = new Map<string, TableMessage & { payload: ObjectiveTaskResultPayload }>();
    for (const m of inbox.messages) {
      if (m.type === 'check_result') {
        rbs.set((m.payload as CheckResultPayload).replyTo, m as TableMessage & { payload: CheckResultPayload });
      } else if (m.type === 'task_result') {
        objRbs.set((m.payload as ObjectiveTaskResultPayload).replyTo, m as TableMessage & { payload: ObjectiveTaskResultPayload });
      }
    }
    const reqs = outbox.messages.filter(m => m.type === 'check_request').sort((a, b) => b.createdAt - a.createdAt);
    const objs = outbox.messages.filter(m => m.type === 'task').sort((a, b) => b.createdAt - a.createdAt);
    // 决策点：DM 是 decision_request 的收件人（玩家回合中途提交的裁定请求）
    const decs = inbox.messages.filter(m => m.type === 'decision_request').sort((a, b) => b.createdAt - a.createdAt);
    return { requests: reqs, resultById: rbs, decisions: decs, objectiveTasks: objs, objectiveResultById: objRbs };
  }, [inbox.messages, outbox.messages]);

  // 待答复判定同时看状态与是否收到回执：outbox 缓存的状态可能滞后（回执走 inbox），避免"已答复仍显示待办"
  const pendingChecks = useMemo(
    () => requests.filter(m => m.status === 'pending' && !resultById.has(m.id)),
    [requests, resultById],
  );
  const closedChecks = useMemo(
    () => requests.filter(m => m.status !== 'pending' || resultById.has(m.id)),
    [requests, resultById],
  );
  const pendingObjectives = useMemo(
    () => objectiveTasks.filter(m => m.status === 'pending' && !objectiveResultById.has(m.id)),
    [objectiveTasks, objectiveResultById],
  );
  const closedObjectives = useMemo(
    () => objectiveTasks.filter(m => m.status !== 'pending' || objectiveResultById.has(m.id)),
    [objectiveTasks, objectiveResultById],
  );
  const pendingDecisions = useMemo(() => decisions.filter(m => m.status === 'pending'), [decisions]);
  const closedDecisions = useMemo(() => decisions.filter(m => m.status !== 'pending'), [decisions]);

  // 任务 = 检定 + 目标委托，投送与该 hub 统一呈现
  const pendingTaskItems = useMemo(
    () => [
      ...pendingChecks.map(msg => ({ kind: 'check' as const, msg })),
      ...pendingObjectives.map(msg => ({ kind: 'objective' as const, msg })),
    ].sort((a, b) => b.msg.createdAt - a.msg.createdAt),
    [pendingChecks, pendingObjectives],
  );
  const closedTaskItems = useMemo(
    () => [
      ...closedChecks.map(msg => ({ kind: 'check' as const, msg })),
      ...closedObjectives.map(msg => ({ kind: 'objective' as const, msg })),
    ].sort((a, b) => b.msg.createdAt - a.msg.createdAt),
    [closedChecks, closedObjectives],
  );

  // 战斗外施法：DM 是 spell_request 的收件人，spell_result 由 DM 自己发出（在 outbox）
  const spellRequests = useMemo(
    () => inbox.messages.filter(m => m.type === 'spell_request').sort((a, b) => b.createdAt - a.createdAt),
    [inbox.messages],
  );
  const spellResultById = useMemo(() => {
    const map = new Map<string, SpellCastDecisionPayload>();
    for (const m of outbox.messages) {
      if (m.type === 'spell_result') {
        const p = m.payload as SpellCastDecisionPayload;
        map.set(p.replyTo, p);
      }
    }
    return map;
  }, [outbox.messages]);
  const pendingSpells = useMemo(
    () => spellRequests.filter(m => !spellResultById.has(m.id) && m.status !== 'cancelled'),
    [spellRequests, spellResultById],
  );
  const closedSpells = useMemo(
    () => spellRequests.filter(m => spellResultById.has(m.id) || m.status === 'cancelled' || m.status === 'answered'),
    [spellRequests, spellResultById],
  );
  // 已发出、等玩家响应超过 1 小时的任务 → DM 跟进待办（催办或撤回）
  const OVERDUE_MS = 60 * 60 * 1000;
  const overdueTaskCount = pendingTaskItems.filter(i => Date.now() - i.msg.createdAt > OVERDUE_MS).length;
  // DM 待办 = 需要 DM 主动处理的入站事项（不含已发出、等玩家响应的任务）
  const dmTodoTotal = activeGrowthTasks.length + pendingSpells.length + pendingDecisions.length + pendingChangeRequests + overdueTaskCount;
  const trackingPending = pendingTaskItems.length;
  const hasDmTodo = dmTodoTotal > 0;
  const hasTracking = trackingPending > 0 || closedTaskItems.length > 0;

  const submit = useCallback(async () => {
    const targets = boundChars.filter(c => taskCharIds.has(c.id));
    if (targets.length === 0) { setError('请选择至少一位目标角色'); return; }
    const dc = parseInt(dcText, 10);
    if (!Number.isFinite(dc) || dc < 1 || dc > 30) { setError('DC 需为 1-30 的数值'); return; }
    setSending(true);
    setError('');
    setNotice('');
    const failed: string[] = [];
    let ok = 0;
    try {
      for (const char of targets) {
        try {
          await api.sendCheckRequest({
            characterId: char.id,
            checkKind,
            checkKey,
            checkLabel: selectedLabel,
            dc,
            dcMode,
            note: note.trim(),
          });
          ok++;
        } catch {
          failed.push(char.name);
        }
      }
      if (ok > 0) setNotice(`已向 ${ok} 位角色抛送：${selectedLabel} · DC ${dc}`);
      if (failed.length > 0) setError(`抛送失败：${failed.join('、')}`);
      if (ok > 0) setNote('');
      outbox.refresh();
    } finally {
      setSending(false);
    }
  }, [boundChars, taskCharIds, checkKind, checkKey, selectedLabel, dcText, dcMode, note, outbox]);

  const submitObjective = useCallback(async () => {
    const targets = boundChars.filter(c => taskCharIds.has(c.id));
    if (targets.length === 0) { setError('请选择至少一位目标角色'); return; }
    if (!objTitle.trim()) { setError('请填写任务标题'); return; }
    setSending(true);
    setError('');
    setNotice('');
    const failed: string[] = [];
    let ok = 0;
    try {
      for (const char of targets) {
        try {
          await api.assignObjectiveTask({
            characterId: char.id,
            title: objTitle.trim(),
            detail: objDetail.trim(),
            reward: objReward.trim(),
            dueNote: objDueNote.trim(),
          });
          ok++;
        } catch {
          failed.push(char.name);
        }
      }
      if (ok > 0) {
        setNotice(`已向 ${ok} 位角色派发任务：${objTitle.trim()}`);
        setObjTitle('');
        setObjDetail('');
        setObjReward('');
        setObjDueNote('');
      }
      if (failed.length > 0) setError(`派发失败：${failed.join('、')}`);
      outbox.refresh();
    } finally {
      setSending(false);
    }
  }, [boundChars, taskCharIds, objTitle, objDetail, objReward, objDueNote, outbox]);

  const cancel = useCallback(async (messageId: string) => {
    try {
      await api.cancelTableTask(messageId);
      outbox.refresh();
    } catch (e: any) {
      setError(e?.message || '撤回失败');
    }
  }, [outbox]);

  const renderCheckCard = (msg: TableMessage) => {
    const payload = msg.payload as CheckRequestPayload;
    const result = resultById.get(msg.id);
    return (
      <div
        key={msg.id}
        className="rounded-lg border p-3 dark:border-border-dark light:border-border-light"
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="text-sm font-bold dark:text-text-dark light:text-text-light">
            {payload.characterName} · {payload.checkLabel}
          </div>
          {msg.status === 'pending' && (
            <span className="flex items-center gap-1 text-xs text-amber-500 shrink-0">
              <Hourglass className="w-3.5 h-3.5" />
              等待答复
            </span>
          )}
          {msg.status === 'answered' && <span className="text-xs text-emerald-500 shrink-0">已答复</span>}
          {msg.status === 'cancelled' && (
            <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">已撤回</span>
          )}
        </div>
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
          DC {payload.dcMode === 'value_only' ? '（不判定）' : payload.dc}
          {payload.dcMode === 'hidden_dc' ? '（玩家不可见）' : ''}
          {payload.note ? ` · ${payload.note}` : ''} · {new Date(msg.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </div>

        {result && <ResultCard result={result.payload} />}

        {msg.status === 'pending' && (
          <button
            onClick={() => cancel(msg.id)}
            className="mt-2 flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-colors"
          >
            <Ban className="w-3.5 h-3.5" />
            撤回
          </button>
        )}
      </div>
    );
  };

  const renderObjectiveCard = (msg: TableMessage) => {
    const payload = msg.payload as ObjectiveTaskPayload;
    const done = objectiveResultById.has(msg.id) || msg.status === 'answered';
    const cancelled = msg.status === 'cancelled' && !done;
    return (
      <div
        key={msg.id}
        className="rounded-lg border p-3 dark:border-border-dark light:border-border-light"
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="text-sm font-bold dark:text-text-dark light:text-text-light">
            {payload.characterName} · {payload.title}
          </div>
          {!done && !cancelled && (
            <span className="flex items-center gap-1 text-xs text-amber-500 shrink-0">
              <Hourglass className="w-3.5 h-3.5" />
              等待完成
            </span>
          )}
          {done && <span className="text-xs text-emerald-500 shrink-0">已完成</span>}
          {cancelled && (
            <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">已撤回</span>
          )}
        </div>
        {payload.detail && (
          <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted whitespace-pre-wrap">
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
          {new Date(msg.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </div>

        {!done && !cancelled && (
          <button
            onClick={() => cancel(msg.id)}
            className="mt-2 flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-colors"
          >
            <Ban className="w-3.5 h-3.5" />
            撤回
          </button>
        )}
      </div>
    );
  };

  const renderTaskItem = (item: { kind: 'check' | 'objective'; msg: TableMessage }) =>
    item.kind === 'check' ? renderCheckCard(item.msg) : renderObjectiveCard(item.msg);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold dark:text-text-dark light:text-text-light">
            圆桌
            {dmTodoTotal > 0 && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-600">
                待办 {dmTodoTotal}
              </span>
            )}
          </h1>
          <p className="mt-1 text-sm dark:text-text-dark-muted light:text-text-light-muted">
            圆桌分页投送（任务 / 战斗 / 装备 / 宝藏 / 商店），并处理成长任务与战斗外施法审批
            {(inbox.connectionLost || outbox.connectionLost) && <span className="ml-2 text-xs text-red-500">（连接中断，重试中）</span>}
          </p>
        </div>
        <button
          type="button"
          onClick={() => { inbox.refresh(); outbox.refresh(); refreshOverview(); }}
          className="rounded-lg border px-2.5 py-1.5 text-xs transition-colors hover:text-primary dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted"
        >
          刷新
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPageTab('ops')}
          className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
            pageTab === 'ops'
              ? 'bg-primary text-white'
              : 'border dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:text-primary'
          }`}
        >
          <Users className="h-4 w-4" /> 操作
        </button>
        <button
          type="button"
          onClick={() => setPageTab('story')}
          className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
            pageTab === 'story'
              ? 'bg-primary text-white'
              : 'border dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:text-primary'
          }`}
        >
          <BookOpen className="h-4 w-4" /> 剧情
        </button>
        <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted">
          {pageTab === 'ops' ? '检定 / 投送 / 裁定 / 商店' : '放映：现在在哪个房间，可以去哪，手边有什么'}
        </span>
      </div>

      {pageTab === 'story' && <StoryPage />}
      {pageTab === 'ops' && (
      <>

      <GlobalSearch />

      <div className="flex gap-2 overflow-x-auto pb-1">
        <JumpCard
          icon={ClipboardList}
          title="发起任务"
          subtitle="检定 / 目标委托"
          onClick={() => goTab('task')}
        />
        <JumpCard
          icon={Eye}
          title="战斗投送"
          subtitle="管理各角色当前战局"
          tone="emerald"
          onClick={() => goTab('battle')}
        />
        <JumpCard
          icon={Swords}
          title="战斗工作台"
          subtitle="创建与管理战斗记录"
          to="/combat"
        />
        <JumpCard
          icon={Gift}
          title="装备投送"
          subtitle="定向写入角色背包"
          onClick={() => goTab('equipment')}
        />
        <JumpCard
          icon={Package}
          title="宝藏投送"
          subtitle="只读清单投放全桌"
          tone="amber"
          onClick={() => goTab('treasure')}
        />
        <JumpCard
          icon={ShoppingBag}
          title="商店管理"
          subtitle="组货定价并开放"
          tone="emerald"
          onClick={() => goTab('shop')}
        />
        <JumpCard icon={ScrollText} title="剧情工作台" subtitle="笔记、账本、道具投送" to="/story" />
        <JumpCard
          icon={History}
          title="成长任务"
          subtitle="审核玩家升级选择"
          badge={activeGrowthTasks.length || undefined}
          tone="amber"
          disabled={activeGrowthTasks.length === 0}
          onClick={() => scrollToSection('hub-growth')}
        />
        <JumpCard
          icon={Sparkles}
          title="待审批施法"
          subtitle="战斗外施法申报"
          badge={pendingSpells.length || undefined}
          tone="accent"
          disabled={pendingSpells.length === 0}
          onClick={() => scrollToSection('hub-pending-spells')}
        />
        <JumpCard
          icon={Gavel}
          title="待我裁定"
          subtitle="玩家回合中途请求"
          badge={pendingDecisions.length || undefined}
          tone="accent"
          disabled={pendingDecisions.length === 0}
          onClick={() => scrollToSection('hub-pending-decisions')}
        />
        <JumpCard
          icon={ClipboardList}
          title="任务"
          subtitle="检定 / 目标委托待答复"
          badge={pendingTaskItems.length || undefined}
          tone="amber"
          disabled={pendingTaskItems.length === 0}
          onClick={() => scrollToSection('hub-pending-tasks')}
        />
        <JumpCard icon={Shield} title="装备库" subtitle="武器、护甲、魔法物品" to="/equipment" />
        <JumpCard icon={Sparkles} title="法术库" subtitle="环阶、学派与材料" to="/spells" />
        <JumpCard icon={Skull} title="怪物图鉴" subtitle="挑战等级与属性" to="/monsters" />
        <JumpCard icon={Settings} title="账号绑定" subtitle="为玩家绑定角色卡" to="/settings/accounts" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左列：环形桌面（共用目标区）+ 分页面板 */}
        <div className="space-y-3 lg:col-span-7">
          <div className="rounded-xl border p-3 sm:p-4 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
            <TableRing
              seats={ringSeats}
              selectedUserId={selectedUserId}
              onSelectSeat={handleSeatSelect}
              onSeatDoubleClick={handleSeatDoubleClick}
              onDeliver={handleSeatDeliver}
              onDeliverBroadcast={handleBroadcastDeliver}
            />
          </div>

          <div
            id="rt-panel"
            className="scroll-mt-4 overflow-hidden rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light"
          >
            <div
              role="tablist"
              className="flex flex-wrap gap-1.5 border-b p-2 dark:border-border-dark light:border-border-light"
            >
              {RT_TABS.map(tab => {
                const TabIcon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => goTab(tab.id)}
                    className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors ${
                      isActive
                        ? 'bg-primary text-white'
                        : 'dark:text-text-dark-muted light:text-text-light-muted hover:text-primary dark:hover:bg-white/5 light:hover:bg-black/5'
                    }`}
                  >
                    <TabIcon className="h-4 w-4" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {(error || notice) && (
              <div className="space-y-2 px-4 pt-3">
                {error && <div className="text-xs rounded-lg p-2.5 bg-red-500/10 text-red-500">{error}</div>}
                {notice && <div className="text-xs rounded-lg p-2.5 bg-emerald-500/10 text-emerald-500">{notice}</div>}
              </div>
            )}

            <div className="p-4">
              <div className={activeTab === 'task' ? 'space-y-3' : 'hidden'}>
          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">目标角色（已绑定玩家账号，可多选）</label>
            <CharacterRecipientPicker
              characters={boundChars}
              selected={taskCharIds}
              onSelectedChange={setTaskCharIds}
              footer="任务会逐个派发给每位选中角色。"
            />
            {boundChars.length === 0 && (
              <div className="text-xs mt-1 text-amber-500">
                暂无已绑定角色，请先在 设置 → 账户一览 为玩家账号绑定角色卡
              </div>
            )}
          </div>

          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">任务类型</label>
            <div className="flex gap-1.5">
              {([{ value: 'check', label: '检定', hint: '一次性掷骰' }, { value: 'objective', label: '目标委托', hint: '长驻可完成' }] as const).map(o => (
                <button
                  key={o.value}
                  onClick={() => setTaskType(o.value)}
                  className={`flex-1 px-2 py-1.5 rounded-lg text-xs transition-colors ${
                    taskType === o.value
                      ? 'bg-primary text-white'
                      : 'dark:bg-bg-dark-dark light:bg-bg-light-3 dark:text-text-dark-muted light:text-text-light-muted hover:text-primary'
                  }`}
                >
                  {o.label}<span className="ml-1 opacity-70">· {o.hint}</span>
                </button>
              ))}
            </div>
          </div>

          {taskType === 'check' && (
            <>
          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">检定类型</label>
            <div className="flex gap-1.5">
              {CHECK_KIND_OPTIONS.map(o => (
                <button
                  key={o.value}
                  onClick={() => setCheckKind(o.value)}
                  className={`flex-1 px-2 py-1.5 rounded-lg text-xs transition-colors ${
                    checkKind === o.value
                      ? 'bg-primary text-white'
                      : 'dark:bg-bg-dark-dark light:bg-bg-light-3 dark:text-text-dark-muted light:text-text-light-muted hover:text-primary'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">检定项</label>
            <select
              value={checkKey}
              onChange={e => setCheckKey(e.target.value as AbilityKeyStr)}
              className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
            >
              {checkKeyOptions.map(o => (
                <option key={o.key} value={o.key}>{o.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">DC（1-30）</label>
            <input
              type="number"
              min={1}
              max={30}
              value={dcText}
              onChange={e => setDcText(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">DC 可见性</label>
            <div className="space-y-1">
              {DC_MODE_OPTIONS.map(o => (
                <button
                  key={o.value}
                  onClick={() => setDcMode(o.value)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                    dcMode === o.value
                      ? 'bg-primary/15 text-primary border border-primary/40'
                      : 'dark:bg-bg-dark-dark light:bg-bg-light-3 dark:text-text-dark-muted light:text-text-light-muted border border-transparent hover:text-primary'
                  }`}
                >
                  <span className="font-medium">{o.label}</span>
                  <span className="ml-1.5 opacity-70">· {o.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">DM 附言（可选）</label>
            <input
              type="text"
              value={note}
              onChange={e => setNote(e.target.value)}
              maxLength={500}
              placeholder="例如：翻越城墙，失败摔落 1d6"
              className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
            />
          </div>
            </>
          )}

          {taskType === 'objective' && (
            <>
          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">任务标题</label>
            <input
              type="text"
              value={objTitle}
              onChange={e => setObjTitle(e.target.value)}
              maxLength={100}
              placeholder="例如：寻回失踪的铁匠"
              className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">任务描述（可选）</label>
            <textarea
              value={objDetail}
              onChange={e => setObjDetail(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="任务目标、线索、注意事项…"
              className="w-full px-2.5 py-2 rounded-lg border text-sm resize-none dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
            />
          </div>

          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">奖励（可选）</label>
              <input
                type="text"
                value={objReward}
                onChange={e => setObjReward(e.target.value)}
                maxLength={200}
                placeholder="如 200gp"
                className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
              />
            </div>
            <div className="flex-1">
              <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">期限 / 备注（可选）</label>
              <input
                type="text"
                value={objDueNote}
                onChange={e => setObjDueNote(e.target.value)}
                maxLength={200}
                placeholder="如三日内"
                className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
              />
            </div>
          </div>
            </>
          )}

          {taskType === 'check' ? (
            <button
              onClick={submit}
              disabled={sending || taskCharIds.size === 0}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
              {sending ? '抛送中…' : taskCharIds.size > 1 ? `抛送检定（${taskCharIds.size} 位）` : '抛送检定'}
            </button>
          ) : (
            <button
              onClick={submitObjective}
              disabled={sending || taskCharIds.size === 0 || !objTitle.trim()}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
              {sending ? '派发中…' : taskCharIds.size > 1 ? `派发任务（${taskCharIds.size} 位）` : '派发任务'}
            </button>
          )}
              </div>

              <div className={activeTab === 'battle' ? '' : 'hidden'}>
                <BattlePushPanel
                  campaignId={campaign?.id}
                  overview={spectateOverview}
                  loading={overviewLoading}
                  onRefresh={refreshOverview}
                />
              </div>

              <div className={activeTab === 'equipment' ? '' : 'hidden'}>
                <EquipmentDeliverPicker
                  characters={boundChars}
                  presetCharacterId={deliverTargetCharId}
                  presetToken={deliverTargetNonce}
                  onDelivered={setNotice}
                />
              </div>

              <div className={activeTab === 'treasure' ? '' : 'hidden'}>
                <TreasureHandoutPicker onDelivered={setNotice} />
              </div>

              <div className={activeTab === 'shop' ? '' : 'hidden'}>
                <ShopComposer onNotice={setNotice} />
              </div>

              <div className={activeTab === 'downtime' ? '' : 'hidden'}>
                <DowntimePanel />
              </div>
            </div>
          </div>
        </div>

        {/* 右列：任务流（我的待办 / 玩家任务追踪 两组分区） */}
        <div className="space-y-4 lg:col-span-5">
          <div className="flex items-end justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold dark:text-text-dark light:text-text-light">
                <ListTodo className="h-4 w-4 text-primary" />
                任务流
              </h2>
              <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">我的待办与玩家任务追踪</p>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-600">
                待办 {dmTodoTotal}
              </span>
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                追踪 {trackingPending}
              </span>
            </div>
          </div>

          {/* ===== 组 A：我的待办（DM 需主动处理） ===== */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 px-0.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600">
                <Gavel className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold dark:text-text-dark light:text-text-light">我的待办</div>
                <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                  需要你裁定、审批或跟进的事项
                </div>
              </div>
            </div>

            {!hasDmTodo && (
              <div className="rounded-lg border border-dashed px-3 py-4 text-center text-xs dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted">
                暂无需要你处理的事项
              </div>
            )}

            {pendingDecisions.length > 0 && (
              <div id="hub-pending-decisions" className="scroll-mt-4">
                <CollapsibleSection
                  title="待我裁定"
                  icon={Gavel}
                  count={pendingDecisions.length}
                  tone="accent"
                  hint="玩家回合中途提交"
                >
                  {pendingDecisions.map(msg => (
                    <DecisionRequestCard
                      key={msg.id}
                      message={msg}
                      payload={msg.payload as DecisionRequestPayload}
                      onResolved={() => inbox.refresh()}
                    />
                  ))}
                </CollapsibleSection>
              </div>
            )}

            {pendingSpells.length > 0 && (
              <div id="hub-pending-spells" className="scroll-mt-4">
                <CollapsibleSection
                  title="待审批施法"
                  icon={Sparkles}
                  count={pendingSpells.length}
                  tone="accent"
                  hint="玩家战斗外施法申报"
                >
                  {pendingSpells.map(msg => (
                    <SpellDeclarationCard
                      key={msg.id}
                      message={msg}
                      payload={msg.payload as SpellCastRequestPayload}
                      result={spellResultById.get(msg.id)}
                      onResolved={() => { inbox.refresh(); outbox.refresh(); }}
                    />
                  ))}
                </CollapsibleSection>
              </div>
            )}

            {pendingChangeRequests > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-lg border p-3 border-amber-500/30 bg-amber-500/5">
                <div className="flex min-w-0 items-center gap-2">
                  <GitPullRequest className="h-4 w-4 shrink-0 text-amber-600" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold dark:text-text-dark light:text-text-light">角色卡变更待审批</div>
                    <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      {pendingChangeRequests} 份玩家提交的变更待你批准 / 驳回
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => navigate('/characters')}
                  className="shrink-0 rounded-lg bg-amber-500/15 px-2.5 py-1.5 text-xs text-amber-600 transition-colors hover:bg-amber-500/25"
                >
                  去审批
                </button>
              </div>
            )}

            {overdueTaskCount > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-lg border p-3 border-amber-500/30 bg-amber-500/5">
                <div className="flex min-w-0 items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold dark:text-text-dark light:text-text-light">任务待跟进</div>
                    <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      {overdueTaskCount} 项任务发出超过 1 小时仍无回应，可催办或撤回
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => scrollToSection('hub-pending-tasks')}
                  className="shrink-0 rounded-lg bg-amber-500/15 px-2.5 py-1.5 text-xs text-amber-600 transition-colors hover:bg-amber-500/25"
                >
                  查看
                </button>
              </div>
            )}

            {activeGrowthTasks.length > 0 && (
              <div id="hub-growth" className="scroll-mt-4">
                <CollapsibleSection title="待审成长任务" icon={History} count={activeGrowthTasks.length} tone="amber" hint="玩家升级抉择待你确认">
                  <div className="space-y-2">
                    {activeGrowthTasks.map((task) => (
                      <GrowthTaskCard
                        key={task.id}
                        task={task}
                        characterName={task.characterName}
                        mode="dm"
                        onOpen={setReviewTask}
                      />
                    ))}
                  </div>
                </CollapsibleSection>
              </div>
            )}

            {closedDecisions.length > 0 && (
              <CollapsibleSection
                title="裁定记录"
                icon={History}
                count={closedDecisions.length}
                defaultOpen={false}
                pageSize={5}
                hint="已裁定 / 已撤回"
              >
                {closedDecisions.map(msg => (
                  <DecisionRequestCard
                    key={msg.id}
                    message={msg}
                    payload={msg.payload as DecisionRequestPayload}
                    onResolved={() => inbox.refresh()}
                  />
                ))}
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
                  <SpellDeclarationCard
                    key={msg.id}
                    message={msg}
                    payload={msg.payload as SpellCastRequestPayload}
                    result={spellResultById.get(msg.id)}
                    onResolved={() => { inbox.refresh(); outbox.refresh(); }}
                  />
                ))}
              </CollapsibleSection>
            )}
          </section>

          {/* ===== 组 B：玩家任务追踪（DM 发出、等玩家响应） ===== */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 px-0.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ClipboardCheck className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold dark:text-text-dark light:text-text-light">玩家任务追踪</div>
                <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                  你发出、等玩家答复 / 完成的任务
                </div>
              </div>
            </div>

            {!hasTracking && (
              <div className="rounded-lg border border-dashed px-3 py-4 text-center text-xs dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted">
                还没有发出任务，用左侧「发起任务」投送检定或目标委托
              </div>
            )}

            {pendingTaskItems.length > 0 && (
              <div id="hub-pending-tasks" className="scroll-mt-4">
                <CollapsibleSection
                  title="任务 · 待答复"
                  icon={ClipboardList}
                  count={pendingTaskItems.length}
                  tone="amber"
                  hint={overdueTaskCount > 0 ? `检定请求与目标委托 · ${overdueTaskCount} 项超 1 小时未响应` : '检定请求与目标委托'}
                >
                  {pendingTaskItems.map(renderTaskItem)}
                </CollapsibleSection>
              </div>
            )}

            {closedTaskItems.length > 0 && (
              <CollapsibleSection
                title="任务记录"
                icon={ListChecks}
                count={closedTaskItems.length}
                defaultOpen={false}
                pageSize={5}
                hint="已答复 / 已完成 / 已撤回"
              >
                {closedTaskItems.map(renderTaskItem)}
              </CollapsibleSection>
            )}
          </section>
        </div>
      </div>
      {reviewTask && (
        <GrowthTaskReview
          task={reviewTask}
          onClose={() => setReviewTask(null)}
          onChanged={() => setReviewTask(growthTaskStore.get(reviewTask.id))}
        />
      )}
      </>
      )}
    </div>
  );
}

/** DM 端决策点卡：玩家回合中途提交的裁定请求（批准/驳回 + 理由） */
function DecisionRequestCard({
  message,
  payload,
  onResolved,
}: {
  message: TableMessage;
  payload: DecisionRequestPayload;
  onResolved: () => void;
}) {
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  /** 手作审批通过：把声明数据激活为隔离态计划（写入当前休整场景剧情弧） */
  const activateDowntimeCraft = async (): Promise<void> => {
    const craft = payload.downtimeCraft;
    if (!craft) throw new Error('审批数据缺失（downtimeCraft）');
    const sceneId = storyNowStore.get().sceneId;
    if (!sceneId) throw new Error('当前没有进行中的场景，无法激活计划');
    await storyStore.pull();
    const arc = findArcOfScene(storyStore.getAll(), sceneId);
    if (!arc) throw new Error('当前场景不在剧情线中，无法激活计划');
    const scene = arc.chapters.flatMap(ch => ch.scenes).find(s => s.id === sceneId);
    if (!scene || scene.sceneType !== 'downtime') throw new Error('当前场景不是休整场景，无法激活计划');
    const dt = scene.downtimeInfo ?? {};
    if (dt.portalOpen !== true) throw new Error('休整期入口已关闭，无法激活计划');
    const isolations = { ...(dt.isolations ?? {}) };
    const existing = isolations[payload.characterId];
    if (existing?.plan && (existing.plan.status === 'pendingApproval' || existing.plan.status === 'active')) {
      throw new Error('该角色已有进行中的休整计划，请先撤回后再批准');
    }
    const plan = {
      activityId: craft.activityId,
      kind: 'crafting' as const,
      targetText: craft.targetText,
      ...(craft.targetItemId ? { targetItemId: craft.targetItemId } : {}),
      workdayCost: craft.workdayCost,
      ...(craft.dailyCostGp ? { dailyCostGp: craft.dailyCostGp } : {}),
      progressWorkdays: 0,
      recuperationCounter: 0,
      recuperationPending: false,
      declaredAt: Date.now(),
      status: 'active' as const,
    };
    isolations[payload.characterId] = {
      characterId: payload.characterId,
      isolated: true,
      timerDays: existing?.timerDays ?? 0,
      entries: existing?.entries ?? [],
      plan,
      planHistory: existing?.planHistory ?? [],
    };
    const nextArc = updateScene(arc, sceneId, { downtimeInfo: { ...dt, isolations } });
    await storyStore.saveArc(nextArc);
    pushCharacterLog(payload.characterId, {
      category: 'growth',
      kind: 'downtime_plan_active',
      title: `休整计划激活：${craft.targetText}`,
      detail: `手作审批通过（DM 批准）· 需 ${craft.workdayCost} 个工日`,
    });
  };

  const resolve = async (approved: boolean) => {
    setSending(true);
    setError('');
    try {
      // 手作审批通过时先激活计划；激活失败中止裁定，让 DM 处理冲突后重试
      if (approved && payload.decisionKind === 'downtime_craft') {
        await activateDowntimeCraft();
      }
      await api.sendDecisionResult({ replyTo: message.id, approved, reason: reason.trim() || undefined });
      onResolved();
    } catch (e: any) {
      setError(e?.message || '裁定失败，请重试');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-xl border p-4 border-accent/40 dark:bg-card-dark light:bg-card-light">
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="text-sm font-bold dark:text-text-dark light:text-text-light flex items-center gap-1.5">
          <Gavel className="w-4 h-4 text-accent" />
          {payload.characterName} · 请求裁定：{payload.decisionLabel}
        </div>
        {message.status === 'pending' && (
          <span className="flex items-center gap-1 text-xs text-amber-500 shrink-0">
            <Hourglass className="w-3.5 h-3.5" />
            等待裁定
          </span>
        )}
        {message.status === 'answered' && <span className="text-xs text-emerald-500 shrink-0">已裁定</span>}
        {message.status === 'cancelled' && (
          <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">已撤回</span>
        )}
      </div>
      {payload.note && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-2">{payload.note}</div>
      )}
      {payload.decisionKind === 'downtime_craft' && payload.downtimeCraft && (
        <div className="rounded-lg border border-accent/30 bg-accent/5 p-2 mb-2 space-y-1">
          <div className="text-xs font-medium dark:text-text-dark light:text-text-light">
            手作目标：{payload.downtimeCraft.targetText}
            {payload.downtimeCraft.targetItemId && <span className="ml-1.5 text-[10px] text-gray-400">（绑定条目完成自动发放）</span>}
          </div>
          <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
            需 {payload.downtimeCraft.workdayCost} 个工日
            {payload.downtimeCraft.dailyCostGp ? ` · 每日 ${payload.downtimeCraft.dailyCostGp} gp` : ''}
          </div>
          <DowntimeCraftTools characterId={payload.characterId} />
        </div>
      )}
      <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
        {new Date(message.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
      </div>
      {message.status === 'pending' && (
        <div className="mt-2 space-y-2">
          <input
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder="裁定理由（可选，回传给玩家）"
            className="w-full px-2.5 py-1.5 rounded-lg border text-xs dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
          />
          <div className="flex items-center gap-2">
            <button
              onClick={() => resolve(true)}
              disabled={sending}
              className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 transition-colors disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              批准
            </button>
            <button
              onClick={() => resolve(false)}
              disabled={sending}
              className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-red-500/15 text-red-500 hover:bg-red-500/25 transition-colors disabled:opacity-50"
            >
              <X className="w-3.5 h-3.5" />
              驳回
            </button>
            {error && <span className="text-xs text-red-500">{error}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

/** 圆桌「剧情」页：现在帷幕面板 + 放映视图 + 去剧情工作台编辑入口 */
function StoryPage() {
  const { current: campaign } = useCampaign();
  const navigate = useNavigate();
  const [arcs, setArcs] = useState<StoryArc[]>([]);
  const [now, setNow] = useState<StoryNow>(() => storyNowStore.get());

  useEffect(() => {
    setArcs(storyStore.getAll());
    const unsub = storyStore.subscribe(() => setArcs(storyStore.getAll()));
    const unsubNow = storyNowStore.subscribe(() => setNow(storyNowStore.get()));
    void storyStore.pull().catch(() => undefined);
    return () => { unsub(); unsubNow(); };
  }, [campaign?.id]);

  return (
    <div className="space-y-3">
      <StoryNowBar arcs={arcs} onOpenScene={() => navigate('/story')} />
      <div className="rounded-xl border p-3 sm:p-4 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
        <StoryProjector arcs={arcs} now={now} editingSceneId="" onMoveScene={sid => storyNowStore.update({ sceneId: sid })} />
        <div className="text-right">
          <Link className="text-xs text-primary hover:underline" to="/story">
            去剧情工作台编辑场景与连接 →
          </Link>
        </div>
      </div>
    </div>
  );
}

/** DM 端结果卡：d20 明细 + 加值 + 应用值 + 判定 */
function ResultCard({ result }: { result: CheckResultPayload }) {
  return (
    <div className="mt-2 rounded-lg p-3 dark:bg-bg-dark light:bg-bg-light-2 space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="dark:text-text-dark-muted light:text-text-light-muted">
          d20{result.d20s.length > 1 ? `（${result.d20s.join(' / ')}，${result.rollMode === 'advantage' ? '优势取高' : '劣势取低'}）` : ''}
        </span>
        <span className="text-primary font-bold font-mono">{result.d20Kept}</span>
      </div>
      {result.modeReasons.length > 0 && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
          优劣势：{result.modeReasons.join('；')}
        </div>
      )}
      {result.bonuses.map((b, i) => (
        <div key={i} className="flex items-center justify-between text-xs">
          <span className="dark:text-text-dark-muted light:text-text-light-muted">{b.label}</span>
          <span className="text-primary font-bold font-mono">{fmt(b.value)}</span>
        </div>
      ))}
      <div className="flex items-center justify-between text-xs border-t dark:border-border-dark light:border-border-light pt-1">
        <span className="font-medium dark:text-text-dark light:text-text-light">应用值</span>
        <span className="text-accent font-bold font-mono text-sm">{result.appliedValue}</span>
      </div>
      {result.autoOutcome && (
        <div className={`text-xs font-bold ${result.autoOutcome === 'success' ? 'text-emerald-500' : 'text-red-500'}`}>
          {result.autoOutcome === 'success' ? '判定：成功' : '判定：失败'}
        </div>
      )}

    </div>
  );
}
