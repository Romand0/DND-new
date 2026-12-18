// 圆桌消息信箱类型（与 functions/api/table/_shared.ts 同构）
import type { AbilityKey } from './character';
import type { SpellCastDecisionPayload, SpellCastRequestPayload } from './spellCast';
import type { EquipmentItem } from './equipment';
import type { DowntimePlan } from './story';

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

/** 任务子类型：检定（一次性掷骰）/ 目标委托（长驻，可标记完成）。检定是任务的一类。 */
export type ObjectiveTaskKind = 'objective';
/** 任务类别：缺省 objective；downtime/travel 供剧情场景派生的任务归类 */
export type ObjectiveTaskCategory = 'objective' | 'downtime' | 'travel';
export type TableMessageStatus = 'pending' | 'processing' | 'answered' | 'cancelled';

/** 检定类别：属性检定 / 技能检定 / 豁免检定 */
export type CheckKind = 'ability' | 'skill' | 'save';

/** DC 可见性模式：明牌 / 隐藏 DC 显判定 / 仅回传数值 */
export type DcMode = 'open' | 'hidden_dc' | 'value_only';

export interface CheckRequestPayload {
  characterId: string;
  characterName: string;
  checkKind: CheckKind;
  checkKey: string;
  checkLabel: string;
  dc: number;
  dcMode: DcMode;
  note: string;
}

export interface CheckBonusItem {
  label: string;
  value: number;
}

export interface CheckResultPayload {
  replyTo: string;
  d20s: number[];
  d20Kept: number;
  rollMode: 'advantage' | 'disadvantage' | 'none';
  modeReasons: string[];
  bonuses: CheckBonusItem[];
  appliedValue: number;
  autoOutcome: 'success' | 'fail' | null;
  submittedAt: number;
}

/** 目标委托任务（type=task, taskKind=objective）：DM 定向投给角色绑定玩家，玩家可标记完成 */
export interface ObjectiveTaskPayload {
  taskKind: ObjectiveTaskKind;
  /** 任务类别，缺省按 objective 处理 */
  taskCategory?: ObjectiveTaskCategory;
  characterId: string;
  characterName: string;
  title: string;
  detail: string;
  reward?: string;
  dueNote?: string;
  assignedAt: number;
}

/** 目标委托完成回执（type=task_result）：玩家标记完成 → DM 收件 */
export interface ObjectiveTaskResultPayload {
  replyTo: string;
  note?: string;
  completedAt: number;
}

/** 回合中途决策点请求（玩家发起 → DM 裁定；躲藏 + 手作休整审批） */
export interface DecisionRequestPayload {
  characterId: string;
  characterName: string;
  decisionKind: 'hide' | 'downtime_craft';
  decisionLabel: string;
  note: string;
  /** decisionKind='downtime_craft' 专用：声明数据（DM 批准时据此激活计划） */
  downtimeCraft?: {
    /** 旧活动库 id（纠偏后玩家自声明，缺省） */
    activityId?: string;
    activityLabel?: string;
    kind: 'crafting';
    targetText: string;
    targetItemId?: string;
    workdayCost: number;
    dailyCostGp?: number;
  };
  campaignId?: string;
}

/** 决策点裁定结果（DM 回填 → 玩家端恢复操作） */
export interface DecisionResultPayload {
  replyTo: string;
  approved: boolean;
  reason?: string;
  submittedAt: number;
}

/** 休整计划规划请求（第 2 天结算闸自动生成）：玩家选「继续此活动」或「换个活动」 */
export interface PlanRequestPayload {
  characterId: string;
  characterName: string;
  /** 旧计划快照（自含字段，随结算终态截取；choice 不持久化，结果看 planHistory） */
  planSnapshot: DowntimePlan;
  askedAt: number;
}

/** DM 抛送的观战邀请：玩家一键加入实时战斗房间（/player/spectate?room=<roomId>） */
export interface SpectateInvitePayload {
  roomId: string;
  title: string;
}

/** 物资投送形态：商店开放 / 宝藏只读 / 装备到货 */
export type SupplyKind = 'shop' | 'treasure' | 'equipment';

