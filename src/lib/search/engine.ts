import type { SearchDoc, SearchField, SearchHit, SearchSnippetData } from './types';

export interface IndexedField extends SearchField {
  normalizedText: string;
}

export interface IndexedDoc extends SearchDoc {
  normalizedTitle: string;
  normalizedTitleEn: string;
  normalizedFields: IndexedField[];
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
const WORD_CHAR_RE = /[\p{L}\p{N}'’\-+]/u;
const MAX_QUERY_LENGTH = 200;
const MAX_TOKEN_LENGTH = 100;
const MAX_TOKENS = 12;
const MIN_SCORE = 20;

export function normalizeText(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(input: string): string[] {
  const normalized = normalizeText(input).slice(0, MAX_QUERY_LENGTH);
  if (!normalized) return [];

  const tokens: string[] = [];
  const seen = new Set<string>();
  let cjk = '';
  let latin = '';

  const push = (token: string) => {
    if (!token) return;
    const trimmed = token.slice(0, MAX_TOKEN_LENGTH);
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    tokens.push(trimmed);
  };

  const flushCjk = () => {
    push(cjk);
    cjk = '';
  };

  const flushLatin = () => {
    push(latin);
    latin = '';
  };

  for (const ch of normalized) {
    if (CJK_RE.test(ch)) {
      flushLatin();
      cjk += ch;
    } else if (WORD_CHAR_RE.test(ch)) {
      flushCjk();
      latin += ch;
    } else {
      flushCjk();
      flushLatin();
    }
    if (tokens.length >= MAX_TOKENS) break;
  }

  flushCjk();
  flushLatin();
  return tokens.slice(0, MAX_TOKENS);
}

export function buildIndex(docs: SearchDoc[]): IndexedDoc[] {
  return docs.map((doc) => ({
    ...doc,
    normalizedTitle: normalizeText(doc.title),
    normalizedTitleEn: normalizeText(doc.titleEn ?? ''),
    normalizedFields: doc.fields.map((field) => ({
      ...field,
      normalizedText: normalizeText(field.text),
    })),
  }));
}

function scoreText(text: string, token: string): number {
  if (!text || !token) return 0;
  if (text === token) return 100;
  if (text.startsWith(token)) return 80;
  if (text.includes(token)) return 60;
  return 0;
}

function scoreTitleEn(text: string, token: string): number {
  if (!text || !token) return 0;
  if (text === token) return 55;
  if (text.startsWith(token)) return 45;
  if (text.includes(token)) return 35;
  return 0;
}

export function searchIndex(index: IndexedDoc[], query: string, limit = 20): SearchHit[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const hits: SearchHit[] = [];

  for (const doc of index) {
    let total = 0;
    let titleMatches = 0;
    let allTokensInTitle = true;
    let descriptionMatches = 0;
    const matchedFields = new Set<string>();

    for (const token of tokens) {
      const titleScore = scoreText(doc.normalizedTitle, token);
      const titleEnScore = scoreTitleEn(doc.normalizedTitleEn, token);
      let best = Math.max(titleScore, titleEnScore);

      if (titleScore > 0) {
        titleMatches += 1;
        matchedFields.add('title');
      } else {
        allTokensInTitle = false;
      }
      if (titleEnScore > 0) matchedFields.add('titleEn');

      for (const field of doc.normalizedFields) {
        if (!field.normalizedText.includes(token)) continue;
        if (field.weight <= 10) {
          if (descriptionMatches >= 3) continue;
          descriptionMatches += 1;
        }
        best = Math.max(best, field.weight);
        matchedFields.add(field.key);
      }

      if (best <= 0) {
        total = 0;
        break;
      }
      total += best;
    }

    if (total <= 0) continue;
    if (allTokensInTitle) total += 20;
    total += titleMatches * 5;
    total -= Math.min(doc.title.length, 40) * 0.05;

    if (total < MIN_SCORE) continue;

    hits.push({
      doc,
      score: total,
      snippet: buildSnippet(doc, tokens),
      matchedFields: Array.from(matchedFields),
    });
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.doc.title.length !== b.doc.title.length) return a.doc.title.length - b.doc.title.length;
    return a.doc.title.localeCompare(b.doc.title, 'zh');
  });

  return hits.slice(0, limit);
}

function safeSlice(text: string, start: number, end: number): string {
  let safeStart = Math.max(0, Math.min(start, text.length));
  let safeEnd = Math.max(0, Math.min(end, text.length));
  if (safeStart > 0 && safeStart < text.length) {
    const code = text.charCodeAt(safeStart);
    if (code >= 0xdc00 && code <= 0xdfff) safeStart -= 1;
  }
  if (safeEnd > 0 && safeEnd < text.length) {
    const code = text.charCodeAt(safeEnd - 1);
    if (code >= 0xd800 && code <= 0xdbff) safeEnd += 1;
  }
  return text.slice(safeStart, safeEnd);
}

function buildSnippet(doc: IndexedDoc, tokens: string[]): SearchSnippetData | undefined {
  if (tokens.some((token) => doc.normalizedTitle.includes(token) || doc.normalizedTitleEn.includes(token))) {
    return undefined;
  }

  const candidates = [...doc.normalizedFields]
    .filter((field) => field.weight > 0 && field.text)
    .sort((a, b) => b.weight - a.weight);

  for (const field of candidates) {
    for (const token of tokens) {
      if (!field.normalizedText.includes(token)) continue;

      const rawLower = field.text.toLowerCase();
      let rawIndex = rawLower.indexOf(token);
      let matchLength = token.length;

      if (rawIndex < 0) {
        const normalizedIndex = field.normalizedText.indexOf(token);
        if (normalizedIndex < 0) continue;
        rawIndex = normalizedIndex;
        matchLength = token.length;
      }

      const start = Math.max(0, rawIndex - 30);
      const end = Math.min(field.text.length, rawIndex + matchLength + 30);
      const before = safeSlice(field.text, start, rawIndex);
      const match = safeSlice(field.text, rawIndex, rawIndex + matchLength);
      const after = safeSlice(field.text, rawIndex + matchLength, end);

      return {
        fieldKey: field.key,
        label: field.label,
        before: `${start > 0 ? '…' : ''}${before}`,
        match,
        after: `${after}${end < field.text.length ? '…' : ''}`,
      };
    }
  }

  return undefined;
}
