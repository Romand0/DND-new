// 休整期入口 API 封装：玩家侧投影 / 声明 / 休养效果 / 结算通知投递
import { apiFetch, authHeaders } from './api';
import type { DowntimePlan, DowntimeTimeEntry } from '@/types/story';

/** 投影响应：我的绑定角色视角（邀请 / 隔离态 / 计划）。activities 已废弃，服务端保留空数组兼容旧客户端 */
export interface DowntimePortalProjection {
  /** 任一绑定角色存在入口邀请（保持向后兼容的字段名） */
  portalOpen: boolean;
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
  kind: 'profession' | 'recuperation' | 'training' | 'scrollScribing';
  /** 目标展示文本（training/scrollScribing 必需；持续型由前端填类型标签） */
  targetText?: string;
  targetItemId?: string;
  targetProficiencyName?: string;
  targetProficiencyKind?: 'tools' | 'languages';
  /** 目标型：工日数（≥1）与每日支出（gp ≥0）；持续型服务端强制 0 */
  workdayCost?: number;
  dailyCostGp?: number;
  /** 持续型声明（profession/recuperation），服务端按 kind 复核 */
  ongoing?: boolean;
  /** 继续以前的活动：沿用历史计划的累计进度（持续型不封顶，目标型 ≤ workdayCost） */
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

/** 休整计划规划请求（DM 投送 / 结算闸自动生成；逐角色一条，同角色 pending 时服务端 409 去重） */
export interface PlanRequestBody {
  characterId: string;
  characterName: string;
  planSnapshot: Record<string, unknown>;
}

export async function pushPlanRequest(body: PlanRequestBody): Promise<{ ok: boolean; id: string }> {
  return apiFetch<{ ok: boolean; id: string }>('/table/plan-request', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}

/** 答复规划请求：continue=继续此活动（仅关闭弹窗）；switch=换个活动（服务端撤回计划） */
export async function decideDowntimePlanRequest(body: {
  replyTo: string;
  choice: 'continue' | 'switch';
}): Promise<{ ok: boolean; choice: string; revoked: boolean }> {
  return apiFetch<{ ok: boolean; choice: string; revoked: boolean }>('/table/plan-decision', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
}

/** 玩家/DM 主动撤回进行中计划（换活动入口备用；隔离与计时保留） */
export async function revokeDowntimePlan(characterId: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/story/downtime-revoke', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ characterId }),
  });
}
