import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Search, Shield, Sparkles, Users } from 'lucide-react';

const LIBRARY_LINKS = [
  { to: '/equipment', label: '装备库', hint: '武器、护甲、魔法物品', icon: Shield },
  { to: '/spells', label: '法术库', hint: '环阶、学派与施法材料', icon: Sparkles },
  { to: '/options', label: '角色选项', hint: '种族、背景、职业', icon: Users },
  { to: '/monsters', label: '怪物图鉴', hint: '挑战等级与属性', icon: BookOpen },
];

interface Props {
  showMonsters?: boolean;
}

export default function SearchEntry({ showMonsters = true }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const links = showMonsters ? LIBRARY_LINKS : LIBRARY_LINKS.filter(link => link.to !== '/monsters');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !typing) {
        event.preventDefault();
        setOpen(value => !value);
      }
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left transition-colors hover:bg-primary/5"
      >
        <Search className="h-4 w-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate text-sm dark:text-text-dark-muted light:text-text-light-muted">
          {showMonsters ? '搜索装备、法术、角色选项与怪物' : '搜索装备、法术与角色选项'}
        </span>
        <span className="hidden shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-600 sm:inline">
          关键词检索下一阶段接入
        </span>
        <kbd className="hidden shrink-0 rounded border px-1.5 py-0.5 text-[10px] dark:border-border-dark light:border-border-light sm:inline">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div id={panelId} className="border-t px-4 py-3 dark:border-border-dark light:border-border-light">
          <div className="mb-2 text-xs dark:text-text-dark-muted light:text-text-light-muted">
            关键词检索将在全站搜索阶段接入；现在可以直接进入资料库浏览。
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {links.map(({ to, label, hint, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors hover:border-primary/50 hover:bg-primary/5 dark:border-border-dark light:border-border-light"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium dark:text-text-dark light:text-text-light">{label}</span>
                  <span className="block truncate text-[11px] dark:text-text-dark-muted light:text-text-light-muted">{hint}</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-50" />
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
