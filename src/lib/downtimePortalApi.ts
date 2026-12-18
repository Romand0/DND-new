// 休整期入口 API 封装：玩家侧投影 / 声明 / 休养效果 / 结算通知投递
import { apiFetch, authHeaders } from './api';
import type { DowntimePlan, DowntimeTimeEntry } from '@/types/story';

/** 投影响应：活动库公开子集 + 我的绑定角色视角（邀请 / 隔离态 / 计划） */
export interface DowntimePortalProjection {
  /** 任一绑定角色存在入口邀请（保持向后兼容的字段名） */
  portalOpen: boolean;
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
  /** 我的绑定角色视角：邀请即桌面入口；隔离态供桌面实时计算剩余可用时间 */
  my: {
    characterId: string;
    characterName: string;
    invitation: { dispatchedAt: number } | null;
    isolation: {
      timerDays: number;
      entries: DowntimeTimeEntry[];
      plan?: DowntimePlan;
      planHistory?: DowntimePlan[];
    } | null;
  }[];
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
  /** 继续以前的活动：沿用历史计划的累计进度（0 ≤ x ≤ workdayCost） */
  continueProgress?: number;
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

/** 结算结果通知投递（玩家为本人角色 / DM 为任意角色；写入失败由调用方吞错） */
export interface DowntimeNoticeBody {
  notices: {
    characterId: string;
    eventType: 'downtime_settled' | 'downtime_recalled' | 'downtime_assigned';
    summary: string;
    link?: string;
  }[];
}

export async function pushDowntimeNotices(body: DowntimeNoticeBody): Promise<{ ok: boolean; pushed: number }> {
  return apiFetch<{ ok: boolean; pushed: number }>('/story/downtime-notice', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}
