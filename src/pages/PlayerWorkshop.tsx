import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, Hammer, Plus, RefreshCw, Search, Package, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGoBack } from '@/hooks/useGoBack';
import EquipmentEditor from '@/components/EquipmentEditor';
import AbilityEditor from '@/components/workshop/AbilityEditor';
import WorkshopSubmissionCard from '@/components/workshop/WorkshopSubmissionCard';
import workshopStore from '@/data/workshopStore';
import { equipmentStore } from '@/data/equipmentStore';
import type { EquipmentItem } from '@/types/equipment';
import type { WorkshopAbility, WorkshopSubmission } from '@/types/workshop';

export default function PlayerWorkshop() {
  const goBack = useGoBack('/player/home');
  const { user } = useAuth();
  const { current } = useCampaign();
  const actor = { userId: user?.id ?? '', isDM: false };

  const [submissions, setSubmissions] = useState<WorkshopSubmission[]>([]);
  const [equipments, setEquipments] = useState<EquipmentItem[]>([]);
  const [librarySearch, setLibrarySearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<WorkshopSubmission | null>(null);
  const [editingItem, setEditingItem] = useState<EquipmentItem | undefined>(undefined);
  const [abilityEditorOpen, setAbilityEditorOpen] = useState(false);
  const [editingAbilityDraft, setEditingAbilityDraft] = useState<WorkshopSubmission | null>(null);
  const [editingAbility, setEditingAbility] = useState<WorkshopAbility | null>(null);

  const load = async () => {
    setError('');
    setLoading(true);
    try {
      const [subs, items] = await Promise.all([
        workshopStore.fetchAll(),
        equipmentStore.fetchAll(),
      ]);
      setSubmissions(subs);
      setEquipments(items);
    } catch (e: any) {
      setError(e.message || '加载失败');
      setSubmissions(workshopStore.getAll());
      setEquipments(equipmentStore.getAll());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    return workshopStore.subscribe(() => {
      setSubmissions(workshopStore.getAll());
    });
  }, []);

  const mySubmissions = useMemo(
    () => submissions.filter((s) => s.authorId === actor.userId),
    [submissions, actor.userId],
  );

  const filteredLibrary = useMemo(() => {
    const q = librarySearch.trim();
    const list = q
      ? equipments.filter((e) => e.name.includes(q) || (e.subtype ?? '').includes(q))
      : equipments;
    return list.slice(0, 30);
  }, [equipments, librarySearch]);

  const openDraft = (draft: WorkshopSubmission) => {
    if (draft.kind === 'ability') {
      setEditingAbilityDraft(draft);
      setEditingAbility(draft.payload as WorkshopAbility);
      setAbilityEditorOpen(true);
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

  const openNewAbility = () => {
    setEditingAbilityDraft(null);
    setEditingAbility(null);
    setAbilityEditorOpen(true);
  };

  const openLibraryItem = async (item: EquipmentItem) => {
    const seedKey = item.seedId ?? (equipmentStore.isSeedItem(item.id) ? item.id : null);
    const existingDraft = mySubmissions.find(
      (s) => s.status === 'draft' && (seedKey ? s.seedId === seedKey : s.targetId === item.id),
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
      setError(e.message || '创建提案失败');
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
        setMessage('草稿已保存，可继续编辑或提交审核');
      } else {
        const seedKey = item.seedId ?? (equipmentStore.isSeedItem(item.id) ? item.id : null);
        await workshopStore.createDraft({
          kind: 'equipment',
          title: item.name,
          payload: item,
          targetId: seedKey ? undefined : item.id,
          seedId: seedKey,
        });
        setMessage('草稿已创建，提交后由 DM 审核');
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
        setMessage('草稿已保存，可继续编辑或提交审核');
      } else {
        await workshopStore.createDraft({
          kind: 'ability',
          title: ability.name,
          payload: ability,
          seedId: null,
        });
        setMessage('草稿已创建，提交后由 DM 审核');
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

  const runAction = async (fn: () => Promise<unknown>, message: string) => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await fn();
      setMessage(message);
      await load();
    } catch (e: any) {
      setError(e.message || '操作失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (submission: WorkshopSubmission) =>
    runAction(() => workshopStore.submit(submission.id), '已提交，等待 DM 审核');

  const handleWithdraw = (submission: WorkshopSubmission) =>
    runAction(() => workshopStore.withdraw(submission.id), '已撤回提案');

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

  return (
    <div className="max-w-4xl mx-auto space-y-6">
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
            onClick={openNewAbility}
            disabled={saving || !current}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary hover:text-primary disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" /> 提出技能模板
          </button>
          <button
            onClick={openNew}
            disabled={saving || !current}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white hover:bg-primary-dark disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> 提出新装备
          </button>
        </div>
      </div>

      {!current && (
        <div className="p-3 rounded-lg bg-amber-500/10 text-amber-400 text-sm">
          加入或创建团组后才能提交提案。
        </div>
      )}
      {error && <div className="p-3 rounded-lg bg-danger/20 text-danger text-sm">{error}</div>}
      {message && <div className="p-3 rounded-lg bg-emerald-500/10 text-emerald-400 text-sm">{message}</div>}

      <section className="rounded-xl border dark:border-border-dark light:border-border-light p-4 space-y-4">
        <div className="flex items-center gap-2">
          <Hammer className="w-5 h-5 text-primary" />
          <h2 className="font-bold dark:text-text-dark light:text-text-light">我的提案</h2>
        </div>
        {mySubmissions.length === 0 ? (
          <div className="text-center py-8 text-sm dark:text-text-dark-muted light:text-text-light-muted">
            {loading ? '加载中...' : '还没有提案。新建装备或从下方装备库选择一条提出修改。'}
          </div>
        ) : (
          <div className="grid gap-3">
            {mySubmissions.map((submission) => (
              <WorkshopSubmissionCard
                key={submission.id}
                submission={submission}
                actor={actor}
                onOpenDraft={openDraft}
                onSubmit={handleSubmit}
                onWithdraw={handleWithdraw}
                onRevise={handleRevise}
              />
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border dark:border-border-dark light:border-border-light p-4 space-y-4">
        <div className="flex items-center gap-2">
          <Package className="w-5 h-5 text-primary" />
          <h2 className="font-bold dark:text-text-dark light:text-text-light">从装备库提案</h2>
          <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
            可提议修改种子或团组条目
          </span>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 dark:text-text-dark-muted light:text-text-light-muted" />
          <input
            value={librarySearch}
            onChange={(e) => setLibrarySearch(e.target.value)}
            placeholder="搜索装备名称或子分类（显示前 30 条）"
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
                提出修改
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
    </div>
  );
}
