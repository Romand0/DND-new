import { useState } from 'react';
import { RefreshCw, SearchX, Shield, Skull, Sparkles, Users } from 'lucide-react';
import type { SearchGroup, SearchProviderId } from '@/lib/search/types';
import SearchSnippet from './SearchSnippet';

const PROVIDER_ICON: Record<SearchProviderId, typeof Shield> = {
  equipment: Shield,
  spells: Sparkles,
  options: Users,
  npc: Skull,
};

export function searchOptionDomId(providerId: SearchProviderId, id: string): string {
  return `search-option-${providerId}-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function searchHitKey(providerId: SearchProviderId, id: string): string {
  return `${providerId}:${id}`;
}

interface Props {
  groups: SearchGroup[];
  loading: boolean;
  activeId: string | null;
  onHover: (id: string) => void;
  onSelect: (group: SearchGroup, index: number) => void;
  onRetry: () => void;
}

export default function SearchResults({ groups, loading, activeId, onHover, onSelect, onRetry }: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const hasResults = groups.some((group) => group.hits.length > 0);
  const errorGroups = groups.filter((group) => group.error);

  if (loading && !hasResults) {
    return (
      <div className="space-y-2 p-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="h-14 animate-pulse rounded-lg dark:bg-white/5 light:bg-bg-light-2" />
        ))}
      </div>
    );
  }

  if (!hasResults && errorGroups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-sm dark:text-text-dark-muted light:text-text-light-muted">
        <SearchX className="h-8 w-8 opacity-40" />
        <span>没有找到匹配结果</span>
        <span className="text-xs opacity-70">试试：火球、+1 长剑、精灵</span>
      </div>
    );
  }

  return (
    <div className="divide-y dark:divide-border-dark light:divide-border-light">
      {groups.map((group) => {
        const Icon = PROVIDER_ICON[group.providerId];
        const isExpanded = Boolean(expanded[group.providerId]);
        const visible = isExpanded ? group.hits : group.hits.slice(0, 10);

        return (
          <section key={group.providerId} className="py-2">
            <div className="flex items-center gap-2 px-4 py-1.5">
              <Icon className="h-3.5 w-3.5 text-primary" />
              <span className="text-xs font-semibold uppercase tracking-wide dark:text-text-dark-muted light:text-text-light-muted">
                {group.label}
              </span>
              <span className="text-[11px] opacity-60">{group.hits.length}</span>
            </div>

            {group.error && (
              <div className="mx-4 mb-2 flex items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs text-red-500">
                <span>该来源暂不可用</span>
                <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 hover:underline">
                  <RefreshCw className="h-3 w-3" />
                  重试
                </button>
              </div>
            )}

            <div role="listbox" aria-label={`${group.label}搜索结果`} className="space-y-0.5">
              {visible.map((hit, index) => {
                const key = searchHitKey(hit.doc.providerId, hit.doc.id);
                const active = activeId === key;
                return (
                  <button
                    key={key}
                    id={searchOptionDomId(hit.doc.providerId, hit.doc.id)}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-search-option={key}
                    onMouseEnter={() => onHover(key)}
                    onClick={() => onSelect(group, index)}
                    className={`flex w-full flex-col gap-1 px-4 py-2.5 text-left transition-colors ${
                      active
                        ? 'bg-primary/10'
                        : 'hover:bg-primary/5'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-sm font-medium dark:text-text-dark light:text-text-light">
                        {hit.doc.title}
                      </span>
                      {hit.doc.subtitle && (
                        <span className="shrink-0 text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                          {hit.doc.subtitle}
                        </span>
                      )}
                    </span>
                    {hit.snippet && <SearchSnippet snippet={hit.snippet} />}
                  </button>
                );
              })}
            </div>

            {group.hits.length > 10 && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => ({ ...prev, [group.providerId]: !isExpanded }))}
                className="mx-4 mt-1 text-xs text-primary hover:underline"
              >
                {isExpanded ? '收起' : `展开全部 ${group.hits.length} 条`}
              </button>
            )}
          </section>
        );
      })}

      {errorGroups.length > 0 && !hasResults && (
        <div className="flex justify-center px-4 py-4">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors hover:text-primary dark:border-border-dark light:border-border-light"
          >
            <RefreshCw className="h-3 w-3" />
            重新加载搜索来源
          </button>
        </div>
      )}
    </div>
  );
}
