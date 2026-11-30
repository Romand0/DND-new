// DM 圆桌页：环形桌面 + 任务流 + 搜索入口 + 跳转卡
import { useState, useEffect, useMemo, useCallback } from 'react';
import { Send, Ban, Dices, Inbox, Hourglass, Eye, Gavel, Check, X, History, ListChecks, Sparkles, ScrollText, Shield, Skull, Settings, Swords, ListTodo } from 'lucide-react';
import type { TableMessage, CheckRequestPayload, CheckResultPayload, CheckKind, DcMode, DecisionRequestPayload } from '@/types/roundTable';
import type { SpellCastRequestPayload, SpellCastDecisionPayload } from '@/types/spellCast';
import { SKILL_LABELS, ABILITY_LABELS } from '@/types/roundTable';
import { useRoundTableInbox } from '@/hooks/useRoundTableInbox';
import type { BoundCharacterInfo } from '@/types/roundTable';
import type { CampaignMember } from '@/types/campaign';
import type { GrowthTask } from '@/types/growthTask';
import combatStore from '@/data/combatStore';
import growthTaskStore from '@/data/growthTaskStore';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import TableRing, { type TableDeliverable, type TableSeat } from '@/components/roundtable/TableRing';
import CollapsibleSection from '@/components/roundtable/CollapsibleSection';
import SearchEntry from '@/components/roundtable/SearchEntry';
import JumpCard from '@/components/roundtable/JumpCard';
import SpellDeclarationCard from '@/components/roundtable/SpellDeclarationCard';
import GrowthTaskCard from '@/components/growth/GrowthTaskCard';
import GrowthTaskReview from '@/components/growth/GrowthTaskReview';
import { useActiveSpectateRooms } from '@/hooks/useSpectatePresence';
import * as api from '@/lib/api';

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