/** 物资通知里单条物品（宝藏与装备共用，快照可选） */
export interface SupplyItem {
  name: string;
  quantity: number;
  unitPrice?: { amount: number; unit: 'pp' | 'gp' | 'ep' | 'sp' | 'cp' };
  category?: string;
  equipmentId?: string;
  equipmentSnapshot?: EquipmentItem;
}

/** 物资通知（type=supply）：不可变信息类消息，payload 只读 */
export interface SupplyPayload {
  supplyKind: SupplyKind;
  shopId?: string;
  shopTitle?: string;
  treasureId?: string;
  title?: string;
  currency?: { pp: number; gp: number; ep: number; sp: number; cp: number };
  items?: SupplyItem[];
  experience?: number;
  characterId?: string;
  characterName?: string;
  note?: string;
  snapshotAt?: number;
  deliveredAt?: number;
}

/** 玩家当前所在观战房间（每人同时最多一场） */
export interface CurrentSpectateRoom {
  roomId: string;
  title: string;
  campaignId: string | null;
  fromUserId: string;
  createdAt: number;
  updatedAt: number;
}

/** DM 当前投送中的战斗（按房间聚合收件人数） */
export interface ActiveSpectateRoom {
  roomId: string;
  title: string;
  campaignId: string | null;
  recipients: number;
  updatedAt: number;
}

/** 当前战局总览中的玩家（角色共享玩家的当前战局） */
export interface SpectateOverviewPlayer {
  userId: string;
  username: string;
  characters: { id: string; name: string }[];
  roomId: string | null;
  roomTitle: string | null;
  updatedAt: number | null;
}

/** 当前战局总览中的战斗房间 */
export interface SpectateOverviewRoom extends ActiveSpectateRoom {
  players: { userId: string; username: string; characterNames: string[] }[];
}

export interface SpectateOverview {
  players: SpectateOverviewPlayer[];
  rooms: SpectateOverviewRoom[];
}

export interface TableMessage {
  id: string;
  campaignId: string | null;
  fromUserId: string;
  toUserId: string;
  type: TableMessageType;
  payload:
    | CheckRequestPayload
    | CheckResultPayload
    | ObjectiveTaskPayload
    | ObjectiveTaskResultPayload
    | SpectateInvitePayload
    | DecisionRequestPayload
    | DecisionResultPayload
    | SpellCastRequestPayload
    | SpellCastDecisionPayload
    | SupplyPayload
    | PlanRequestPayload;
  status: TableMessageStatus;
  replyMessageId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface BoundCharacterInfo {
  id: string;
  name: string;
  class: string;
  level: number;
  race: string;
  boundUserId?: string;
  boundUserName?: string;
}

/** 技能 key → 中文名 + 关联能力（18 技能，与 types/character.ts Skills 字段同名） */
export const SKILL_LABELS: Record<string, { label: string; ability: AbilityKey }> = {
  acrobatics: { label: '特技', ability: 'dexterity' },
  animalHandling: { label: '驯兽', ability: 'wisdom' },
  arcana: { label: '奥秘', ability: 'intelligence' },
  athletics: { label: '运动', ability: 'strength' },
  deception: { label: '欺瞒', ability: 'charisma' },
  history: { label: '历史', ability: 'intelligence' },
  insight: { label: '洞悉', ability: 'wisdom' },
  intimidation: { label: '威吓', ability: 'charisma' },
  investigation: { label: '调查', ability: 'intelligence' },
  medicine: { label: '医药', ability: 'wisdom' },
  nature: { label: '自然', ability: 'intelligence' },
  perception: { label: '察觉', ability: 'wisdom' },
  performance: { label: '表演', ability: 'charisma' },
  persuasion: { label: '游说', ability: 'charisma' },
  religion: { label: '宗教', ability: 'intelligence' },
  sleightOfHand: { label: '巧手', ability: 'dexterity' },
  stealth: { label: '隐匿', ability: 'dexterity' },
  survival: { label: '生存', ability: 'wisdom' },
};

export const ABILITY_LABELS: Record<AbilityKey, string> = {
  strength: '力量',
  dexterity: '敏捷',
  constitution: '体质',
  intelligence: '智力',
  wisdom: '感知',
  charisma: '魅力',
};
