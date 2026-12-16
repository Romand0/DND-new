import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock3, CornerDownLeft, Loader2, Search, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGlobalSearch } from '@/hooks/useGlobalSearch';
import type { SearchGroup, SearchRole } from '@/lib/search/types';
import SearchResults, { searchHitKey, searchOptionDomId } from './SearchResults';

interface Props {
  className?: string;
}

function activeDomId(key: string | null): string | undefined {
  if (!key) return undefined;
  const separator = key.indexOf(':');
  if (separator < 0) return undefined;
  const providerId = key.slice(0, separator);
  const id = key.slice(separator + 1);
  return searchOptionDomId(providerId as SearchGroup['providerId'], id);
}

export default function GlobalSearch({ className = '' }: Props) {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const { current: campaign } = useCampaign();
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const role: SearchRole = isAdmin ? 'dm' : user ? 'player' : 'guest';
  const {
    inputValue,
    setInputValue,
    handleCompositionStart,
    handleCompositionEnd,
    applyTerm,
    resetQuery,
    groups,
    loading,
    retry,
    recent,
    rememberQuery,
    clearRecent,
  } = useGlobalSearch({
    role,
    campaignId: campaign?.id ?? null,
    accountId: user?.id ?? null,
    enabled: open,
  });

  const hits = useMemo(() => groups.flatMap((group) => group.hits), [groups]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !typing) {
        event.preventDefault();
        setOpen((value) => !value);
        return;
      }
      if (event.key === '/' && !typing && !open && !event.defaultPrevented) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setActiveId(null);
      return;
    }
    const keys = hits.map((hit) => searchHitKey(hit.doc.providerId, hit.doc.id));
    setActiveId((current) => (current && keys.includes(current) ? current : keys[0] ?? null));
  }, [open, hits]);

  const selectHit = useCallback(
    (group: SearchGroup, index: number) => {
      const hit = group.hits[index];
      if (!hit) return;
      rememberQuery();
      navigate(hit.doc.route);
      setOpen(false);
    },
    [navigate, rememberQuery],
  );

  const moveActive = useCallback(
    (direction: 1 | -1) => {
      const options = Array.from(document.querySelectorAll<HTMLElement>('[data-search-option]'));
      if (options.length === 0) return;
      const currentIndex = options.findIndex((option) => option.dataset.searchOption === activeId);
      const nextIndex = currentIndex < 0
        ? (direction > 0 ? 0 : options.length - 1)
        : (currentIndex + direction + options.length) % options.length;
      const next = options[nextIndex];
      const key = next.dataset.searchOption ?? null;
      setActiveId(key);
      next.scrollIntoView({ block: 'nearest' });
    },
    [activeId],
  );

  const handlePanelKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveActive(1);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveActive(-1);
        return;
      }
      if (event.key === 'Enter' && activeId) {
        const hit = hits.find((item) => searchHitKey(item.doc.providerId, item.doc.id) === activeId);
        if (!hit) return;
        const group = groups.find((item) => item.providerId === hit.doc.providerId);
        const index = group ? group.hits.findIndex((item) => item.doc.id === hit.doc.id) : -1;
        if (group && index >= 0) {
          event.preventDefault();
          selectHit(group, index);
        }
      }
    },
    [activeId, groups, hits, moveActive, selectHit],
  );

  const hasQuery = inputValue.trim().length > 0;
  const placeholder = role === 'dm'
    ? '搜索装备、法术、角色选项与怪物'
    : '搜索装备、法术与角色选项';

  return (
    <>
      <div className={`rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light ${className}`}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left transition-colors hover:bg-primary/5"
        >
          <Search className="h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 truncate text-sm dark:text-text-dark-muted light:text-text-light-muted">
            {placeholder}
          </span>
          <kbd className="hidden shrink-0 rounded border px-1.5 py-0.5 text-[10px] dark:border-border-dark light:border-border-light sm:inline">
            Ctrl K
          </kbd>
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-[80] flex items-stretch justify-center bg-black/60 light:bg-black/40 p-0 backdrop-blur-sm sm:items-start sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="全站搜索"
            className="flex h-full w-full flex-col overflow-hidden border bg-card-dark light:border-border-light light:bg-card-light sm:mt-[7vh] sm:h-auto sm:max-h-[80vh] sm:max-w-2xl sm:rounded-2xl dark:border-border-dark"
            onKeyDown={handlePanelKeyDown}
          >
            <div className="flex items-center gap-3 border-b px-4 py-3 dark:border-border-dark light:border-border-light">
              <Search className="h-4 w-4 shrink-0 text-primary" />
              <input
                ref={inputRef}
                value={inputValue}
                onChange={(event) => setInputValue(event.target.value)}
                onCompositionStart={handleCompositionStart}
                onCompositionEnd={(event) => handleCompositionEnd(event.currentTarget.value)}
                placeholder={placeholder}
                role="combobox"
                aria-expanded={hasQuery}
                aria-controls="global-search-results"
                aria-activedescendant={activeDomId(activeId)}
                aria-autocomplete="list"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none dark:text-text-dark light:text-text-light dark:placeholder:text-text-dark-muted light:placeholder:text-text-light-muted"
              />
              {loading && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
              {hasQuery && !loading && (
                <button
                  type="button"
                  onClick={resetQuery}
                  aria-label="清空搜索"
                  className="rounded p-1 opacity-60 transition-opacity hover:opacity-100"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <kbd className="hidden shrink-0 rounded border px-1.5 py-0.5 text-[10px] dark:border-border-dark light:border-border-light sm:inline">
                Esc
              </kbd>
            </div>

            <div id="global-search-results" className="min-h-0 flex-1 overflow-y-auto">
              {!hasQuery ? (
                <div className="space-y-4 p-4">
                  <div>
                    <div className="mb-2 flex items-center gap-1.5 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      <Clock3 className="h-3.5 w-3.5" />
                      最近搜索
                      {recent.length > 0 && (
                        <button type="button" onClick={clearRecent} className="ml-auto text-[11px] hover:text-primary">
                          清空
                        </button>
                      )}
                    </div>
                    {recent.length === 0 ? (
                      <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">还没有搜索记录</div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {recent.map((term) => (
                          <button
                            key={term}
                            type="button"
                            onClick={() => applyTerm(term)}
                            className="rounded-full border px-2.5 py-1 text-xs transition-colors hover:border-primary/50 hover:text-primary dark:border-border-dark light:border-border-light"
                          >
                            {term}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg border border-dashed px-3 py-3 text-xs dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted">
                    输入关键词检索资料库，支持中文子串与英文前缀。试试：火球、+1 长剑、精灵
                  </div>
                </div>
              ) : (
                <SearchResults
                  groups={groups}
                  loading={loading}
                  activeId={activeId}
                  onHover={setActiveId}
                  onSelect={selectHit}
                  onRetry={retry}
                />
              )}
            </div>

            <div className="flex items-center gap-3 border-t px-4 py-2 text-[11px] dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted">
              <span className="inline-flex items-center gap-1"><CornerDownLeft className="h-3 w-3" />打开</span>
              <span>↑↓ 选择</span>
              <span>Esc 关闭</span>
              <span className="ml-auto">{role === 'dm' ? '含怪物图鉴' : '玩家检索范围'}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
