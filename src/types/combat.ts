// src/types/combat.ts
import type { CastStepLog } from './castStep';
import type { AbilityKey, SpellSlotLevel, HandSlot } from './character';
import type { DamageAffinitySet } from './damage';
import type { StatusInstance } from './status';

// ===== 新增：体型枚举 =====
/** 体型级别：0=微型, 1=小型, 2=中型, 3=大型, 4=巨型, 5=超巨型 */
export type CreatureSize = 0 | 1 | 2 | 3 | 4 | 5;
export const CREATURE_SIZE_LABELS: Record<CreatureSize, string> = {
  0: '微型', 1: '小型', 2: '中型', 3: '大型', 4: '巨型', 5: '超巨型',
};

// ===== 新增：种类枚举 =====
export type CreatureType =
  | 'aberration' | 'beast' | 'celestial' | 'construct'
  | 'dragon' | 'elemental' | 'fey' | 'fiend'
  | 'giant' | 'humanoid' | 'monstrosity' | 'ooze'
  | 'plant' | 'undead';

export const CREATURE_TYPE_LABELS: Record<CreatureType, string> = {
  aberration: '异怪', beast: '野兽', celestial: '天界生物', construct: '构装生物',
  dragon: '龙类', elemental: '元素生物', fey: '精类', fiend: '邪魔',
  giant: '巨人', humanoid: '类人生物', monstrosity: '怪兽', ooze: '泥怪',
  plant: '植物', undead: '不死生物',
};

// 种子 / 解析器存 "1/8""1/4""1/2"；编辑器 number input 可能写出 "0.25"。筛选与排序一律先归一。
export const CR_FILTER_VALUES = [
  '0', '1/8', '1/4', '1/2',
  '1', '2', '3', '4', '5', '6', '7', '8', '9',
  '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20',
] as const;

const CR_DECIMAL_TO_FRACTION: Record<string, string> = {
  '0.125': '1/8',
  '0.25': '1/4',
  '0.5': '1/2',
};

/** 任意 CR 表示 → 规范字符串（"1/4" / "2"）；无法解析返回 null */
export function normalizeCr(raw: string | number | undefined | null): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).trim().replace(/⁄/g, '/');
  if (s === '—' || s === '无') return null;
  if (CR_DECIMAL_TO_FRACTION[s]) return CR_DECIMAL_TO_FRACTION[s];
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const v = Number(frac[1]) / Number(frac[2]);
    if (Math.abs(v - 0.125) < 1e-9) return '1/8';
    if (Math.abs(v - 0.25) < 1e-9) return '1/4';
    if (Math.abs(v - 0.5) < 1e-9) return '1/2';
    return s.replace(/\s+/g, '');
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  if (Math.abs(n - 0.125) < 1e-9) return '1/8';
  if (Math.abs(n - 0.25) < 1e-9) return '1/4';
  if (Math.abs(n - 0.5) < 1e-9) return '1/2';
  if (Number.isInteger(n)) return String(n);
  return String(n);
}

