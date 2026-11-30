import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

type Tone = 'default' | 'emerald' | 'amber' | 'accent' | 'danger';

interface Props {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  badge?: number | string;
  tone?: Tone;
  to?: string;
  onClick?: () => void;
  disabled?: boolean;
}

const TONE: Record<Tone, { icon: string; badge: string }> = {
  default: { icon: 'bg-primary/10 text-primary', badge: 'bg-primary text-white' },
  emerald: { icon: 'bg-emerald-500/15 text-emerald-500', badge: 'bg-emerald-600 text-white' },
  amber: { icon: 'bg-amber-500/15 text-amber-500', badge: 'bg-amber-600 text-white' },
  accent: { icon: 'bg-accent/15 text-accent', badge: 'bg-accent text-white' },
  danger: { icon: 'bg-red-500/15 text-red-500', badge: 'bg-red-500 text-white' },
};

export default function JumpCard({
  icon: Icon,
  title,
  subtitle,
  badge,
  tone = 'default',
  to,
  onClick,
  disabled = false,
}: Props) {
  const toneStyle = TONE[tone];
  const badgeNode = badge !== undefined && badge !== 0 ? (
    <span className={`absolute right-2 top-2 min-w-5 rounded-full px-1.5 py-0.5 text-center text-[10px] leading-none ${toneStyle.badge}`}>
      {badge}
    </span>
  ) : null;

  const content = (
    <>
      {badgeNode}
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${toneStyle.icon}`}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium dark:text-text-dark light:text-text-light">{title}</span>
        {subtitle && (
          <span className="mt-0.5 block truncate text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
            {subtitle}
          </span>
        )}
      </span>
    </>
  );

  const className = `relative flex min-h-[3.75rem] min-w-[10.5rem] items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light ${
    disabled
      ? 'pointer-events-none opacity-45'
      : 'hover:border-primary/50 hover:bg-primary/5'
  }`;

  if (to && !disabled) {
    return (
      <Link to={to} className={className}>
        {content}
      </Link>
    );
  }

  return (
    <button type="button" onClick={onClick} disabled={disabled} className={className}>
      {content}
    </button>
  );
}
