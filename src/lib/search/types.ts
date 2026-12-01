export type SearchRole = 'guest' | 'player' | 'dm';

export type SearchProviderId = 'equipment' | 'spells' | 'options' | 'npc';

export interface SearchField {
  key: string;
  label: string;
  text: string;
  weight: number;
}

export interface SearchDoc {
  providerId: SearchProviderId;
  id: string;
  title: string;
  titleEn?: string;
  subtitle?: string;
  route: string;
  fields: SearchField[];
  meta?: Record<string, string | number | undefined>;
  updatedAt?: number;
}

export interface SearchSnippetData {
  fieldKey: string;
  label: string;
  before: string;
  match: string;
  after: string;
}

export interface SearchHit {
  doc: SearchDoc;
  score: number;
  snippet?: SearchSnippetData;
  matchedFields: string[];
}

export interface SearchContext {
  role: SearchRole;
  campaignId?: string | null;
  accountId?: string | null;
  signal?: AbortSignal;
}

export interface SearchProvider {
  id: SearchProviderId;
  label: string;
  roles: SearchRole[];
  load(ctx: SearchContext): Promise<SearchDoc[]>;
}

export interface SearchGroup {
  providerId: SearchProviderId;
  label: string;
  hits: SearchHit[];
  error?: string;
}
