import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, Hammer, Plus, RefreshCw, Search, Package, Inbox, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGoBack } from '@/hooks/useGoBack';
import EquipmentEditor from '@/components/EquipmentEditor';
import SpellEditor from '@/components/SpellEditor';
import AbilityEditor from '@/components/workshop/AbilityEditor';
import FlowBindingPicker from '@/components/workshop/FlowBindingPicker';
import WorkshopSubmissionCard from '@/components/workshop/WorkshopSubmissionCard';
import ReviewPanel from '@/components/workshop/ReviewPanel';
import workshopStore from '@/data/workshopStore';
import { equipmentStore } from '@/data/equipmentStore';
import { spellStore } from '@/data/spellStore';
import type { EquipmentItem } from '@/types/equipment';
import type { Spell } from '@/types/spell';
import type { FlowDefinition } from '@/types/flow';
import type { WorkshopAbility, WorkshopStatus, WorkshopSubmission } from '@/types/workshop';

const STATUS_TABS: { value: 'all' | WorkshopStatus; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'draft', label: '草稿' },
  { value: 'pending', label: '待审核' },
  { value: 'published', label: '已发布' },
  { value: 'rejected', label: '已驳回' },
  { value: 'withdrawn', label: '已撤回' },
];

export default function Workshop() {
  const goBack = useGoBack('/inventory');
  const { user } = useAuth();
  const { current } = useCampaign();
  const actor = { userId: user?.id ?? '', isDM: true };

  const [submissions, setSubmissions] = useState<WorkshopSubmission[]>([]);
  const [equipments, setEquipments] = useState<EquipmentItem[]>([]);
  const [archivedTargetIds, setArchivedTargetIds] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState<'all' | WorkshopStatus>('all');
  const [librarySearch, setLibrarySearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<WorkshopSubmission | null>(null);
  const [editingItem, setEditingItem] = useState<EquipmentItem | undefined>(undefined);
  const [reviewTarget, setReviewTarget] = useState<WorkshopSubmission | null>(null);
  const [abilityEditorOpen, setAbilityEditorOpen] = useState(false);
  const [editingAbilityDraft, setEditingAbilityDraft] = useState<WorkshopSubmission | null>(null);
  const [editingAbility, setEditingAbility] = useState<WorkshopAbility | null>(null);
  const [spellEditorOpen, setSpellEditorOpen] = useState(false);
  const [editingSpellDraft, setEditingSpellDraft] = useState<WorkshopSubmission | null>(null);
  const [editingSpell, setEditingSpell] = useState<Spell | undefined>(undefined);
  const [flowBindingTarget, setFlowBindingTarget] = useState<WorkshopSubmission | null>(null);

  const load = async () => {
    setError('');
    setLoading(true);
    try {
      const [subs, items, spells, abilities] = await Promise.all([
        workshopStore.fetchAll(),
        equipmentStore.fetchAll(true),
        spellStore.fetchAll(true),
        workshopStore.fetchAbilities(true),
      ]);
      setSubmissions(subs);
      setEquipments(items);
      const archived = new Set<string>();
      for (const item of items) {
        if ((item as any).workshop?.archived) archived.add(item.id);
      }
      for (const spell of spells) {
        if ((spell as any).workshop?.archived) archived.add(spell.id);
      }
      for (const ability of abilities) {
        if (ability.archived) archived.add(ability.id);
      }
      setArchivedTargetIds(archived);
    } catch (e: any) {
      setError(e.message || '加载失败');
      setSubmissions(workshopStore.getAll({ kind: 'equipment' }));
      setEquipments(equipmentStore.getAll());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    return workshopStore.subscribe(() => {
      setSubmissions(workshopStore.getAll({ kind: 'equipment' }));
    });
  }, []);

  const equipmentSubmissions = useMemo(
    () => submissions.filter((s) => s.kind === 'equipment'),
    [submissions],
  );

  const abilitySubmissions = useMemo(
    () => submissions.filter((s) => s.kind === 'ability'),
    [submissions],
  );

  const filteredSubmissions = useMemo(() => {
    if (statusFilter === 'all') return submissions;
    return submissions.filter((s) => s.status === statusFilter);
  }, [submissions, statusFilter]);

  const pendingCount = submissions.filter((s) => s.status === 'pending').length;

  const filteredLibrary = useMemo(() => {
    const q = librarySearch.trim();
    const list = q
      ? equipments.filter((e) => e.name.includes(q) || (e.subtype ?? '').includes(q))
      : equipments;
    return list.slice(0, 40);
  }, [equipments, librarySearch]);

  const refreshLibrary = async () => {
    const items = await equipmentStore.fetchAll();
    setEquipments(items);
  };

  const openDraft = (draft: WorkshopSubmission) => {
    if (draft.kind === 'ability') {
      setEditingAbilityDraft(draft);
      setEditingAbility(draft.payload as WorkshopAbility);
      setAbilityEditorOpen(true);
      return;
    }
    if (draft.kind === 'spell') {
      setEditingSpellDraft(draft);
      setEditingSpell(draft.payload as Spell);
      setSpellEditorOpen(true);
      return;
    }
    setEditingDraft(draft);
    setEditingItem(draft.payload as EquipmentItem);
    setEditorOpen(true);
  };

  const openNew = () => {
    setEditingDraft(null);
    setEditingItem(undefined);
    setEditorOpen(true);
  };

  const openNewSpell = () => {
    setEditingSpellDraft(null);
    setEditingSpell(undefined);
    setSpellEditorOpen(true);
  };

  const openNewAbility = () => {
    setEditingAbilityDraft(null);
    setEditingAbility(null);
    setAbilityEditorOpen(true);
  };

  const openLibraryItem = async (item: EquipmentItem) => {
    const seedKey = item.seedId ?? (equipmentStore.isSeedItem(item.id) ? item.id : null);
    const existingDraft = equipmentSubmissions.find(
      (s) =>
        s.status === 'draft' &&
        (seedKey ? s.seedId === seedKey : s.targetId === item.id),
    );
    if (existingDraft) {
      openDraft(existingDraft);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const draft = await workshopStore.createDraft({
        kind: 'equipment',
        title: item.name,
        payload: item,
        targetId: item.id,
        seedId: seedKey,
      });
      openDraft(draft);
    } catch (e: any) {
      setError(e.message || '创建草稿失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEquipment = async (item: EquipmentItem) => {
    setSaving(true);
    setError('');
    try {
      if (editingDraft) {
        await workshopStore.saveDraft(editingDraft.id, { title: item.name, payload: item });
      } else {
        const seedKey = item.seedId ?? (equipmentStore.isSeedItem(item.id) ? item.id : null);
        await workshopStore.createDraft({
          kind: 'equipment',
          title: item.name,
          payload: item,
          targetId: seedKey ? undefined : item.id,
          seedId: seedKey,
        });
      }
      setEditorOpen(false);
      setEditingDraft(null);
      setEditingItem(undefined);
      await load();
    } catch (e: any) {
      setError(e.message || '保存草稿失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAbility = async (ability: WorkshopAbility) => {
    setSaving(true);
    setError('');
    try {
      if (editingAbilityDraft) {
        await workshopStore.saveDraft(editingAbilityDraft.id, { title: ability.name, payload: ability });
      } else {
        await workshopStore.createDraft({
          kind: 'ability',
          title: ability.name,
          payload: ability,
          seedId: null,
        });
      }
      setAbilityEditorOpen(false);
      setEditingAbilityDraft(null);
      setEditingAbility(null);
      await load();
    } catch (e: any) {
      setError(e.message || '保存技能模板失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSpell = async (spell: Spell) => {
    setSaving(true);
    setError('');
    try {
      if (editingSpellDraft) {
        await workshopStore.saveDraft(editingSpellDraft.id, { title: spell.name, payload: spell });
      } else {
        await workshopStore.createDraft({ kind: 'spell', title: spell.name, payload: spell });
      }
      setSpellEditorOpen(false);
      setEditingSpellDraft(null);
      setEditingSpell(undefined);
      await load();
    } catch (e: any) {
      setError(e.message || '保存法术失败');
    } finally {
      setSaving(false);
    }
  };

  const handleBindFlow = async (flow: FlowDefinition | null) => {
    if (!flowBindingTarget) return;
    setSaving(true);
    setError('');
    try {
      await workshopStore.saveDraft(flowBindingTarget.id, { flowPayload: flow ?? null });
      setFlowBindingTarget(null);
      await load();
    } catch (e: any) {
      setError(e.message || '绑定流程失败');
    } finally {
      setSaving(false);
    }
  };

  const runAction = async (fn: () => Promise<unknown>, message: string) => {
    setSaving(true);
    setError('');
    try {
      await fn();
      await refreshLibrary();
      await load();
    } catch (e: any) {
      setError(e.message || message);
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = (submission: WorkshopSubmission) =>
    runAction(() => workshopStore.publish(submission.id), '发布失败');

  const handleSubmit = (submission: WorkshopSubmission) =>
    runAction(() => workshopStore.submit(submission.id), '提交失败');

  const handleWithdraw = (submission: WorkshopSubmission) =>
    runAction(() => workshopStore.withdraw(submission.id), '撤回失败');

  const handleRevise = async (submission: WorkshopSubmission) => {
    setSaving(true);
    setError('');
    try {
      const draft = await workshopStore.createDraft({
        kind: submission.kind,
        title: submission.title,
        payload: submission.payload,
        flowPayload: submission.flowPayload,
        targetId: submission.targetId,
        seedId: submission.seedId,
        revisionOf: submission.id,
      });
      openDraft(draft);
    } catch (e: any) {
      setError(e.message || '创建修订失败');
    } finally {
      setSaving(false);
    }
  };

  const handleResetSeed = (submission: WorkshopSubmission) => {
    if (!submission.seedId) return;
    if (!window.confirm('恢复种子会删除本团组对该条目的覆盖，确定继续？')) return;
    runAction(
      () => workshopStore.resetSeed('equipment', submission.seedId!),
      '恢复种子失败',
    );
  };

  const handleArchive = (submission: WorkshopSubmission) => {
    runAction(
      () => workshopStore.archiveItem(submission.kind, submission.targetId),
      '归档失败',
    );
  };

  const handleUnarchive = (submission: WorkshopSubmission) => {
    runAction(
      () => workshopStore.unarchiveItem(submission.kind, submission.targetId),
      '恢复失败',
    );
  };

  const handleDeleteItem = (submission: WorkshopSubmission) => {
    if (!window.confirm(`永久删除「${submission.title}」？此操作不可恢复，建议优先归档。`)) return;
    runAction(
      () => workshopStore.deleteItem(submission.kind, submission.targetId),
      '删除失败',
    );
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <button onClick={goBack} className="p-2 rounded-lg hover:bg-white/10 dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2">
          <Hammer className="w-6 h-6 text-primary" />
          <h1 className="text-2xl font-bold dark:text-text-dark light:text-text-light">创意工坊</h1>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="p-2 rounded-lg hover:bg-white/10 dark:text-text-dark light:text-text-light disabled:opacity-50 light:hover:bg-bg-light-3"
          title="刷新"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={openNewSpell}
            disabled={saving || !current}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary hover:text-primary disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" /> 新建法术
          </button>
          <button
            onClick={openNewAbility}
            disabled={saving || !current}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary hover:text-primary disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" /> 新建技能模板
          </button>
          <button
            onClick={openNew}
            disabled={saving || !current}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white hover:bg-primary-dark disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> 新建设备
          </button>
        </div>
      </div>

      {!current && (
        <div className="p-3 rounded-lg bg-amber-500/10 text-amber-400 text-sm">
          加入或创建团组后才能使用创意工坊。
        </div>
      )}
      {error && <div className="p-3 rounded-lg bg-danger/20 text-danger text-sm">{error}</div>}

      <section className="rounded-xl border dark:border-border-dark light:border-border-light p-4 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Inbox className="w-5 h-5 text-primary" />
            <h2 className="font-bold dark:text-text-dark light:text-text-light">工坊条目</h2>
            {pendingCount > 0 && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400">
                {pendingCount} 待审核
              </span>
            )}
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                onClick={() => setStatusFilter(tab.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors ${
                  statusFilter === tab.value
                    ? 'bg-primary text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredSubmissions.length === 0 ? (
          <div className="text-center py-8 text-sm dark:text-text-dark-muted light:text-text-light-muted">
            {loading ? '加载中...' : '当前筛选下没有条目'}
          </div>
        ) : (
          <div className="grid gap-3">
            {filteredSubmissions.map((submission) => (
              <WorkshopSubmissionCard
                key={submission.id}
                submission={submission}
                actor={actor}
                onOpenDraft={openDraft}
                onSubmit={handleSubmit}
                onWithdraw={handleWithdraw}
                onPublish={handlePublish}
                onReview={setReviewTarget}
                onRevise={handleRevise}
                onResetSeed={handleResetSeed}
                onBindFlow={setFlowBindingTarget}
                archived={archivedTargetIds.has(submission.targetId)}
                onArchive={handleArchive}
                onUnarchive={handleUnarchive}
                onDelete={handleDeleteItem}
              />
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border dark:border-border-dark light:border-border-light p-4 space-y-4">
        <div className="flex items-center gap-2">
          <Package className="w-5 h-5 text-primary" />
          <h2 className="font-bold dark:text-text-dark light:text-text-light">从装备库开始</h2>
          <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
            编辑种子会创建团组覆盖
          </span>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 dark:text-text-dark-muted light:text-text-light-muted" />
          <input
            value={librarySearch}
            onChange={(e) => setLibrarySearch(e.target.value)}
            placeholder="搜索装备名称或子分类（显示前 40 条）"
            className="w-full pl-10 pr-4 py-2 rounded-lg border bg-transparent outline-none dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
          />
        </div>
        <div className="grid gap-2 max-h-[420px] overflow-y-auto pr-1">
          {filteredLibrary.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 p-3 rounded-lg border dark:border-border-dark light:border-border-light"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium truncate dark:text-text-dark light:text-text-light">{item.name}</span>
                  {(item.seedId || equipmentStore.isSeedItem(item.id)) && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary shrink-0">种子</span>
                  )}
                </div>
                <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  {item.category}{item.subtype ? ` · ${item.subtype}` : ''}
                </div>
              </div>
              <button
                onClick={() => openLibraryItem(item)}
                disabled={saving}
                className="shrink-0 px-3 py-1.5 rounded-lg border text-xs font-medium dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary hover:text-primary disabled:opacity-50"
              >
                编辑 / 覆盖
              </button>
            </div>
          ))}
          {filteredLibrary.length === 0 && (
            <div className="text-center py-6 text-sm dark:text-text-dark-muted light:text-text-light-muted">
              没有匹配的装备
            </div>
          )}
        </div>
      </section>

      {editorOpen && (
        <EquipmentEditor
          item={editingItem}
          libraryEquipments={equipments}
          isStatic={true}
          showQuantity={false}
          showPackSize={true}
          onSave={handleSaveEquipment}
          onClose={() => { setEditorOpen(false); setEditingDraft(null); setEditingItem(undefined); }}
          loading={saving}
        />
      )}

      {abilityEditorOpen && (
        <AbilityEditor
          ability={editingAbility}
          onSave={handleSaveAbility}
          onClose={() => { setAbilityEditorOpen(false); setEditingAbilityDraft(null); setEditingAbility(null); }}
          loading={saving}
        />
      )}

      {spellEditorOpen && (
        <SpellEditor
          spell={editingSpell}
          isOpen={spellEditorOpen}
          onClose={() => { setSpellEditorOpen(false); setEditingSpellDraft(null); setEditingSpell(undefined); }}
          onSave={handleSaveSpell}
        />
      )}

      {flowBindingTarget && (
        <FlowBindingPicker
          currentFlowId={(flowBindingTarget.flowPayload as FlowDefinition | null)?.id ?? null}
          onSelect={handleBindFlow}
          onClose={() => setFlowBindingTarget(null)}
        />
      )}

      {reviewTarget && (
        <ReviewPanel
          submission={reviewTarget}
          onClose={() => setReviewTarget(null)}
          onResolved={() => { setReviewTarget(null); load(); }}
        />
      )}
    </div>
  );
}