/** 规范 CR → 数值，供排序；未知排最后 */
export function crToNumber(raw: string | number | undefined | null): number {
  const canon = normalizeCr(raw);
  if (canon === null) return Number.POSITIVE_INFINITY;
  const frac = canon.match(/^(\d+)\/(\d+)$/);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const n = Number(canon);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

/** 被动检定三件套（D&D 5e：被动感知/被动洞察/被动调查；基础 10，优势 +5 / 劣势 -5 由使用场景修饰） */
export interface PassiveChecks {
  perception: number;
  insight: number;
  investigation: number;
}

/** 反应触发类型（通用反应引擎）：决定检测时机与解决方式 */
export type ReactionTrigger =
  | 'move_leave_reach'   // 移动者离开触及范围（借机攻击）
  | 'enter_reach'        // 移动者进入触及范围（哨兵）
  | 'attack_targeted'    // 被指定为攻击目标（护盾术）
  | 'ally_attacked'      // 盟友被攻击（守护）
  | 'damage_taken'       // 受到伤害（减伤/反击）
  | 'melee_miss'         // 近战攻击未命中（战斗大师反击）
  | 'spell_cast';        // 他人施法（法术反制）

/** 反应解决方式：决定弹窗主体与落地链路 */
export type ReactionResolution =
  | 'attack'           // 走 CombatAttackModal 攻击链（借机攻击）
  | 'spell'            // 提示 DM 走既有法术流程（护盾术等）
  | 'status'           // 挂状态/附加效果
  | 'damage_modifier'  // 伤害结算前修正（减伤/反弹）
  | 'movement';        // 强制位移（复用 useForcedMove）

/**
 * 未决反应机会（通用反应引擎）：触发事件快照 + 解决所需上下文。
 * 挂在持有者 Combatant.pendingReactions 上（战斗临时数据，与 EquipmentChanges 同层级）。
 * 生命周期：检测只读入队 → 弹窗确认（二次校验）→ 消费 consumed + reactionUsed → 回合过期清除。
 */
export interface ReactionPrompt {
  id: string;
  /** 反应持有者（行使反应的一方） */
  ownerId: string;
  /** 反应定义稳定键（builtin:opportunity_attack / spell:<id> / feature:<名> ...） */
  definitionId: string;
  /** 定义显示名（写入时快照，避免定义/法术库变动后历史 prompt 无法展示） */
  definitionName?: string;
  /** 触发事件摘要（写入时快照，如「受到 12 点火焰伤害」「施放《火球术》」） */
  eventLabel?: string;
  trigger: ReactionTrigger;
  /** 产生时的放映回合；跨回合推进未处理即过期清除 */
  round: number;
  consumed: boolean;
  /** 触发事件快照（按 trigger 取用对应字段） */
  /** 移动者（move_leave_reach / enter_reach） */
  moverId?: string;
  /** 攻击方（attack_targeted / ally_attacked / damage_taken） */
  attackerId?: string;
  /** 施法者（spell_cast） */
  casterId?: string;
  /** 事件目标（被攻击/被施法/受伤方） */
  targetId?: string;
  /** 触发时移动者起点格（借机攻击的有效攻击距离按此格计算） */
  fromPos?: { col: number; row: number };
  /** 移动者落点格 */
  toPos?: { col: number; row: number };
  /** 伤害量（damage_taken） */
  amount?: number;
  /** 伤害类型（damage_taken） */
  damageType?: string;
  /** 法术 ID（spell_cast） */
  spellId?: string;
  /** 招式拥有者（指挥官奇袭：卓越骰随指挥者角色卡，非实际攻击的盟友） */
  riderOwnerId?: string;
}

/** 借机攻击机会（v1 兼容别名）：通用 prompt 的「移动离开触及」特例 */
export type ReactionOpportunity = ReactionPrompt;

/** 荒野变形状态（德鲁伊）：变身 = 参战者战斗形状按野兽模板替换，快照保存原形数据供还原 */
export interface WildShapeState {
  /** 野兽模板业务键（npcTemplateStore.templateId，如 wolf） */
  beastKey: string;
  /** 野兽显示名（狼/巨狼蛛/…） */
  beastName: string;
  /** 原形快照：恢复原形（自愿解除 / 野兽 HP 归 0）时还原 */
  snapshot: {
    name: string;
    currentHp?: number;
    maxHp?: number;
    ac?: number;
    attacks?: NpcAttack[];
    speed?: number;
    creatureSize?: CreatureSize;
    creatureType?: CreatureType;
    templateId?: string;
    note?: string;
    /** 变身覆盖的六维（力/敏/体按野兽数据，智/魅/感保留原形）；还原时清回 */
    strength?: number;
    dexterity?: number;
    constitution?: number;
    intelligence?: number;
    wisdom?: number;
    charisma?: number;
    proficiencyBonus?: number;
  };
}

export type CoverTier = 'half' | 'three_quarters' | 'total';

/** 视觉感官结构化尺数（NPC 从 senses 文本解析；PC 从特性派生）。undefined = 无该感官 */
export interface CombatantSenses {
  darkvision?: number;
  blindsight?: number;
  truesight?: number;
  tremorsense?: number;
}

export interface Combatant {
  id: string;
  name: string;
  initiative: number;
  ac?: number;
  maxHp?: number;
  currentHp?: number;
  tempHp?: number;
  isDead?: boolean;
  /** 昏迷（HP 归零但未死亡）：表格表头黯淡，棋子变灰 */
  isUnconscious?: boolean;
  /** 失能（Incapacitated）：无法执行任何动作或反应，actions 视为 0；模拟模式下同样生效 */
  isIncapacitated?: boolean;
  /**
   * 专注状态（D&D 5e）：施展专注类法术成功后自动声明开始。
   * 通行证语义——专注类法术维持的前提；可主动停止、可被伤害豁免失败打断、
   * 失能/昏迷/死亡时禁用（cleanupBrokenConcentration）。战斗临时状态，随 CombatRecord 保留。
   * statusIds：本次施法通过流程附加的状态实例 ID（如防护能量的抗性），
   * 专注结束时由 combatStore.removeConcentrationStatuses 统一联动移除。
   */
  concentration?: { spellName: string; startedRound: number; statusIds?: string[] };
  /** 死亡豁免失败次数（D&D 5e：累计 3 次即死亡） */
  deathSaveFailures?: number;
  /** 死亡豁免成功次数（D&D 5e：累计 3 次即稳定） */
  deathSaveSuccesses?: number;
  /** 战斗层手持左槽：进战时从角色卡备战槽初始化；战斗中切换只写此处，随记录回溯、结束不结算 */
  heldLeft?: HandSlot;
  /** 战斗层手持右槽：语义同 heldLeft */
  heldRight?: HandSlot;
  isPc?: boolean;
  characterId?: string;
  note?: string;
  speed?: number;
  /** 本回合已移动尺数（D&D 5e：每回合开始归零，移动后累加，达到 speed 后不能再走）；仅放映模式下使用，模拟模式始终视为 0 */
  movementUsed?: number;
  /** 速度调整值（因各种效应对速度的影响，如加速/减速法术）；与疾走无关；每回合开始归零 */
  speedModifier?: number;
  /** 疾走额外移动力（疾走动作获得的额外可用移动力，不累加到速度，只增加可用移动力池）；每回合开始归零 */
  dashExtraMovement?: number;
  /** 六大属性值（仅 NPC 参战者携带，用于计算豁免加值；PC 参战者通过 characterId 引用角色卡获取属性） */
  strength?: number;
  dexterity?: number;
  constitution?: number;
  intelligence?: number;
  wisdom?: number;
  charisma?: number;
  /** NPC 熟练加值（从怪物图鉴模板带入；豁免 = 属性调整值 + 熟练属性 × PB） */
  proficiencyBonus?: number;
  /** NPC 熟练豁免属性（从怪物图鉴模板带入，缺省视为无熟练 → 豁免 = 纯调整值） */
  proficientSaves?: AbilityKey[];
  /** NPC 实例子 ID，格式 `{templateId}-{random}`，从模板创建时自动带入 */
  childId?: string;
  /** 模板 ID 引用（从模板创建时带入） */
  templateId?: string;
  /** 伤害抗性/易伤/免疫快照（从模板创建时解析并固化，旧记录可按 templateId 回退） */
  damageAffinities?: DamageAffinitySet;
  /** 状态免疫（从怪物图鉴模板带入；状态挂载时拦截） */
  conditionImmunities?: string[];
  /** 被动检定快照（PC 入战派生：10 + 属性调整 + 技能熟练/专精 + 特性修正） */
  passiveChecks?: PassiveChecks;
  /** 黑暗视觉尺数（PC 入战派生：种族/特性条目；undefined = 无黑暗视觉） */
  darkvision?: number;
  /** 视觉感官结构化（NPC 从图鉴 senses 文本解析；PC 由黑暗视觉派生同步写入 darkvision 字段） */
  senses?: CombatantSenses;
  /** 掩护等级（DM 在参战者面板标注；攻击弹窗可单次覆盖）。total = 全身掩护，直接瞄准被阻断 */
  coverTier?: CoverTier | null;
  /** 反应是否已用（5e：每个回合 1 个反应，自己回合开始时恢复；undefined 视为未用） */
  reactionUsed?: boolean;
  /** 一次性反应移动授权（战斗大师灵动攻击）：持有时该参战者可移动一次，豁免指定生物的借机攻击。
   *  仅作为沙盘移动判定的豁免标记，移动完成后由 DM 端清除。 */
  moveGrant?: {
    /** 免借机攻击的目标（原攻击目标）；缺省 = 不豁免任何借机 */
    exemptFromId?: string;
    /** 授予者 combatantId（战斗大师） */
    grantedBy: string;
    /** 授予回合（放映轮次，用于回合清理兜底） */
    grantRound: number;
  };
  /** 未决反应机会（借机攻击窗口；处理后消费，跨回合推进过期清除） */
  pendingReactions?: ReactionOpportunity[];
  /** 魔法抗性（Magic Resistance）：对法术及魔法效应的豁免检定具有优势；NpcCreator 从模板特质「魔法抗性」识别 */
  magicResistance?: boolean;
  /** 传奇抗性剩余次数（Legendary Resistance）：豁免失败可改为成功；按 CR÷3 上取整初始化 */
  legendaryResistanceLeft?: number;
  /** 传奇抗性总次数（战斗开始时定死，用于 UI 显示「剩 N/总 M」） */
  legendaryResistanceTotal?: number;
  /** 多重攻击结构（从模板带入，动作面板显示构成提醒） */
  multiattack?: { count: number; name: string }[];
  /** 吐息武器（从模板带入；动作面板「吐息武器」入口走 aoe_save 通道自动豁免结算） */
  breathWeapon?: NpcTemplate['breathWeapon'];
  /** 天生施法（从模板带入：施法属性/DC/命中/法术列表，动作面板展示） */
  spellcasting?: {
    ability: string;
    dc: number;
    attackBonus?: number;
    groups?: SpellcastingGroup[];
  };
  /** NPC 施法可用次数消耗（ring → 本场已用次数；随 combatants 快照还原回溯） */
  spellcastingUsage?: Record<string, number>;
  /** 再生恢复量（每回合开始，从模板再生特质带入） */
  regenAmount?: number;
  /** 再生失效条件（如「火焰伤害」；受该类伤害时再生下回合失效） */
  regenNegate?: string;
  /** 再生本回合失效标记（受到 regenNegate 类型伤害时置位，回合开始时消费清除） */
  regenSuppressed?: boolean;
  /** NPC 攻击方式（从模板带入） */
  attacks?: NpcAttack[];
  /** 荒野变形状态（德鲁伊 PC）：存在 = 已处于野兽形态，参战者战斗字段已被野兽数据覆盖 */
  wildShape?: WildShapeState;
  /** 当前可用动作数（放映模式每回合恢复，模拟模式无限） */
  actions?: number;
  /** 体型级别（0=微型…5=超巨型），仅 NPC 使用 */
  creatureSize?: CreatureSize;
  /** 种类（D&D 5e 生物类型），仅 NPC 使用 */
  creatureType?: CreatureType;
  /** 当前可用附赠动作数（放映模式每回合恢复为 1，模拟模式无限） */
  bonusActions?: number;
  /** 待消费的优劣势标记列表（发起者赋予此参战者的一次性优劣势来源，如协助/法术效果） */
  pendingAdvantageSources?: PendingAdvantageSource[];
  /** 次数型检定奖惩（如激励：剩余次数耗尽即消失；状态型奖惩走 statusManager 不在此列） */
  pendingCheckModifiers?: PendingCheckModifier[];
  /** 言语能力：能否说话或发出声音（true=可以，false=不可以）。默认真，某些状态可剥夺 */
  canSpeak?: boolean;
  /** 手势能力：能否执行 S（手势）成分（true=可以，false=不可以）。默认 true。以下情况置 false：
   * - isIncapacitated（失能）
   * - 导致失能的状态：擒抱、麻痹、石化、震慑、昏迷
   * - DM 手动覆盖 */
  canGesticulate?: boolean;
  // ---- 召唤物专用（全部可选；任一缺失即按普通参战者处理，兼容旧记录）----
  /** 召唤者参战者 id（召唤物专用；undefined = 非召唤物） */
  summonedBy?: string;
  /** 召唤来源法术 id（日志/回溯识别） */
  summonSpellId?: string;
  /** 同一次施法产出的整组标识（多只共享；用于整组到期/移除） */
  summonGroupId?: string;
  /** 施法发生回合（放映轮次；回溯与时长锚点） */
  summonStartedRound?: number;
  /** 到期回合（绝对轮次 = summonStartedRound + duration；undefined = 无到期/手动或模拟） */
  summonExpiresRound?: number;
  /** 配置时长（轮；0 = 永久，仅展示用） */
  summonDurationRounds?: number;
  /** 随召唤者专注中断而消失 */
  summonConcentrationLinked?: boolean;
  /** 控制方：玩家 / DM（缺省按召唤者 isPc 推导） */
  controller?: 'player' | 'dm';
  /** 阵营：用于目标筛选与敌我判定（缺省继承召唤者） */
  faction?: 'ally' | 'enemy' | 'neutral';
  /** 召唤物消亡策略（0 HP 时）：'vanish' 消散 | 'corpse' 留尸 */
  summonDisposal?: 'vanish' | 'corpse';
}

/** 召唤计划：流程 apply_effect(effectType='summon') 产出的待落地规格 */
export interface SummonPlan {
  /** 模板 id（npcTemplateStore）；与 statBlock 二选一 */
  templateId?: string;
  /** 内联 statblock（无模板时兜底） */
  statBlock?: Record<string, unknown>;
  /** 实例数（>=1） */
  count: number;
  /** 时长（轮）；0/undefined = 无到期 */
  durationRounds?: number;
  /** 是否随专注中断消失 */
  concentration?: boolean;
  /** 控制方 */
  controller?: 'player' | 'dm';
  /** 阵营 */
  faction?: 'ally' | 'enemy' | 'neutral';
  /** 落位方式（v1 只实现 near_caster） */
  placement?: 'near_caster' | 'choose';
  /** 消亡策略 */
  disposal?: 'vanish' | 'corpse';
  /** 来源法术 id（写入召唤物 summonSpellId） */
  spellId?: string;
  /** 组标识（缺省由生命周期生成） */
  groupId?: string;
}

export interface NpcTemplate {
  id: string;
  /** 归属团组（null/缺省 = 出版物条目，团组无关全局共享） */
  campaignId?: string | null;
  /** 覆盖/墓碑行指回种子条目的 id（种子与自建条目无此字段） */
  seedId?: string | null;
  /** 墓碑标记：仅删除种子的墓碑行含此字段，合并时剔除对应种子 */
  deleted?: boolean;
  /** 用户自定义的模板唯一标识（如 "goblin"），用于识别同类 NPC */
  templateId: string;
  /** 模板显示名称（如 "哥布林"） */
  name: string;
  /** 挑战等级 */
  cr?: string;
  /** 种族 */
  race?: string;
  /** 职业 */
  class?: string;
  /** 描述 */
  description?: string;
  /** 体型 */
  size?: string;
  /** 种类 */
  type?: string;
  /** 阵营 */
  alignment?: string;
  /** 特殊能力 */
  features?: string;
  /** 感知能力 */
  senses?: string;
  /** 语言 */
  languages?: string;
  /** 来源 */
  source?: string;
  /** 属性值 */
  strength: number;
  dexterity: number;
  constitution: number;
  intelligence: number;
  wisdom: number;
  charisma: number;
  /** 生命值 */
  maxHp: number;
  /** 速度 */
  speed: number;
  /** 护甲等级 */
  ac: number;
  /** 攻击列表 */
  attacks: NpcAttack[];
  /** 体型（枚举） */
  creatureSize?: CreatureSize;
  /** 种类（枚举） */
  creatureType?: CreatureType;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
  // ---- 怪物图鉴 2014 自动入库扩展（全部可选，向后兼容）----
  /** 熟练加值（MM2014 不印，缺失时由解析器按 CR 推导） */
  proficiencyBonus?: number;
  /** PB 是否为推导值（源卡未印） */
  pbDerived?: boolean;
  /** 熟练豁免属性列表（如 saving_throw 流程节点消费） */
  savingThrows?: AbilityKey[];
  /** 技能熟练（名称 + 数据卡标注加值） */
  skills?: { name: string; bonus: number }[];
  /** 生命骰表达式（如 "11d8+44"） */
  hpDice?: string;
  /** 护甲描述（如 "链甲"、"天生护甲"；双形态卡为原文全文） */
  acNote?: string;
  /** 英文名（templateId slug 依据） */
  nameEn?: string;
  /** 经验值 */
  xp?: number;
  /** 伤害抗性（中文标签） */
  damageResistances?: string[];
  /** 伤害免疫 */
  damageImmunities?: string[];
  /** 伤害易伤 */
  damageVulnerabilities?: string[];
  /** 状态免疫 */
  conditionImmunities?: string[];
  /** 附加速度说明（如 "飞行 90 尺"） */
  speedNotes?: string;
  /** 结构化特性条目（数据卡「特性」区，如 好斗/灵活） */
  traits?: { name: string; text: string }[];
  /** 多重攻击结构（解析自同名特质；解析失败无此字段，原文保留在 traits） */
  multiattack?: { count: number; name: string }[];
  /** 吐息武器（解析自特质：充能/形状/DC/豁免属性/伤害；引言与纯效果型无伤害属合理） */
  breathWeapon?: { name: string; recharge?: string; shape?: string; dc?: number; ability?: string; damage?: string; damageDice?: string; damageType?: string; halfOnSave?: boolean }[];
  /** 再生（每回合开始恢复量） */
  regeneration?: { amount: number; negate?: string };
  /** 天生施法（解析自特质：施法属性/DC/攻击命中/环阶分组法术列表；原文未印 DC 或单法术条目解析失败保留 traits） */
  spellcasting?: {
    ability: string;
    dc: number;
    attackBonus?: number;
    groups?: SpellcastingGroup[];
  };
  /** 解析来源目录（去重消歧用） */
  sourceDir?: string;
}

/** 天生施法环阶分组（括号注记/标记结构化：随意=无限；N法术位=总量；每项N/日=组内每项各自 N 次/日；N/日=组总量；缺省=原文无注记，按不设限处理） */
export interface SpellcastingGroup {
  ring: string;
  spells: string[];
  usage?: { kind: 'atWill' | 'slots' | 'perDay' | 'perDayEach'; count?: number };
}

export interface NpcAttack {
  name: string;
  attackBonus: string;
  damage: string;
  damageType: string;
  range: string;
  properties: string[];
  subtype?: string;
  normalRange?: number;
  maxRange?: number;
  /** 双手拿持状态下的伤害骰（"多用"属性） */
  twoHandedDamage?: string;
  /** 武器是否已装填（"装填"属性：当前弹匣状态，true=已装填可射击，false=需装填） */
  loaded?: boolean;
  /** 双手/多用伤害之外的附加文本（如 "外加1d8"、豁免型攻击的命中效果） */
  note?: string;
  /** 攻击是否视为魔法 */
  magical?: boolean;
  /** 武器是否镀银 */
  silvered?: boolean;
  /** 武器是否精金 */
  adamantine?: boolean;
}

export interface RoundAction {
  [combatantId: string]: string;
}

/**
 * 回合快照：拍"该回合刚开始"时的完整战斗状态，用于回溯。
 * - initial 快照：切到放映模式时拍一次，保存在 key `${sessionId}:__initial__`
 * - turn 快照：每次进入新回合（startPlayback + advanceTurn）时按回合拍，key `${sessionId}:${round}:${combatantId}`
 *   （只在第一次拍，保留"回到该回合起始点"的不变形）
 */
export interface TurnSnapshot {
  combatants: Combatant[];
  rounds: RoundAction[];
  battleground: any[];
  equipmentChanges?: Record<string, EquipmentChanges>;
  /** DM 明细表格快照（roundsDm 平行通道，回溯时一并还原） */
  roundsDm?: RoundAction[];
  /** 法术位消耗漏斗快照（回溯时与装备变更一起还原） */
  spellSlotChanges?: Record<string, Partial<Record<SpellSlotLevel, number>>>;
  /** 特性资源消耗漏斗快照（回溯时与法术位漏斗一起还原） */
  featureUses?: Record<string, Record<string, number>>;
  /** 沙盘地形区域快照（回溯时连同棋子一起还原） */
  zones?: import('@/types/battleground').BattlegroundZone[];
  /** 状态机实例快照（回溯时整体还原；legacy 快照缺字段时保持内存现状） */
  statusInstances?: StatusInstance[];
}

/**
 * 动作类型：攻击/施法 已实现（消耗动作）；
 * 疾走/撤离/回避/协助/躲藏/预备/搜索 为预留接口（尚无对应机制，仅留占位）。
 */
export type CombatActionType =
  | 'attack'
  | 'cast'
  | 'dash'
  | 'disengage'
  | 'dodge'
  | 'help'
  | 'hide'
  | 'ready'
  | 'search';

/** 动作类型显示标签 */
export const ACTION_LABELS: Record<CombatActionType, string> = {
  attack: '攻击',
  cast: '施法',
  dash: '疾走',
  disengage: '撤离',
  dodge: '回避',
  help: '协助',
  hide: '躲藏',
  ready: '预备',
  search: '搜索',
};

/** 全部动作类型（用于操作面板展示 / 预留接口枚举） */
export const ALL_ACTIONS: CombatActionType[] = [
  'attack',
  'cast',
  'dash',
  'disengage',
  'dodge',
  'help',
  'hide',
  'ready',
  'search',
];

/**
 * 施法时间是否为「1 动作」。
 * castingTime 是自由文本（如 "1 动作" / "1个动作" / "1 个动作"），
 * 附赠动作 / 反应 不计入「1 动作」。
 */
export function isOneActionCast(castingTime?: string): boolean {
  if (!castingTime) return false;
  if (castingTime.includes('附赠') || castingTime.includes('反应')) return false;
  return castingTime.includes('动作');
}

/**
 * 施法时间是否为「1 附赠动作」。
 * castingTime 自由文本中含"附赠"即判定。
 */
export function isBonusActionCast(castingTime?: string): boolean {
  if (!castingTime) return false;
  return castingTime.includes('附赠');
}

// ============ 附赠动作连带触发关系 ============
// D&D 5e 中，有些动作/法术完成后会「无缝衔接」一个附赠动作触发。
// 例如：武僧「疾风连击」——攻击动作完成后自动附带一次无武技的徒手打击（附赠动作）。
// 另一些触发器的效果是使一个原本需要用动作来实现的效果转而用附赠动作来实现。
// 例如：某些专长允许「以附赠动作施展原本需要 1 动作的法术」。
// 这里定义类型接口，供后续特性/专长/法术注册使用。

/**
 * 连带触发类型：
 * - chain: 动作完成后无缝衔接一个附赠动作效果（被动触发）
 * - convert: 将原本需要动作的效果转为附赠动作实现（主动转换）
 */
export type BonusActionTriggerType = 'chain' | 'convert';

/**
 * 附赠动作连带触发定义
 * 描述「什么动作完成后 → 触发什么附赠动作效果」或「什么动作可以转为附赠动作施展」
 */
export interface BonusActionTrigger {
  /** 唯一标识 */
  id: string;
  /** 触发类型：chain=连带衔接 / convert=动作转附赠 */
  type: BonusActionTriggerType;
  /** 触发条件：描述什么动作/法术/特性完成后触发（如 attack / spell:healing_word / feature:flurry_of_blows） */
  sourceAction: string;
  /** 触发后的附赠动作效果描述（如 "unarmed_strike" / "cast_spell:bonus" / "dash"） */
  triggeredBonusAction: string;
  /** 可读的效果名称（UI 展示用） */
  label?: string;
  /** 是否每回合只能触发一次（默认 true，符合 D&D 5e 大多数连带触发） */
  oncePerRound?: boolean;
  /** 前置条件描述（如 "仅限武僧" / "需消耗 1 气点"），用于 UI 提示 */
  prerequisite?: string;
}

/**
 * 动作→附赠动作转换规则
 * 某些特性允许将特定动作转为附赠动作施展（如「敏捷施法者」专长允许以附赠动作施法）
 */
export interface ActionToBonusConversion {
  /** 唯一标识 */
  id: string;
  /** 被转换的动作标识（如 spell:xxx / action:dash） */
  sourceActionId: string;
  /** 转换后的描述（如 "以附赠动作施展" / "以附赠动作冲刺"） */
  convertedLabel: string;
  /** 前置条件（如 "需有 XX 特性" / "本回合未施放附赠动作法术"） */
  prerequisite?: string;
}

/** 预设任务类型：决定点击跳转的弹窗种类；null = 其他（无跳转） */
export type TurnTodoType =
  | 'save_throw'
  | 'damage_roll'
  | 'condition_check'
  | 'concentration_check'
  | 'death_save'
  | 'concentration_save'
  | 'concentration_maintain';

/** 任务类型标签映射 */
export const TURN_TODO_TYPE_LABELS: Record<TurnTodoType, string> = {
  save_throw: '豁免检定',
  damage_roll: '持续伤害',
  condition_check: '状态检查',
  concentration_check: '专注检定',
  death_save: '死亡豁免',
  concentration_save: '专注豁免',
  concentration_maintain: '专注维持',
};

/** 回合待办事项 */
export interface TurnTodo {
  id: string;
  combatantId: string;
  name: string;
  type: TurnTodoType | null;
  startRound: number;
  endRound: number; // -1 = 无限期
  executed: boolean;
  /**
   * 类型专属附加数据。'concentration_save' 携带 DC、维持的法术与本次伤害来源，
   * 豁免结算（applyConcentrationSaveResult）从这里读 DC；其他类型可不带。
   */
  payload?: {
    dc?: number;
    spellName?: string;
    ability?: string;
    /** 本次承受的最终伤害量（抗性后、临时 HP 吸收前） */
    damage?: number;
    sourceId?: string;
    sourceName?: string;
    sourceKind?: string;
    damageType?: string;
  };
}

export interface CombatRecord {
  id: string;
  title: string;
  combatants: Combatant[];
  rounds: RoundAction[];
  /**
   * DM 明细表格（rounds 的平行通道，稀疏同形状）：含目标名/隐匿值等机密细节，
   * 只投给 DM 端表格显示；DM 手动编辑格时对应 roundsDm 格清空（机器明细失效）。
   */
  roundsDm?: RoundAction[];
  /** 战斗模式：'simulation' 模拟模式（无回合），'playback' 放映模式（有回合） */
  mode?: 'simulation' | 'playback';
  /** 试验场标记：沙盒测试会话（入口一键进入、人偶快速生成、全库调用、仪表盘） */
  isProvingGround?: boolean;
  /** 试验场资源消耗模式：开启后动作/移动/弹药/重装填/法术位按正式战斗规则消耗（默认关闭=无限） */
  resourceConsumption?: boolean;
  /** 回合待办列表（放映模式专用） */
  turnTodos?: TurnTodo[];
  /** 战斗事件流（最近 50 条）：公开信息，随 delta 广播驱动玩家端摘要与动画 */
  combatEvents?: CombatEvent[];
  /**
   * 装备变更信息（战斗期间的"漏斗"，不直接修改角色卡）
   * key 为 combatantId
   */
   equipmentChanges?: Record<string, EquipmentChanges>;
   /**
    * 法术位消耗漏斗（战斗期间的临时副本，与 equipmentChanges 同思想：不直接修改角色卡）。
    * key 为 combatantId，内层 key 为 level1~level9，value 为本场战斗已消耗的法术位数量（正 delta）。
    * 展示与可用性判定一律读「角色卡源 + delta 叠加」；战斗结束随记录丢弃，并入角色卡由战斗结算统一处理。
    */
   spellSlotChanges?: Record<string, Partial<Record<SpellSlotLevel, number>>>;
   /**
    * 特性资源消耗漏斗（主动技能池消耗，与 spellSlotChanges 同思想：战斗内不直接修改角色卡）。
    * key 为 combatantId，内层 key 为 `feature:<池条目名>`，value 为本场战斗已消耗的池量（正 delta）。
    * 可用池量 = 池公式满量 - 角色卡已用 - delta；战斗结束随记录丢弃，并入角色卡由战斗结算统一处理。
    */
   featureUses?: Record<string, Record<string, number>>;
   /**
     * 装填武器状态：key 为 "{combatantId}:{attackId}" 或 "{combatantId}:{attackName}", value=true 已装填
     */
    loadedWeapons?: Record<string, boolean>;
    /**
     * 放映模式：本回合已用过装填武器攻击的参战者（key=combatantId）。
     * 装填武器每回合只能攻击一次，优先级高于额外动作机制。
     * 新回合由 resetTurnTodosForRound 清空。
     */
    loadingAttackedThisRound?: Record<string, boolean>;
    /**
     * 多重攻击序列（方案A：1 个 Attack 动作内按配方出 N 击，5e Multiattack 语义）。
     * key=combatantId；queue 为配方展开后的攻击名序列，pos 为当前击下标；
     * actionConsumed 在序列首击结算时置位——整序列只消耗 1 个动作，后续击共享。
     * 回合开始由 resetActions 清除；从头回溯由 startPlaybackFromBeginning 清空。
     */
    multiattackProgress?: Record<string, { queue: string[]; pos: number; actionConsumed?: boolean }>;
    /**
     * 本回合已发动的每回合一次 rider 特性（key=combatantId，value=特性名列表）。
     * 神圣打击等 perRound rider：getAttackRiders 据此过滤、applyAttackRiders 落地时记账。
     * 新回合由 resetTurnTodosForRound 清空。
     */
    perRoundFeatureUsed?: Record<string, string[]>;
    /** 放映状态持久化：刷新后自动恢复到当前回合并暂停 */
    playbackState?: {
      started: boolean;
      paused: boolean;
      currentTurn: { round: number; combatantId: string } | null;
    };
    /** 施法步骤日志（按 castId 分组的扁平追加数组，副作用延迟原则下仅在收尾时批量写入） */
    castLogs?: CastStepLog[];
    /** 各参战者最近施放的法术栈（spellId，最近在前，截断保留），用于施法列表把上次施放的排前 */
    lastSpellCasts?: Record<string, string[]>;
    /** 模拟模式操作日志（无回合概念，按时间顺序记录参战者操作；放映模式写 rounds 不写此字段） */
    operationLog?: OperationLogEntry[];
    /**
     * 战斗状态机活跃实例（hidden / 专注 / 死亡豁免等）。
     * statusManager 是内存单例，靠本字段跨刷新/换端恢复；只存活跃实例（历史结束即弃）。
     */
    statusInstances?: StatusInstance[];
    /** 战斗结算封存时间戳（存在 = 已结算，记录只读、防重复结算） */
    settledAt?: number;
    createdAt: number;
    updatedAt: number;
}

// ======================
// 战斗结算（Settlement）
// ======================

/** 结算预览：单参战者一行的装备并入明细 */
export interface SettlementEquipLine {
  childId: string;
  name: string;
  /** 角色卡源数量（无源条目为 0） */
  srcQty: number;
  /** 结算后数量（0 = 整件移除） */
  resultQty: number;
  /** 是否因移除记录整件删除 */
  removed: boolean;
  /** 是否为战斗中新增条目（源没有，追加到背包） */
  added: boolean;
}

/** 结算预览：法术位并入明细 */
export interface SettlementSlotLine {
  levelKey: string;
  label: string;
  /** 本场消耗数（spellSlotChanges delta） */
  delta: number;
  used: number;
  max: number;
}

/** 结算预览：状态继承明细 */
export interface SettlementStatusLine {
  instance: import('./status').StatusInstance;
  /** 是否可继承（false 时必须给出排除原因） */
  inheritable: boolean;
  excludeReason?: string;
}

/** 结算预览：特性资源池并入明细 */
export interface SettlementPoolLine {
  /** 池键（feature:<池条目名>） */
  featureKey: string;
  name: string;
  /** 本场消耗数（featureUses delta） */
  delta: number;
  /** 角色卡已用（并入前） */
  used: number;
  /** 池满量（公式实时计算） */
  max: number;
}

/** 结算预览：单参战者分组 */
export interface SettlementEntry {
  combatantId: string;
  characterId: string;
  characterName: string;
  /** 角色卡缺失标记（跳过并入） */
  characterMissing?: boolean;
  equipment: SettlementEquipLine[];
  spellSlots: SettlementSlotLine[];
  /** 特性资源池消耗（主动技能引擎） */
  featurePools: SettlementPoolLine[];
  hp: { from: number; to: number } | null;
  statuses: SettlementStatusLine[];
}

/** 结算预览（弹窗数据源，纯计算无副作用） */
export interface SettlementPreview {
  recordId: string;
  entries: SettlementEntry[];
}

/** 结算勾选结果（DM 逐项勾选后提交） */
export interface SettlementSelections {
  /** combatantId → 勾选并入的 childId 列表 */
  equipmentChildIds: Record<string, string[]>;
  /** 勾选法术位并入的参战者 ID（整体并入该参战者全部环位） */
  spellSlotCombatantIds: string[];
  /** 勾选特性资源池并入的参战者 ID（整体并入该参战者全部池） */
  featurePoolCombatantIds: string[];
  /** 勾选 HP 并入的参战者 ID */
  hpCombatantIds: string[];
  /** combatantId → 勾选继承的状态实例 ID 列表 */
  statusInstanceIds: Record<string, string[]>;
}

/** 模拟模式操作日志条目 */
export interface OperationLogEntry {
    id: string;
    /** 记录时间戳（真实时间） */
    timestamp: number;
    /** 操作主体 combatantId（全局操作可缺省） */
    combatantId?: string;
    /** 操作类别：用于日志面板图标/配色 */
    kind: 'attack' | 'damage' | 'heal' | 'spell' | 'status' | 'move' | 'loot' | 'record';
    /** 操作描述文本 */
    text: string;
}

/**
 * 单个参战者的装备变更信息（"漏斗"）
 * 规则：以子ID (childId) 作为唯一主键
 * - 角色背包 = 信息源（character.equipment）
 * - 变更信息 = 战斗期间 +/- 记录
 * - 战斗背包 = 角色背包 + 应用变更 + 自动合并同名数量
 */
export interface EquipmentChanges {
  /** 战斗中新增物品（例如：拾取）。childId 用于唯一区分，按 childId 去重，自动整理时按名称合并数量 */
  added: Array<{
    childId: string;
    equipment: Record<string, unknown>; // Equipment 序列化快照
  }>;
  /** 战斗中失去物品（例如：投掷/消耗）的 childId 列表 */
  removedChildIds: string[];
  /** 战斗中数量变化：childId -> 数量 delta（正数=增加，负数=减少） */
  quantityDeltas: Record<string, number>;
}

/** 已废除的旧结构（保留兼容读取，不再使用） */
/** @deprecated 请使用 equipmentChanges + 派生战斗背包 */
export interface CombatInventoryItem {
  id: string;
  name: string;
  category: string;
  subtype?: string;
  quantity: number;
  equipmentData: Record<string, unknown>;
  obtainedAt: number;
  source?: string;
}

// =======================
// 优劣势接口类型（advantageRules 引擎用）
// =======================

/** 检定场景类型 —— 引擎据此选择适用的检测器 */
export type CheckScene =
  | 'attack_melee'      // 近战攻击检定
  | 'attack_ranged'     // 远程攻击检定（含投掷远程模式）
  | 'attack_thrown'     // 投掷武器投掷模式（介于近战远程之间）
  | 'spell_attack'      // 法术攻击检定（法术命中判定）
  | 'saving_throw'      // 豁免检定（目标方）
  | 'ability_check'     // 属性检定（D&D 5e：纯能力检定，不含技能）
  | 'skill_check'       // 技能检定（含技能熟练加值的能力检定子集）
  | 'damage';           // 伤害结算（仅展示用，不参与检定判定）

/** 场景通配组 —— PendingAdvantageSource.scene 可用，引擎内按 sceneMatches 前缀匹配 */
export type CheckSceneGroup =
  | 'attack'      // 通配所有攻击检定：attack_melee / attack_ranged / attack_thrown / spell_attack
  | 'check';      // 通配属性+技能检定：ability_check / skill_check

/** 优劣势来源类型标签（用于 UI 颜色区分 + 日志分类） */
export type AdvantageSourceKind =
  | 'equipment'    // 装备相关（不熟练护甲、stealthDisadvantage）
  | 'positional'   // 位置相关（5 尺远程、射程段）
  | 'pending'      // 待消费标记（协助动作、法术效果等一次性来源）
  | 'action'       // 动作相关（dodge/hide 等，本次仅预留）
  | 'condition'    // 状态相关（中毒/束缚/倒地/隐形等，来自 statusManager 状态效果）
  | 'trait'        // 特质相关（魔法抗性等，来自怪物图鉴特质识别）
  | 'environment'  // 环境相关（黑暗/微光可见性、光照感官判定）
  | 'manual';      // DM 手动覆盖

/** 优劣势原因条目 */
export interface AdvantageReason {
  /** 来源类型 */
  kind: AdvantageSourceKind;
  /** 具体来源描述（如"不熟练的护甲"、"协助（来自 队友A）"） */
  label: string;
  /** 关联的 pendingSourceId（如来自待消费标记） */
  pendingSourceId?: string;
  /** 关联的状态实例 ID（kind='condition' 时，用于 UI 追溯来源状态） */
  statusInstanceId?: string;
}

/** 优劣势检测结果 */
export interface AdvantageResult {
  advantage: AdvantageReason[];
  disadvantage: AdvantageReason[];
}

/** 手动模式 */
export type ManualMode = 'none' | 'advantage' | 'disadvantage';

/** 手动记录的资源消耗类型：动作 / 附赠动作 / 反应 / 不消耗 */
export type ManualActionCost = 'action' | 'bonus' | 'reaction' | 'free';

/**
 * 手动记录类型：
 * - attack 攻击检定 / damage 直接伤害（无攻击检定） / recovery 恢复
 * - save 豁免（单目标掷豁免 vs DC，失败全额、成功减半或免伤）
 * - range 范围施法（多目标各自豁免 vs DC，失败全额/成功减半，逐目标落账）
 * - zone 区域施法（在沙盘生成持久区域，由 zoneRules 在进入/回合结束时向参战者施加效果）
 * - status 状态/条件（附加或解除状态实例，走 statusManager 生命周期与回合过期）
 */
export type ManualRecordType = 'attack' | 'damage' | 'recovery' | 'save' | 'range' | 'zone' | 'status';

/** 手动状态模板的操作方向：附加 / 解除 */
export type ManualStatusMode = 'apply' | 'remove';

/**
 * 手动记录的来源技能上下文：未接入专用引擎的主动技能点击后自动跳转手动记录，
 * 携带技能名称/描述/路由提示，供手动弹窗顶部展示（便于 DM 对照规则手动结算）。
 */
export interface ManualFeatureContext {
  name: string;
  description: string;
  /** 能力路由提示（capability.hint），可为空 */
  hint?: string;
}

/** 待消费的优劣势标记（发起者赋予他人的一次性优劣势来源） */
export interface PendingAdvantageSource {
  /** 唯一实例 ID（crypto.randomUUID()） */
  id: string;
  /** 施加者 combatantId（可为空，表示环境/法术效果） */
  fromId?: string;
  /** 施加者名称（用于 UI 展示，避免 fromId 失效后丢失信息） */
  fromName?: string;
  /** 适用场景：'any' = 所有检定场景；'attack'/'check' = 通配组；或指定具体 scene */
  scene: CheckScene | CheckSceneGroup | 'any';
  /** 优势或劣势 */
  mode: 'advantage' | 'disadvantage';
  /** 原因说明（如"协助"、"祝福术"、"妖火"） */
  reason: string;
  /** 来源分类（用于 AdvantageReason.kind 映射） */
  kind: AdvantageSourceKind;
  /** 目标限制：仅对特定目标生效（如协助动作指定攻击 C 时）；不限制则对所有目标生效 */
  targetId?: string;
  /** 是否仅在 ctx.target 与 fromId 指定的施加者距离 ≤ 1 格（5 尺切比雪夫）时生效；
   *  例如协助动作的「攻击检定仅攻击对象在发出者 5 尺内」。无 fromId / 无 targetPos 时不命中 */
  requireTargetNearFromId?: boolean;
  /** 以「另一参战者回合开始」作为过期锚点，优先级高于 expireRound（两者任一即过期）。
   *  例如协助动作「发出者的下一个回合前过期」= expireOnCombatantId = fromId */
  expireOnCombatantId?: string;
  /** 是否已消费（检定确认后置 true） */
  consumed: boolean;
  /** 创建回合（用于过期判定） */
  createdRound: number;
  /** 过期回合（含）；-1 = 永久直到消费（与 expireOnCombatantId 任一命中即过期） */
  expireRound: number;
}

// =======================
// 检定奖惩接口类型（checkModifierRules 引擎用）
// =======================
//
// 概念区分（与优劣势引擎互补，两者可同时生效）：
//   - 优劣势（advantageRules）：改变「掷几个 d20、取哪个」，是离散的掷骰方式切换
//   - 奖惩（本引擎）：在最终 d20 上「加减一个骰子结果」，是数值平移，可与优劣势叠加
//     例：优势 + 祝福术(1d4) = 掷 2 个 d20 取高，再加 1d4
//
// 载体双轨：
//   - 状态型（durationType='status'）：录进 statusManager 实例（Effect.type='check_modifier'），
//     随状态过期/专注联动/手动解除一并结束
//   - 次数型（durationType='uses'）：录进 Combatant.pendingCheckModifiers，
//     每次命中消耗 1 次，耗尽即从列表移除

/** 奖惩方向：奖励加值 / 惩罚减值 */
export type CheckModifierMode = 'bonus' | 'penalty';

/** 奖惩的骰子规格（sides=0 表示纯固定值平移） */
export interface CheckModifierDice {
  /** 骰子个数（如 1d4 的 1）；0 = 无骰，仅用 flatBonus */
  count: number;
  /** 骰面数（如 1d4 的 4）；0 = 无骰 */
  sides: number;
  /** 固定加值（如 d4+1 的 +1；无骰时即最终值） */
  flatBonus?: number;
}

/**
 * 次数型检定奖惩（激励、诗人激励等「消耗一次」型来源）。
 * 状态型奖惩不走此结构，直接以 statusManager 实例效果承载。
 */
export interface PendingCheckModifier {
  /** 唯一实例 ID（crypto.randomUUID()） */
  id: string;
  /** 施加者 combatantId（可为空，表示环境/物品来源） */
  fromId?: string;
  /** 施加者名称（UI 展示用，防止 fromId 失效后丢失信息） */
  fromName?: string;
  /** 来源说明（如「激励」「诗人激励」） */
  reason: string;
  /** 奖励或惩罚 */
  mode: CheckModifierMode;
  /** 骰子规格（dice.sides=0 时为纯固定值） */
  dice: CheckModifierDice;
  /** 适用范围：'any' = 全部；'attack'/'check' 为通配组；也可指定具体场景 */
  scene: CheckScene | CheckSceneGroup | 'any';
  /**
   * 是否强制使用。
   * - true（强制，惩罚通常如此）：检定结算自动计入，玩家无法拒绝
   * - false（可选，奖励常见）：弹窗展示开关，玩家自行决定是否使用本次奖惩
   * 惩罚强制语义在引擎侧兜底：penalty 恒按强制处理，忽略此字段
   */
  forced: boolean;
  /** 剩余可用次数（每次实际计入检定后 -1，归零即移除） */
  remainingUses: number;
  /** 总次数（仅用于 UI 展示「3/3」进度） */
  totalUses: number;
  /** 是否已消费（次数型为 false 表示仍可触发；保留字段与优劣势标记同构） */
  consumed: boolean;
  /** 创建回合（审计用） */
  createdRound: number;
  /** 过期回合（含）；-1 = 不过期，仅受 remainingUses 限制 */
  expireRound: number;
}

/**
 * 状态型奖惩的参数载体（存在 StatusInstance.metadata.effects 的 Effect.config 上）。
 * 状态型奖惩继承状态本身的过期（rounds/combatantTurn/manual）与专注联动，
 * 引擎只读效果参数，不自行管理生命周期。
 */
export interface CheckModifierEffectConfig {
  /** 奖励或惩罚 */
  mode: CheckModifierMode;
  /** 骰子规格 */
  dice: CheckModifierDice;
  /** 适用范围：'any' = 全部；'attack'/'check' 为通配组；也可指定具体场景 */
  scene: CheckScene | CheckSceneGroup | 'any';
  /** 是否强制（惩罚恒强制） */
  forced: boolean;
  /** 来源说明（如「祝福术」） */
  label?: string;
  /** 施加者 combatantId（用于日志归属与 UI 展示） */
  fromId?: string;
  /** 施加者名称 */
  fromName?: string;
}

/**
 * 状态型武器增益的参数载体（存在 StatusInstance.metadata.effects 的 Effect.config 上）。
 * 生命周期继承状态本身（回合过期 / 专注联动 / 手动解除），引擎只读参数。
 * 引擎：data/weaponBuffRules.ts（攻击加值并入命中检定，附加伤害骰作为独立分型伤害分量）。
 */
export interface WeaponBuffEffectConfig {
  /** 攻击检定加值（魔化武器/元素武器 +1 等） */
  attackBonus?: number;
  /** 命中附加伤害骰（神恩 1d4 光耀、猎人印记/脆弱诅咒 1d6 等）；damageType 空 = 沿用武器类型 */
  extraDice?: { dice: string; damageType: string };
  /** 固定伤害加值（魔化武器 +1 等，不随重击翻倍） */
  flatDamage?: number;
  /** 武器基础伤害骰替换（如橡棍术 1d8、火焰刀 3d6）；缺省沿用武器骰 */
  weaponDiceOverride?: string;
  /** 武器伤害类型覆盖（如火焰刀把武器伤害改判为火焰） */
  damageTypeOverride?: string;
  /** 适用攻击方式：both（缺省）/melee/ranged/unarmed（徒手·天生武器，如变身术） */
  appliesTo?: 'both' | 'melee' | 'ranged' | 'unarmed';
  /** 仅对被标记目标生效（猎人印记/脆弱诅咒）：标记目标的 combatantId；缺省 = 对所有攻击生效 */
  targetId?: string;
  /** 来源法术名（展示用） */
  spellName?: string;
  /** 施加者 combatantId（归属/日志用） */
  sourceId?: string;
  /**
   * 命中触发豁免（斩击子族：雷鸣斩/激愤斩/致盲斩 等）：
   * 命中后目标进行该豁免，失败则挂 failStatus 状态（空 = 仅记待办由 DM 裁定）。
   * DC 在施法时按施法者法术豁免 DC 固化，避免运行期再解析。
   */
  save?: {
    /** 豁免属性中文名（力量/敏捷/…），展示用 */
    abilityLabel: string;
    dc: number;
    /** 豁免失败挂载的标准条件 id；空 = 不挂状态（如惊惧斩仅记待办） */
    failStatus?: string;
    /** 失败效果描述（弹窗「豁免失败 → X」） */
    failLabel: string;
    /** 挂载状态持续回合（放映模式绝对回合过期）；缺省随专注/手动 */
    durationRounds?: number;
    /** 失败待办文案（TurnTodo 提醒 DM 结算） */
    todo?: string;
  };
  /** 命中即解消（斩击子族）：命中一次后本增益状态结束，避免附加骰重复生效 */
  oneShot?: boolean;
  /** 命中后的非状态残留效果待办（印记斩「发光/无法隐形」、放逐斩「≤50 HP 放逐」等） */
  residualTodo?: string;
  /**
   * 时效强化：作为「下一次命中」的一次性附加伤害（DM 中途注入的场景）。
   * 命中时把 flatDamage（按 flatDamageType 结算抗性）额外叠加到目标，随后按 charges 递减、归零解消。
   * 与 oneShot 的区别：oneShot 由斩击骑手选择触发（需玩家勾选）；consumeOnNextHit 无需勾选，
   * 批处理入账时由 DM 端 applyTurnCommit 自动折入首个命中的攻击。
   */
  consumeOnNextHit?: boolean;
  /** flatDamage 的伤害类型（consumeOnNextHit 场景结算抗性用）；缺省沿用武器/攻击伤害类型 */
  flatDamageType?: string;
  /** consumeOnNextHit 可用次数（缺省 1）；每命中一次减 1，归零解消 */
  charges?: number;
}

/**
 * DM 中途对玩家回合包注入的「下次命中」伤害强化（审批闸门内的临时武器增益）。
 * 入账前临时挂一个 consumeOnNextHit 的 weapon_buff 状态，由 applyTurnCommit 折入首个命中并消费。
 */
export interface NextHitInjection {
  /** 附加固定伤害（按 damageType 结算抗性） */
  amount: number;
  /** 伤害类型（火焰/光耀/雷鸣…；空 = 沿用武器伤害类型） */
  damageType: string;
  /** 可用次数（缺省 1，作用于下一次命中） */
  charges?: number;
  /** 展示/日志用名（缺省「DM强化」） */
  label?: string;
}

/**
 * 状态型优劣势的参数载体（存在 StatusInstance.metadata.effects 的 Effect.config 上）。
 * 生命周继承状态本身（回合过期 / 专注联动 / 手动解除），引擎只读参数。
 *
 * 与 PendingAdvantageSource 的分工：
 *   - pending 是「发起者赋予他人」的一次性标记，检定确认后消费
 *   - 本配置是「附着在持有者身上」的持续状态，随状态存在而反复生效
 */
export interface AdvantageEffectConfig {
  /** 优势或劣势 */
  mode: 'advantage' | 'disadvantage';
  /** 适用范围：'any' = 全部；'attack'/'check' 为通配组；也可指定具体场景 */
  scene: CheckScene | CheckSceneGroup | 'any';
  /** 限制豁免/检定属性（如「敏捷豁免劣势」只对 dexterity 生效）；缺省 = 不限属性 */
  ability?: 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma';
  /**
   * 效果作用方向：
   *   - 'self'（缺省）= 作用于持有者自己的检定（如中毒 → 自己攻击劣势）
   *   - 'incoming' = 作用于「针对持有者」的检定（如昏迷 → 攻击者对其有优势）
   */
  appliesTo?: 'self' | 'incoming';
  /** 来源说明（如「中毒」「妖火」） */
  label?: string;
  /** 施加者 combatantId（UI 归属展示） */
  fromId?: string;
  /** 施加者名称 */
  fromName?: string;
}

/** 单条命中的奖惩（引擎输出，UI 展示 + 结算依据） */
export interface CheckModifierHit {
  /** 命中来源标识：状态型 = status:{instanceId}；次数型 = pending:{id} */
  sourceKey: string;
  /** 载体类型 */
  carrier: 'status' | 'pending';
  /** 状态实例 ID（carrier='status' 时用于消费/展示） */
  instanceId?: string;
  /** 次数型标记 ID（carrier='pending' 时用于消费） */
  pendingId?: string;
  /** 来源说明 */
  label: string;
  /** 奖励或惩罚 */
  mode: CheckModifierMode;
  /** 骰子规格 */
  dice: CheckModifierDice;
  /** 是否强制（惩罚恒 true） */
  forced: boolean;
  /** 是否已由玩家勾选启用（可选型默认 false，强制型恒 true） */
  enabled: boolean;
  /** 剩余次数（次数型；状态型为 undefined） */
  remainingUses?: number;
  /** 施加者名称（展示用） */
  fromName?: string;
}

/** 引擎检测结果：一次检定上可用的全部奖惩 */
export interface CheckModifierResult {
  /** 命中的奖惩条目（顺序：强制在前，可选在后；同组按施加顺序） */
  hits: CheckModifierHit[];
  /** 是否存在任一强制项（UI 提示「本次检定有强制奖惩」） */
  hasForced: boolean;
  /** 是否存在任一可选项（UI 需渲染开关） */
  hasOptional: boolean;
}

/** 战斗事件流条目：DM 端落库时埋点，驱动玩家端回合摘要与动画（公开桌面信息，随 delta 广播） */
export interface CombatEvent {
  /** 幂等 ID：玩家端按此去重，快照恢复时不回放历史 */
  id: string;
  /** 1-based 回合（模拟模式为 0） */
  round: number;
  at: number;
  kind: 'attack' | 'move' | 'cast' | 'damage' | 'heal' | 'note' | 'skill';
  /** 自然语言摘要（回合摘要面板直接渲染；写入端用 logRichText 标记语言，《名称》/【数值】） */
  text: string;
  /** 发起者（移动/攻击/施法者） */
  actorId?: string;
  /** 目标（受击 / 施法对象 / 治疗对象） */
  targetId?: string;
  // attack 专属
  /** 远程攻击（飞矢动画）；缺省近战（冲刺+弧光） */
  ranged?: boolean;
  hit?: boolean;
  critical?: boolean;
  weaponName?: string;
  // cast 专属
  spellName?: string;
  // damage / heal 专属（实际结算值，已含抗性减免与临时 HP 吸收结果）
  amount?: number;
  damageType?: string;
  // move 专属（落点；起点由玩家端播放器上次快照得出，不自包含）
  to?: { col: number; row: number };
}

/**
 * 效果落地路由：
 *  - auto   引擎结算（有 flow / 已实现通道）
 *  - dm     DM 在回合末审核窗口补全落地
 *  - hybrid 引擎草稿 + DM 确认（带 flow 但需人工裁定）
 */
export type EffectLanding = 'auto' | 'dm' | 'hybrid';
