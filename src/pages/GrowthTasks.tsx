import { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, RefreshCw, TrendingUp } from 'lucide-react';
import type { GrowthTask, GrowthTaskStatus } from '@/types/growthTask';
import growthTaskStore from '@/data/growthTaskStore';
import GrowthTaskCard from '@/components/growth/GrowthTaskCard';
import GrowthTaskReview from '@/components/growth/GrowthTaskReview';
import GrowthTaskManualDialog from '@/components/growth/GrowthTaskManualDialog';

const FILTERS: Array<{ id: 'all' | 'review' | 'active' | 'done' | 'rejected' | 'cancelled'; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'review', label: '待审核' },
  { id: 'active', label: '填写中' },
  { id: 'done', label: '已完成' },
  { id: 'rejected', label: '已驳回' },
  { id: 'cancelled', label: '已取消' },
];

function matchesFilter(task: GrowthTask, filter: string): boolean {
  if (filter === 'all') return true;
  if (filter === 'active') return task.status === 'open' || task.status === 'in_progress';
  return task.status === (filter as GrowthTaskStatus);
}

export default function GrowthTasks() {
  const [tasks, setTasks] = useState<GrowthTask[]>(() => growthTaskStore.getAll());
  const [filter, setFilter] = useState('all');
  const [active, setActive] = useState<GrowthTask | null>(null);
  const [loading, setLoading] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = growthTaskStore.subscribe(() => setTasks(growthTaskStore.getAll()));
    return unsubscribe;
  }, []);

  const refresh = async () => {
    setLoading(true);
    try {
      await growthTaskStore.refresh();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const counts = useMemo(() => ({
    review: tasks.filter((task) => task.status === 'review').length,
    active: tasks.filter((task) => task.status === 'open' || task.status === 'in_progress').length,
    done: tasks.filter((task) => task.status === 'done').length,
  }), [tasks]);

  const visible = useMemo(
    () => tasks
      .filter((task) => matchesFilter(task, filter))
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt),
    [tasks, filter],
  );

  const cancelTask = async (task: GrowthTask) => {
    if (!window.confirm(`取消「${task.characterName ?? task.characterId}」Lv.${task.targetLevel} 成长任务？（历史保留）`)) return;
    try {
      await growthTaskStore.cancel(task.id);
    } catch (error: any) {
      alert(error?.message || '取消失败');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold dark:text-text-dark light:text-text-light">成长任务</h1>
          <p className="mt-1 text-sm dark:text-text-dark-muted light:text-text-light-muted">
            审核玩家升级选择并落卡；落卡只写等级、属性、特性、法术与生命值等白名单字段。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs dark:border-border-dark light:border-border-light"
          >
            <Plus className="h-3.5 w-3.5" />
            手工任务
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs disabled:opacity-50 dark:border-border-dark light:border-border-light"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            刷新
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-lg border p-3 dark:border-border-dark light:border-border-light">
          <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">待审核</div>
          <div className="text-xl font-bold text-violet-600 dark:text-violet-400">{counts.review}</div>
        </div>
        <div className="rounded-lg border p-3 dark:border-border-dark light:border-border-light">
          <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">填写中</div>
          <div className="text-xl font-bold text-amber-600 dark:text-amber-400">{counts.active}</div>
        </div>
        <div className="rounded-lg border p-3 dark:border-border-dark light:border-border-light">
          <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">已完成</div>
          <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">{counts.done}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setFilter(entry.id)}
            className={`rounded-full border px-3 py-1 text-xs ${
              filter === entry.id ? 'border-primary bg-primary/10 text-primary' : 'dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border py-12 text-center dark:border-border-dark light:border-border-light">
            <TrendingUp className="h-8 w-8 dark:text-text-dark-muted light:text-text-light-muted" />
            <div className="text-sm dark:text-text-dark-muted light:text-text-light-muted">暂无成长任务</div>
          </div>
        ) : visible.map((task) => (
          <div key={task.id} className="space-y-1.5">
            <GrowthTaskCard
              task={task}
              characterName={task.characterName}
              mode="dm"
              onOpen={setActive}
            />
            {task.status !== 'done' && task.status !== 'cancelled' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void cancelTask(task)}
                  className="text-[11px] text-red-500 hover:underline"
                >
                  取消任务
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {manualOpen && (
        <GrowthTaskManualDialog
          onClose={() => setManualOpen(false)}
          onCreated={(task) => setActive(task)}
        />
      )}

      {active && (
        <GrowthTaskReview
          task={active}
          onClose={() => setActive(null)}
          onChanged={() => setActive(growthTaskStore.get(active.id))}
        />
      )}
    </div>
  );
}