const scrollToSection = (id: string) => {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

export default function RoundTable() {
  const inbox = useRoundTableInbox();
  const outbox = useRoundTableInbox({ outbox: true });
  const { current: campaign } = useCampaign();
  const { user } = useAuth();
  const { rooms: activeRooms, refresh: refreshActiveSpectate } = useActiveSpectateRooms(campaign?.id, Boolean(user));

  const [boundChars, setBoundChars] = useState<BoundCharacterInfo[]>([]);
  const [members, setMembers] = useState<CampaignMember[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [charId, setCharId] = useState('');
  const [checkKind, setCheckKind] = useState<CheckKind>('ability');
  const [checkKey, setCheckKey] = useState<AbilityKeyStr>('strength');
  const [dcText, setDcText] = useState('15');
  const [dcMode, setDcMode] = useState<DcMode>('open');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // 战斗投送：本机战斗记录（未封存），发送前重读保证最新
  const [combats, setCombats] = useState(() => combatStore.getAll());
  const [spectateRecordId, setSpectateRecordId] = useState('');
  const [growthTasks, setGrowthTasks] = useState<GrowthTask[]>(() => growthTaskStore.getAll());
  const [reviewTask, setReviewTask] = useState<GrowthTask | null>(null);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const usableCombats = combats.filter(c => !c.settledAt);

  useEffect(() => {
    void growthTaskStore.refresh();
    return growthTaskStore.subscribe(() => setGrowthTasks(growthTaskStore.getAll()));
  }, []);

  useEffect(() => {
    api.fetchBoundCharacters()
      .then(res => setBoundChars((res.characters ?? []) as BoundCharacterInfo[]))
      .catch(e => setError(e?.message || '加载绑定角色失败'));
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

  const handleSeatDeliver = useCallback((kind: TableDeliverable, seat: TableSeat) => {
    if (kind !== 'check') {
      setNotice('任务与物资投送将在圆桌后续阶段接入');
      return;
    }
    if (!seat.characterId) {
      setError(`${seat.username} 未绑定角色卡，无法发起检定`);
      return;
    }
    setError('');
    setSelectedUserId(seat.userId);
    setCharId(seat.characterId);
    setNotice(`检定目标已选中：${seat.username} · ${seat.characterName}`);
    document.getElementById('check-composer')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const handleSeatSelect = useCallback((seat: TableSeat) => {
    setSelectedUserId(seat.userId);
    if (seat.characterId) {
      setCharId(seat.characterId);
      setError('');
    }
  }, []);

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
  const { requests, resultById, decisions } = useMemo(() => {
    const rbs = new Map<string, TableMessage & { payload: CheckResultPayload }>();
    for (const m of inbox.messages) {
      if (m.type === 'check_result') {
        rbs.set((m.payload as CheckResultPayload).replyTo, m as TableMessage & { payload: CheckResultPayload });
      }
    }
    const reqs = outbox.messages.filter(m => m.type === 'check_request').sort((a, b) => b.createdAt - a.createdAt);
    // 决策点：DM 是 decision_request 的收件人（玩家回合中途提交的裁定请求）
    const decs = inbox.messages.filter(m => m.type === 'decision_request').sort((a, b) => b.createdAt - a.createdAt);
    return { requests: reqs, resultById: rbs, decisions: decs };
  }, [inbox.messages, outbox.messages]);

  const pendingChecks = useMemo(() => requests.filter(m => m.status === 'pending'), [requests]);
  const closedChecks = useMemo(() => requests.filter(m => m.status !== 'pending'), [requests]);
  const pendingDecisions = useMemo(() => decisions.filter(m => m.status === 'pending'), [decisions]);
  const closedDecisions = useMemo(() => decisions.filter(m => m.status !== 'pending'), [decisions]);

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
  const pendingTotal = activeGrowthTasks.length + pendingSpells.length + pendingDecisions.length + pendingChecks.length;
  const hasHistory = closedChecks.length + closedDecisions.length + closedSpells.length > 0;
  const hasTaskContent = pendingTotal > 0 || activeRooms.length > 0 || hasHistory;

  const submit = useCallback(async () => {
    const char = boundChars.find(c => c.id === charId);
    if (!char) { setError('请选择目标角色'); return; }
    const dc = parseInt(dcText, 10);
    if (!Number.isFinite(dc) || dc < 1 || dc > 30) { setError('DC 需为 1-30 的数值'); return; }
    setSending(true);
    setError('');
    setNotice('');
    try {
      await api.sendCheckRequest({
        characterId: charId,
        checkKind,
        checkKey,
        checkLabel: selectedLabel,
        dc,
        dcMode,
        note: note.trim(),
      });
      setNotice(`已抛送：${char.name} · ${selectedLabel} · DC ${dc}`);
      setNote('');
      outbox.refresh();
    } catch (e: any) {
      setError(e?.message || '抛送失败，请重试');
    } finally {
      setSending(false);
    }
  }, [boundChars, charId, checkKind, checkKey, selectedLabel, dcText, dcMode, note, outbox]);

  const cancel = useCallback(async (messageId: string) => {
    try {
      await api.cancelCheckRequest(messageId);
      outbox.refresh();
    } catch (e: any) {
      setError(e?.message || '撤回失败');
    }
  }, [outbox]);

  const endSpectate = useCallback(async (roomId: string) => {
    try {
      await api.cancelSpectateRoom(roomId);
      setNotice('已结束该场战斗投送');
      refreshActiveSpectate();
    } catch (e: any) {
      setError(e?.message || '结束投送失败');
    }
  }, [refreshActiveSpectate]);

  // 投送当前战斗：把收件人的「当前房间」切换为本场（每人同时只在一场）
  const sendSpectate = useCallback(async () => {
    const record = combatStore.get(spectateRecordId);
    if (!record) { setError('请选择要抛送的战斗'); return; }
    setSendingInvite(true);
    setError('');
    setNotice('');
    try {
      setCombats(combatStore.getAll());
      const res = await api.sendSpectateInvite({
        roomId: `combat-${record.id}`,
        title: record.title,
        campaignId: campaign?.id || undefined,
      });
      setNotice(`已将 ${res.recipients} 名玩家切换到「${record.title}」观战`);
      refreshActiveSpectate();
    } catch (e: any) {
      setError(e?.message || '抛送失败，请重试');
    } finally {
      setSendingInvite(false);
    }
  }, [spectateRecordId, campaign, refreshActiveSpectate]);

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
            抛送检定与战斗观战，处理成长任务和战斗外施法审批
            {(inbox.connectionLost || outbox.connectionLost) && <span className="ml-2 text-xs text-red-500">（连接中断，重试中）</span>}
          </p>
        </div>
        <button
          type="button"
          onClick={() => { inbox.refresh(); outbox.refresh(); refreshActiveSpectate(); }}
          className="rounded-lg border px-2.5 py-1.5 text-xs transition-colors hover:text-primary dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted"
        >
          刷新
        </button>
      </div>

      <SearchEntry />

      <div className="flex gap-2 overflow-x-auto pb-1">
        <JumpCard
          icon={Dices}
          title="发起检定"
          subtitle="属性 / 技能 / 豁免"
          onClick={() => {
            setComposerOpen(true);
            setTimeout(() => scrollToSection('check-composer'), 0);
          }}
        />
        <JumpCard
          icon={Swords}
          title="当前战斗"
          subtitle={activeRooms.length > 0 ? `${activeRooms.length} 场投送中` : '进入战斗工作台'}
          badge={activeRooms.length || undefined}
          tone="emerald"
          to="/combat"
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
          icon={Hourglass}
          title="等待答复"
          subtitle="已抛送的检定"
          badge={pendingChecks.length || undefined}
          tone="amber"
          disabled={pendingChecks.length === 0}
          onClick={() => scrollToSection('hub-pending-checks')}
        />
        <JumpCard icon={Shield} title="装备库" subtitle="武器、护甲、魔法物品" to="/equipment" />
        <JumpCard icon={Sparkles} title="法术库" subtitle="环阶、学派与材料" to="/spells" />
        <JumpCard icon={Skull} title="怪物图鉴" subtitle="挑战等级与属性" to="/monsters" />
        <JumpCard icon={Settings} title="账号绑定" subtitle="为玩家绑定角色卡" to="/settings/accounts" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左列：环形桌面 + 发起面板 */}
        <div className="space-y-3 lg:col-span-7">
          <div className="rounded-xl border p-3 sm:p-4 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
            <TableRing
              seats={ringSeats}
              selectedUserId={selectedUserId}
              onSelectSeat={handleSeatSelect}
              onDeliver={handleSeatDeliver}
            />
          </div>

          <CollapsibleSection
            title="发起检定与战斗投送"
            icon={Dices}
            id="check-composer"
            defaultOpen={false}
            open={composerOpen}
            onToggle={setComposerOpen}
          >
            <div className="space-y-3">
          <div>
            <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">目标角色（已绑定玩家账号）</label>
            <select
              value={charId}
              onChange={e => {
                const next = e.target.value;
                setCharId(next);
                setSelectedUserId(boundChars.find(c => c.id === next)?.boundUserId || '');
              }}
              className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
            >
              <option value="">选择角色…</option>
              {boundChars.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}（{c.boundUserName}）
                </option>
              ))}
            </select>
            {boundChars.length === 0 && (
              <div className="text-xs mt-1 text-amber-500">
                暂无已绑定角色，请先在 设置 → 账户一览 为玩家账号绑定角色卡
              </div>
            )}
          </div>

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

          {error && <div className="text-xs rounded-lg p-2.5 bg-red-500/10 text-red-500">{error}</div>}
          {notice && <div className="text-xs rounded-lg p-2.5 bg-emerald-500/10 text-emerald-500">{notice}</div>}

          <button
            onClick={submit}
            disabled={sending || !charId}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Send className="w-4 h-4" />
            {sending ? '抛送中…' : '抛送检定'}
          </button>

          {/* 战斗投送：把收件人的当前观战房间切换为本场 */}
          <div className="border-t pt-3 space-y-2 dark:border-border-dark light:border-border-light">
            <div className="text-sm font-medium dark:text-text-dark light:text-text-light flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-emerald-500" />
              投送当前战斗
            </div>
            <select
              value={spectateRecordId}
              onChange={e => setSpectateRecordId(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
            >
              <option value="">选择战斗…</option>
              {usableCombats.map(c => (
                <option key={c.id} value={c.id}>
                  {c.title}（{c.combatants.length} 名参战者{c.mode === 'playback' ? ' · 放映中' : ''}）
                </option>
              ))}
            </select>
            {usableCombats.length === 0 && (
              <div className="text-xs mt-1 text-amber-500">暂无未结算的战斗记录，先在战斗页创建</div>
            )}
            <button
              onClick={sendSpectate}
              disabled={sendingInvite || !spectateRecordId}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm hover:bg-emerald-600/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Eye className="w-4 h-4" />
              {sendingInvite ? '投送中…' : '投送当前战斗'}
            </button>
            <div className="text-[11px] leading-relaxed dark:text-text-dark-muted light:text-text-light-muted">
              玩家同一时间只处于一场战斗；再次投送会把名单切换到本场。
            </div>
          </div>
            </div>
          </CollapsibleSection>
        </div>

        {/* 右列：任务流 */}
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

          {!hasTaskContent && (
            <div className="rounded-xl border p-10 text-center dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
              <Inbox className="mx-auto h-10 w-10 opacity-40 dark:text-text-dark-muted light:text-text-light-muted" />
              <div className="mt-3 text-sm dark:text-text-dark-muted light:text-text-light-muted">
                暂无待办，使用左侧面板发起检定或投送战斗
              </div>
            </div>
          )}

          <>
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

              {pendingChecks.length > 0 && (
                <div id="hub-pending-checks" className="scroll-mt-4">
                <CollapsibleSection
                  title="等待玩家答复"
                  icon={Hourglass}
                  count={pendingChecks.length}
                  tone="amber"
                  hint="检定请求已抛送"
                >
                  {pendingChecks.map(renderCheckCard)}
                </CollapsibleSection>
                </div>
              )}

              {activeRooms.length > 0 && (
                <div id="hub-active-rooms" className="scroll-mt-4">
                <CollapsibleSection
                  title="当前战斗投送"
                  icon={Eye}
                  count={activeRooms.length}
                  tone="emerald"
                  hint="玩家同一时间只在一场"
                >
                  {activeRooms.map(room => (
                    <div
                      key={room.roomId}
                      className="flex items-center justify-between gap-2 rounded-lg border p-3 dark:border-border-dark light:border-border-light"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold dark:text-text-dark light:text-text-light">
                          {room.title}
                        </div>
                        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                          {room.recipients} 名玩家 · {new Date(room.updatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div className="truncate font-mono text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                          {room.roomId}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => endSpectate(room.roomId)}
                        className="flex shrink-0 items-center gap-1 rounded-lg bg-red-500/10 px-2 py-1 text-xs text-red-500 hover:bg-red-500/20"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        结束投送
                      </button>
                    </div>
                  ))}
                </CollapsibleSection>
                </div>
              )}

              {closedChecks.length > 0 && (
                <CollapsibleSection
                  title="检定记录"
                  icon={ListChecks}
                  count={closedChecks.length}
                  defaultOpen={false}
                  pageSize={5}
                  hint="已答复 / 已撤回"
                >
                  {closedChecks.map(renderCheckCard)}
                </CollapsibleSection>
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
            </>
        </div>
      </div>
      {reviewTask && (
        <GrowthTaskReview
          task={reviewTask}
          onClose={() => setReviewTask(null)}
          onChanged={() => setReviewTask(growthTaskStore.get(reviewTask.id))}
        />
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

  const resolve = async (approved: boolean) => {
    setSending(true);
    setError('');
    try {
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
