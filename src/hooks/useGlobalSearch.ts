import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { buildIndex, searchIndex, type IndexedDoc } from '@/lib/search/engine';
import { clearSearchCache, installSearchInvalidation, loadSearchProviderResults } from '@/lib/search/registry';
import type { SearchGroup, SearchProvider, SearchRole } from '@/lib/search/types';
import { RECENT_LIMIT, clearRecentSearches, readRecentSearches, writeRecentSearches } from '@/lib/search/recent';

interface ProviderState {
  provider: SearchProvider;
  index?: IndexedDoc[];
  error?: string;
}

interface UseGlobalSearchOptions {
  role: SearchRole;
  campaignId?: string | null;
  accountId?: string | null;
  enabled: boolean;
}

export function useGlobalSearch({ role, campaignId, accountId, enabled }: UseGlobalSearchOptions) {
  const [inputValue, setInputValueState] = useState('');
  const [query, setQuery] = useState('');
  const [states, setStates] = useState<ProviderState[]>([]);
  const [groups, setGroups] = useState<SearchGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [recent, setRecent] = useState<string[]>(readRecentSearches);
  const composingRef = useRef(false);
  const pendingRef = useRef('');

  const deferredQuery = useDeferredValue(query);

  const setInputValue = useCallback((value: string) => {
    setInputValueState(value);
    if (composingRef.current) {
      pendingRef.current = value;
      return;
    }
    setQuery(value);
  }, []);

  const handleCompositionStart = useCallback(() => {
    composingRef.current = true;
  }, []);

  const handleCompositionEnd = useCallback((value: string) => {
    composingRef.current = false;
    pendingRef.current = '';
    setQuery(value);
  }, []);

  const applyTerm = useCallback((term: string) => {
    setInputValueState(term);
    setQuery(term);
  }, []);

  const resetQuery = useCallback(() => {
    setInputValueState('');
    setQuery('');
    pendingRef.current = '';
  }, []);

  const rememberQuery = useCallback(() => {
    const term = query.trim();
    if (!term) return;
    setRecent((prev) => {
      const next = [term, ...prev.filter((item) => item !== term)].slice(0, RECENT_LIMIT);
      writeRecentSearches(next);
      return next;
    });
  }, [query]);

  const clearRecent = useCallback(() => {
    setRecent([]);
    clearRecentSearches();
  }, []);

  const retry = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  useEffect(() => {
    clearSearchCache();
  }, [role, campaignId, accountId]);

  useEffect(() => {
    if (!enabled) {
      setStates([]);
      setGroups([]);
      setLoading(false);
      return;
    }

    installSearchInvalidation();
    let cancelled = false;
    setLoading(true);

    loadSearchProviderResults({ role, campaignId, accountId })
      .then((results) => {
        if (cancelled) return;
        const next = results.map<ProviderState>((result) => {
          if (result.docs) return { provider: result.provider, index: buildIndex(result.docs) };
          return {
            provider: result.provider,
            error: result.error?.message || '该来源暂不可用',
          };
        });
        setStates(next);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setStates([]);
        setLoading(false);
        setGroups([
          {
            providerId: 'equipment',
            label: '搜索',
            hits: [],
            error: error instanceof Error ? error.message : '搜索服务不可用',
          },
        ]);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, role, campaignId, accountId, reloadKey]);

  useEffect(() => {
    if (!enabled) {
      setGroups([]);
      return;
    }
    const term = deferredQuery.trim();
    if (!term) {
      setGroups([]);
      return;
    }

    const timer = window.setTimeout(() => {
      const next: SearchGroup[] = [];
      for (const state of states) {
        if (state.error) {
          next.push({
            providerId: state.provider.id,
            label: state.provider.label,
            hits: [],
            error: state.error,
          });
          continue;
        }
        if (!state.index) continue;
        const hits = searchIndex(state.index, term, 20);
        if (hits.length > 0) {
          next.push({ providerId: state.provider.id, label: state.provider.label, hits });
        }
      }
      setGroups(next);
    }, 120);

    return () => window.clearTimeout(timer);
  }, [deferredQuery, states, enabled]);

  const allFailed = useMemo(
    () => states.length > 0 && states.every((state) => Boolean(state.error)),
    [states],
  );

  return {
    inputValue,
    setInputValue,
    handleCompositionStart,
    handleCompositionEnd,
    applyTerm,
    resetQuery,
    query,
    groups,
    loading,
    allFailed,
    retry,
    recent,
    rememberQuery,
    clearRecent,
  };
}
