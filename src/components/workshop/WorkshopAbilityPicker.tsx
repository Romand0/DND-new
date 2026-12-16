import { useEffect, useMemo, useState } from 'react';
import { X, Sparkles, Search, Plus } from 'lucide-react';
import workshopStore from '@/data/workshopStore';
import type { Feature } from '@/types/character';
import type { WorkshopAbility } from '@/types/workshop';

interface Props {
  existingNames?: string[];
  onAdd: (feature: Feature) => void;
  onClose: () => void;
}

export default function WorkshopAbilityPicker({ existingNames = [], onAdd, onClose }: Props) {
  const [abilities, setAbilities] = useState<WorkshopAbility[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const data = await workshopStore.fetchAbilities();
        if (!cancelled) setAbilities(data);
      } catch (e: any) {
        if (!cancelled) {
          setError(e.message || '加载技能模板失败');
          setAbilities(workshopStore.getAbilities());
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const existing = useMemo(() => new Set(existingNames), [existingNames]);

  const filtered = useMemo(() => {
    const q = search.trim();
    if (!q) return abilities;
    return abilities.filter(
      (a) =>
        a.name.includes(q) ||
        a.nameEn?.includes(q) ||
        a.description?.includes(q) ||
        a.category?.includes(q),
    );
  }, [abilities, search]);

  const handleAdd = (ability: WorkshopAbility) => {
    const source = ability.feature;
    onAdd({
      ...source,
      id: crypto.randomUUID(),
      name: source?.name || ability.name,
      description: source?.description || ability.description,
      category: source?.category || ability.category,
      source: source?.source || ability.source,
    });
  };

  return (
    <div className="fixed inset-0 bg-black/50 light:bg-black/35 flex items-center justify-center z-50 p-4">
      <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-xl border dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b dark:border-border-dark light:border-border-light">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-bold dark:text-text-dark light:text-text-light">从工坊添加特性</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 dark:text-text-dark light:text-text-light light:hover:bg-bg-light-3"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b dark:border-border-dark light:border-border-light">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 dark:text-text-dark-muted light:text-text-light-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索名称或描述"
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
              暂无可用技能模板。请让 DM 在创意工坊发布。
            </div>
          ) : (
            filtered.map((ability) => {
              const added = existing.has(ability.feature?.name || ability.name);
              return (
                <div
                  key={ability.id}
                  className="flex items-start justify-between gap-3 p-3 rounded-lg border dark:border-border-dark light:border-border-light"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-sm dark:text-text-dark light:text-text-light">
                      {ability.feature?.name || ability.name}
                    </div>
                    <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      {ability.category}
                    </div>
                    <p className="mt-1 text-xs line-clamp-2 break-words dark:text-text-dark-muted light:text-text-light-muted">
                      {ability.feature?.description || ability.description}
                    </p>
                  </div>
                  <button
                    onClick={() => handleAdd(ability)}
                    disabled={added}
                    className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-white text-xs hover:bg-primary-dark disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-3.5 h-3.5" /> {added ? '已添加' : '添加'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
