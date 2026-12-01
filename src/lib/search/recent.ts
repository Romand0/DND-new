const RECENT_KEY = 'dnd.search.recent';
const RECENT_LIMIT = 8;

export { RECENT_KEY, RECENT_LIMIT };

export function readRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

export function writeRecentSearches(items: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(items));
  } catch {
    // localStorage 不可用时静默降级，搜索功能不受影响
  }
}

export function clearRecentSearches(): void {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // localStorage 不可用时无需处理
  }
}
