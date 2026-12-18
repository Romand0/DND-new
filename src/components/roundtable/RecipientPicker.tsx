// 通用多选接收者选择器：搜索 + 全选/清空 + 复选列表。
// 战斗投送（按玩家）、装备投送 / 发起任务（按角色）等定向投送共用同一套交互。
import { useMemo, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';

export interface RecipientOption {
  id: string;
  primary: string;
  secondary?: string;
  badge?: ReactNode;
  disabled?: boolean;
  /** 参与搜索的文本，默认取 primary + secondary */
  searchText?: string;
  /** 行内操作区（如投送/收回按钮）；点击不触发勾选 */
  action?: ReactNode;
}

interface Props {
  options: RecipientOption[];
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  disabled?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  footer?: ReactNode;
}

export default function RecipientPicker({
  options,
  selected,
  onSelectedChange,
  disabled = false,
  searchPlaceholder = '搜索',
  emptyText = '暂无可选对象',
  footer,
}: Props) {
  const [query, setQuery] = useState('');

  const selectableCount = useMemo(() => options.filter((o) => !o.disabled).length, [options]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => {
      const hay = (o.searchText ?? `${o.primary} ${o.secondary ?? ''}`).toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectedChange(next);
  };

  const selectAll = () => onSelectedChange(new Set(options.filter((o) => !o.disabled).map((o) => o.id)));
  const clearAll = () => onSelectedChange(new Set());

  if (options.length === 0) {
    return (
      <div className="rounded-lg border-2 border-dashed px-3 py-6 text-center text-xs dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 dark:text-text-dark-muted light:text-text-light-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-lg border py-1.5 pl-8 pr-2 text-xs outline-none focus:border-primary dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light"
          />
        </label>
        <button
          type="button"
          onClick={selectAll}
          disabled={disabled || selectableCount === 0}
          className="rounded-lg border px-2 py-1.5 text-xs transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
        >
          全选（{selected.size}/{selectableCount}）
        </button>
        <button
          type="button"
          onClick={clearAll}
          disabled={disabled}
          className="rounded-lg border px-2 py-1.5 text-xs transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
        >
          清空
        </button>
      </div>

      <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
        {filtered.length === 0 && (
          <div className="py-4 text-center text-xs dark:text-text-dark-muted light:text-text-light-muted">没有匹配项</div>
        )}
        {filtered.map((o) => {
          const checked = selected.has(o.id);
          const itemDisabled = disabled || o.disabled;
          return (
            <label
              key={o.id}
              className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                checked
                  ? 'border-primary/40 bg-primary/5'
                  : 'dark:border-border-dark light:border-border-light opacity-75'
              } ${itemDisabled ? 'cursor-not-allowed opacity-50' : ''}`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={itemDisabled}
                onChange={() => toggle(o.id)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm font-medium dark:text-text-dark light:text-text-light">{o.primary}</span>
                  {o.badge}
                </span>
                {o.secondary && (
                  <span className="mt-0.5 block truncate text-xs dark:text-text-dark-muted light:text-text-light-muted">
                    {o.secondary}
                  </span>
                )}
              </span>
              {o.action && (
                // 行内按钮在 label 内，preventDefault 阻止 label 默认的勾选转发
                <span
                  className="shrink-0 self-center"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                >
                  {o.action}
                </span>
              )}
            </label>
          );
        })}
      </div>
      {footer && (
        <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">{footer}</div>
      )}
    </div>
  );
}
