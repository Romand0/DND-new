import { apiFetch } from '@/lib/api';
import type {
  WorkshopAbility,
  WorkshopDraftInput,
  WorkshopDraftPatch,
  WorkshopFilters,
  WorkshopReviewAction,
  WorkshopSubmission,
} from '@/types/workshop';

function queryString(filters?: WorkshopFilters): string {
  const params = new URLSearchParams();
  if (filters?.kind) params.set('kind', filters.kind);
  if (filters?.status) params.set('status', filters.status);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function fetchWorkshopSubmissions(
  filters?: WorkshopFilters,
): Promise<WorkshopSubmission[]> {
  return apiFetch<WorkshopSubmission[]>(`/workshop${queryString(filters)}`);
}

export async function fetchWorkshopSubmission(id: string): Promise<WorkshopSubmission> {
  return apiFetch<WorkshopSubmission>(`/workshop/drafts/${encodeURIComponent(id)}`);
}

export async function createWorkshopDraft(input: WorkshopDraftInput): Promise<WorkshopSubmission> {
  return apiFetch<WorkshopSubmission>('/workshop/drafts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function saveWorkshopDraft(
  id: string,
  patch: WorkshopDraftPatch,
): Promise<WorkshopSubmission> {
  return apiFetch<WorkshopSubmission>(`/workshop/drafts/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export async function submitWorkshopDraft(id: string): Promise<WorkshopSubmission> {
  return apiFetch<WorkshopSubmission>(`/workshop/drafts/${encodeURIComponent(id)}/submit`, {
    method: 'POST',
  });
}

export async function withdrawWorkshopDraft(id: string): Promise<WorkshopSubmission> {
  return apiFetch<WorkshopSubmission>(`/workshop/drafts/${encodeURIComponent(id)}/withdraw`, {
    method: 'POST',
  });
}

export async function publishWorkshopDraft(id: string): Promise<WorkshopSubmission> {
  return apiFetch<WorkshopSubmission>(`/workshop/drafts/${encodeURIComponent(id)}/publish`, {
    method: 'POST',
  });
}

export async function reviewWorkshopSubmission(
  id: string,
  action: WorkshopReviewAction,
  note?: string,
): Promise<WorkshopSubmission> {
  return apiFetch<WorkshopSubmission>(
    `/workshop/submissions/${encodeURIComponent(id)}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ action, note }),
    },
  );
}

export async function fetchWorkshopAbilities(includeArchived = false): Promise<WorkshopAbility[]> {
  const suffix = includeArchived ? '?includeArchived=1' : '';
  return apiFetch<WorkshopAbility[]>(`/workshop/abilities${suffix}`);
}

export async function resetWorkshopSeed(
  kind: 'equipment' | 'spell',
  seedId: string,
): Promise<{ ok: boolean; deleted: number }> {
  return apiFetch<{ ok: boolean; deleted: number }>(
    `/workshop/items/${kind}/${encodeURIComponent(seedId)}/reset-seed`,
    { method: 'POST' },
  );
}


export async function archiveWorkshopItem(
  kind: 'equipment' | 'spell' | 'ability',
  id: string,
): Promise<{ ok: boolean; archived: boolean }> {
  return apiFetch<{ ok: boolean; archived: boolean }>(
    `/workshop/items/${kind}/${encodeURIComponent(id)}/archive`,
    { method: 'POST' },
  );
}

export async function unarchiveWorkshopItem(
  kind: 'equipment' | 'spell' | 'ability',
  id: string,
): Promise<{ ok: boolean; archived: boolean }> {
  return apiFetch<{ ok: boolean; archived: boolean }>(
    `/workshop/items/${kind}/${encodeURIComponent(id)}/unarchive`,
    { method: 'POST' },
  );
}

export async function deleteWorkshopItem(
  kind: 'equipment' | 'spell' | 'ability',
  id: string,
): Promise<{ ok: boolean; deleted: boolean }> {
  return apiFetch<{ ok: boolean; deleted: boolean }>(
    `/workshop/items/${kind}/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}
