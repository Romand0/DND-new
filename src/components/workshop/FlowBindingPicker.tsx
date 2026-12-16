import { useEffect, useMemo, useState } from 'react';
import { X, GitBranch, Search, Check } from 'lucide-react';
import flowStore from '@/data/flowStore';
import type { FlowDefinition } from '@/types/flow';

interface Props {
  currentFlowId?: string | null;
  onSelect: (flow: FlowDefinition | null) => void;
  onClose: () => void;
}

export default function FlowBindingPicker({ currentFlowId, onSelect, onClose }: Props) {
  const [flows, setFlows] = useState<FlowDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        await flowStore.fetchRemote();
        if (!cancelled) setFlows(flowStore.getAllPublished());
      } catch (e: any) {
        if (!cancelled) {
          setError(e.message || '加载流程失败');
          setFlows(flowStore.getAllPublished());
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim();
    if (!q) return flows;
    return flows.filter(
      (f) => f.name.includes(q) || f.id.includes(q) || (f.description ?? '').includes(q),
    );
  }, [flows, search]);

  return (
    <div className="fixed inset-0 bg-black/50 light:bg-black/35 flex items-center justify-center z-50 p-4">
      <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-xl border dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b dark:border-border-dark light:border-border-light">
          <div className="flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-bold dark:text-text-dark light:text-text-light">绑定流程</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b dark:border-border-dark light:border-border-light space-y-3">
          <button
            onClick={() => onSelect(null)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary hover:text-primary"
          >
            <X className="w-4 h-4" /> 不绑定流程
          </button>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 dark:text-text-dark-muted light:text-text-light-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索流程名称或 ID"
              className="w-full pl-9 pr-3 py-2 rounded-lg border bg-transparent text-sm outline-none dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
            />
          </div>
        </div>

        <div className="p-4 space-y-2 overflow-y-auto">
          {error && <div className="p-3 rounded-lg bg-danger/20 text-danger text-sm">{error}</div>}
          {loading ? (
            <div className="text-center py-8 text-sm dark:text-text-dark-muted light:text-text-light-muted">加载中...</div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-8 text-sm dark:text-text-dark-muted light:text-text-light-muted">
              没有可绑定的已发布流程。
            </div>
          ) : (
            filtered.map((flow) => {
              const active = flow.id === currentFlowId;
              return (
                <button
                  key={flow.id}
                  onClick={() => onSelect(flow)}
                  className={`w-full flex items-start justify-between gap-3 p-3 rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-primary bg-primary/5'
                      : 'dark:border-border-dark light:border-border-light hover:border-primary'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium text-sm dark:text-text-dark light:text-text-light">
                      {flow.name}
                    </div>
                    <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      {flow.id}
                    </div>
                    {flow.description && (
                      <p className="mt-1 text-xs line-clamp-2 break-words dark:text-text-dark-muted light:text-text-light-muted">
                        {flow.description}
                      </p>
                    )}
                  </div>
                  {active && <Check className="w-4 h-4 text-primary shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
