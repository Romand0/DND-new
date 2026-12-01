import type { SearchSnippetData } from '@/lib/search/types';

interface Props {
  snippet: SearchSnippetData;
}

export default function SearchSnippet({ snippet }: Props) {
  return (
    <span className="text-xs leading-relaxed dark:text-text-dark-muted light:text-text-light-muted">
      <span className="mr-1 opacity-70">{snippet.label}</span>
      {snippet.before}
      <mark className="rounded bg-amber-400/30 px-0.5 text-inherit dark:text-text-dark light:text-text-light">
        {snippet.match}
      </mark>
      {snippet.after}
    </span>
  );
}
