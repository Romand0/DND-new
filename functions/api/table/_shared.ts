// functions/api/table/_shared.ts
// 圆桌消息信箱共享类型与校验（前后端各自声明同构常量，避免跨端 import）
import type { Env } from '../../_utils';

export type TableMessageType =
  | 'check_request'
  | 'check_result'
  | 'task'
  | 'task_result'
  | 'spectate_invite'
  | 'decision_request'
  | 'decision_result'
  | 'spell_request'
  | 'spell_result'
  | 'supply'
  | 'plan_request';
export type TableMessageStatus = 'pending' | 'processing' | 'answered' | 'cancelled';
export type CheckKind = 'ability' | 'skill' | 'save';
export type DcMode = 'open' | 'hidden_dc' | 'value_only';
export type SupplyKind = 'shop' | 'treasure' | 'equipment';

/** 物资通知 payload（type=supply）：不可变信息类消息 */
export interface SupplyPayload {
  supplyKind: SupplyKind;
  shopId?: string;
  shopTitle?: string;
  treasureId?: string;
  title?: string;
  currency?: { pp: number; gp: number; ep: number; sp: number; cp: number };
  items?: {
    name: string;
    quantity: number;
    unitPrice?: { amount: number; unit: string };
    category?: string;
    equipmentId?: string;
    equipmentSnapshot?: unknown;
  }[];
  experience?: number;
  characterId?: string;
  characterName?: string;
  note?: string;
  snapshotAt?: number;
  deliveredAt?: number;
}

export interface SpectateInvitePayload {
  roomId: string;
  title: string;
}

/** 休整计划规划请求（第 2 天结算闸自动生成）：玩家选「继续此活动」或「换个活动」 */
export interface PlanRequestPayload {
  characterId: string;
  characterName: string;
  /** 旧计划快照（结构化透传，服务端不解释字段语义） */
  planSnapshot: Record<string, unknown>;
  askedAt: number;
}

/** 回合中途决策点请求（玩家发起 → DM 裁定；躲藏 + 手作休整审批） */
export interface DecisionRequestPayload {
  characterId: string;
  characterName: string;
  decisionKind: 'hide' | 'downtime_craft';
  decisionLabel: string;
  note: string;
  /** decisionKind='downtime_craft' 专用：声明数据（DM 批准时据此激活计划） */
  downtimeCraft?: DowntimeCraftPayload;
  campaignId?: string;
}

/** 手作休整审批携带的计划数据 */
export interface DowntimeCraftPayload {
  activityId: string;
  activityLabel: string;
  kind: 'crafting';
  targetText: string;
  targetItemId?: string;
  workdayCost: number;
  dailyCostGp?: number;
}

/** 决策点裁定结果（DM 回填 → 玩家端恢复操作） */
export interface DecisionResultPayload {
  replyTo: string;
  approved: boolean;
  reason?: string;
  submittedAt: number;
}

export interface TableMessageRow {
  id: string;
  campaign_id: string | null;
  from_user_id: string;
  to_user_id: string;
  type: string;
  payload: string;
  status: string;
  reply_message_id: string | null;
  created_at: number;
  updated_at: number;
}

const CHECK_KINDS: CheckKind[] = ['ability', 'skill', 'save'];
const DC_MODES: DcMode[] = ['open', 'hidden_dc', 'value_only'];

export function isValidCheckKind(v: unknown): v is CheckKind {
  return typeof v === 'string' && CHECK_KINDS.includes(v as CheckKind);
}

export function isValidDcMode(v: unknown): v is DcMode {
  return typeof v === 'string' && DC_MODES.includes(v as DcMode);
}

/** 查某角色卡的绑定账号（最早绑定的账号为准；无绑定返回 null） */
export async function findBoundUserId(env: Env, characterId: string): Promise<string | null> {
  const row = await env.DB
    .prepare(
      `SELECT user_id FROM user_characters WHERE character_id = ?
       ORDER BY created_at ASC LIMIT 1`
    )
    .bind(characterId)
    .first<{ user_id: string }>();
  return row?.user_id ?? null;
}

/** 校验 user 与 character 的绑定关系是否存在 */
export async function isCharacterBoundTo(env: Env, userId: string, characterId: string): Promise<boolean> {
  const row = await env.DB
    .prepare('SELECT 1 AS ok FROM user_characters WHERE user_id = ? AND character_id = ?')
    .bind(userId, characterId)
    .first<{ ok: number }>();
  return row?.ok === 1;
}

/** 团组内所有已绑定角色的玩家账号（去重），供全桌投放广播 */
export async function listBoundUserIds(env: Env, campaignId: string): Promise<string[]> {
  const result = await env.DB
    .prepare(
      `SELECT DISTINCT uc.user_id AS user_id
       FROM user_characters uc JOIN characters c ON c.id = uc.character_id
       WHERE c.campaign_id = ?`,
    )
    .bind(campaignId)
    .all<{ user_id: string }>();
  return (result.results ?? []).map(r => r.user_id).filter(Boolean);
}

/**
 * 查团组的 DM 账号：优先 campaign_members 中 role='dm' 的成员；
 * 无团组/未标记时回退站点管理员（is_admin=1，最早注册者）。
 */
export async function findDmUserId(env: Env, campaignId: string | null): Promise<string | null> {
  if (campaignId) {
    const member = await env.DB
      .prepare(
        `SELECT user_id FROM campaign_members
         WHERE campaign_id = ? AND role = 'dm'
         ORDER BY joined_at ASC LIMIT 1`
      )
      .bind(campaignId)
      .first<{ user_id: string }>();
    if (member?.user_id) return member.user_id;
  }
  const admin = await env.DB
    .prepare('SELECT id FROM users WHERE is_admin = 1 ORDER BY created_at ASC LIMIT 1')
    .first<{ id: string }>();
  return admin?.id ?? null;
}

/** 消息行 → API 形状（payload 解析为对象；解析失败保底空对象不炸整个信箱） */
export function toApiMessage(row: TableMessageRow) {
  let payload: unknown = {};
  try {
    payload = JSON.parse(row.payload);
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    campaignId: row.campaign_id,
    fromUserId: row.from_user_id,
    toUserId: row.to_user_id,
    type: row.type,
    payload,
    status: row.status,
    replyMessageId: row.reply_message_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
