// 休整期入口 API 封装：玩家侧投影 / 声明 / 休养效果
import { apiFetch, authHeaders } from './api';
import type { DowntimePlan } from '@/types/story';

/** 投影响应：当前休整场景公开子集 + 玩家绑定角色的计划 */
export interface DowntimePortalProjection {
  portalOpen: boolean;
  scene: { sceneId: string; title: string; locationName: string; days: number } | null;
  activities: {
    id: string;
    label: string;
    kind: 'crafting' | 'profession' | 'recuperation' | 'training' | 'scrollScribing';
    targetText: string;
    costDays: number;
    dailyCostGp: number;
    checkKind?: string;
    dc?: number;
  }[];
  plans: (DowntimePlan & { characterId: string; characterName: string })[];
  planHistory: (DowntimePlan & { characterId: string; characterName: string })[];
}

export async function fetchDowntimePortal(): Promise<DowntimePortalProjection> {
  return apiFetch<DowntimePortalProjection>('/story/downtime-portal', { headers: authHeaders() });
}

export interface DeclarePlanBody {
  characterId: string;
  activityId: string;
  /** 玩家侧目标择取（training/scrollScribing 必需；其余可省略） */
  targetText?: string;
  targetItemId?: string;
  targetProficiencyName?: string;
  targetProficiencyKind?: 'tools' | 'languages';
}

export async function declareDowntimePlan(body: DeclarePlanBody): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/story/downtime-plan', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}

export async function declareDowntimeCraft(body: {
  characterId: string;
  decisionKind: 'downtime_craft';
  decisionLabel: string;
  note?: string;
  downtimeCraft: {
    activityId: string;
    activityLabel: string;
    kind: 'crafting';
    targetText: string;
    targetItemId?: string;
    workdayCost: number;
    dailyCostGp?: number;
  };
}): Promise<{ ok: boolean; id: string }> {
  return apiFetch<{ ok: boolean; id: string }>('/table/decision-request', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}

export async function chooseRecuperateEffect(body: {
  characterId: string;
  instanceId: string;
}): Promise<{ ok: boolean; statusName: string }> {
  return apiFetch<{ ok: boolean; statusName: string }>('/story/downtime-recuperate', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}
