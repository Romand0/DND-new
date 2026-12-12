/**
 * 主动技能能力路由器（注册式，与 advantageRules / reactionDefinitions 同思想）。
 * 特性名 → 通道映射：战斗内点击主动技能时按通道路由到既有引擎，
 * 未注册的特性回退 manual（弹提示由 DM 手动结算，P1 默认行为）。
 * 键口径与 reactionDefinitions 一致：`feature:<特性名>`。
 */

import type { AdvantageEffectConfig, CheckScene, CheckSceneGroup } from '@/types/combat';
import type { AbilityKey, Character, SpellSlotLevel } from '@/types/character';
import type { Combatant, EffectLanding } from '@/types/combat';
import { characterStore } from '@/data/characterStore';
import { SPEC_DB } from '@/data/featureSpecs';
import type { HealSpec, ResourceConvSpec } from '@/data/featureSpecs';
import { MANEUVER_RULES, battleMasterDc, superiorityDamage, superiorityDie, parryAbilityBonus } from '@/data/battleMaster';

/**
 * FeatureChannel 双来源：
 *  - 代码注册表渠道（checkModifier/advantage/status/reaction/attack_rider/aoe_save）：spec 含推导函数，仅 REGISTRY 可表达
 *  - spec 数据渠道（heal/resource_conv）：纯数据 spec 由仓库 featureSpecs/phb2014.json 提供（决策 1）
 * manual = 未注册兜底。
 */
export type FeatureChannel = 'checkModifier' | 'advantage' | 'status' | 'reaction' | 'attack_rider' | 'aoe_save' | 'heal' | 'resource_conv' | 'container' | 'wildShape' | 'parry' | 'manual';

/** 已实现引擎的渠道集：spec 数据渠道命中此集才可走功能引擎；未命中时消费方按 manual 兜底（P3 已登记 heal/resource_conv） */
const ENGINE_READY_CHANNELS = new Set<string>(['checkModifier', 'advantage', 'status', 'reaction', 'attack_rider', 'aoe_save', 'heal', 'resource_conv', 'container', 'wildShape', 'parry']);

/** advantage 通道单条 pending 优劣势参数（复用 PendingAdvantageSource 的场景/方向字段） */
export interface FeatureAdvantageSpec {
  mode: 'advantage' | 'disadvantage';
  scene: CheckScene | CheckSceneGroup | 'any';
  /** pending 标记的 reason 文案；缺省用特性名 */
  reason?: string;
}

/**
 * checkModifier 通道参数：写入 PendingCheckModifier（复用次数型检定加值引擎）。
 * 骰面/文案按施用者推导（激励骰随诗人等级 d6→d12），故为函数。
 */
export interface FeatureCheckModifierSpec {
  /** 加值骰参数（激励：1 枚 d6-d12） */
  dice: (caster: Combatant) => { count: number; sides: number; flatBonus?: number };
  /** 骰面标签（面板/记录展示，如 d6/d8/d10/d12）；缺省按 sides 推导 */
  diceLabel?: (caster: Combatant) => string;
  /** 适用场景（'any' 覆盖攻击/法术/豁免/技能检定） */
  scene: CheckScene | CheckSceneGroup | 'any';
  /** pending 标记文案（含施用者名与骰面） */
  reason: (caster: Combatant) => string;
  mode?: 'bonus' | 'penalty';
  /** 有效期（绝对回合，-1 = 整场战斗）；缺省 -1 */
  expireRound?: number;
}

/**
 * aoe_save 通道参数：范围 + 豁免 + 伤害一次性结算（5e 吐息武器语义）。
 * 伤害类型随龙裔血统变化，注册表只给默认值，弹窗提供 6 类切换。
 */
export interface FeatureAoeSaveSpec {
  /** 伤害骰（龙裔 5 级 2d6；16 级 3d6 等成长由 DM 在特性描述/卡面维护） */
  damage: { dice: string; damageType: string };
  /** 豁免属性（吐息武器 = 敏捷） */
  saveAbility: AbilityKey;
  /** DC 推导（吐息武器 = 8 + 熟练 + 体质调整值） */
  dc: (caster: Combatant) => number;
  /** 豁免成功减半；缺省 true */
  halfOnSave?: boolean;
}

export interface FeatureCapability {
  /** 路由通道 */
  channel: FeatureChannel;
  /** 展示用说明（面板 tooltip / 手动结算提示文案） */
  hint?: string;
  /**
   * 容器通道参数（引导神力/暗影技艺类多形态特性）：forms 为子形态完整能力表，
   * 角色卡 chosenForm 预选后战斗层按所选形态能力接管通道路由；
   * 池扣与动作扣始终按容器特性本身（容器为池主）。
   */
  container?: {
    forms: { key: string; label: string; capability: FeatureCapability }[];
    /** 未预选时的拦截文案；缺省通用提示 */
    unchosenHint?: string;
  };
  /**
   * attack_rider 通道契约：近战武器攻击命中后，在伤害结算弹窗勾选追加的资源消耗。
   * 资源消耗与效果落地在命中时刻结算（5e「当你命中时」语义），勾选声明不扣资源。
   */
  attackRider?: AttackRiderSpec;
  /**
   * checkModifier 通道参数：DM/玩家选目标后由通道执行器写入目标身上的
   * PendingCheckModifier（弹窗确认时扣动作与池，取消不扣）。
   */
  checkModifier?: FeatureCheckModifierSpec;
  /**
   * aoe_save 通道参数（吐息武器类范围豁免特性）：范围形状解析自特性描述文本
   * （aoeShapes.parseAoeSpec，「15尺锥状」「30尺线状」），豁免 DC/伤害按施用者推导。
   */
  aoeSave?: FeatureAoeSaveSpec;
  /**
   * status 通道参数：挂载状态库键。状态的实际效果（如优劣势）由通道执行器以
   * instance.metadata.effects 注入；伤害加值等数值效果走 TurnTodo 提醒 DM 手动结算。
   */
  status?: {
    statusKey: string;
    /** 持续回合数（状态实例按绝对回合过期）；缺省 = 手动解除 */
    durationRounds?: number;
    /** 锚定至施用者下一回合开始（放映模式；模拟模式保留手动解除） */
    untilNextTurn?: boolean;
    /** 把本次消费的卓越骰骰值作为实例级 ac_modifier 加值（灵巧步法） */
    acFromDie?: boolean;
    /** 把施用者某属性调整值作为实例级 ac_modifier 加值（剑歌：智力调整值） */
    acFromAbility?: AbilityKey;
    /** acFromAbility 的下限（剑歌「至少为 +1」） */
    acMin?: number;
    /**
     * 该状态属于可选拓展规则：需团组挂载对应 ruleVariant 才生效
     * （剑歌 → tce-bladesong；未挂载时通道执行器拒绝激活并提示）。
     */
    requiresRuleVariant?: string;
    /** TurnTodo 提醒文案；缺省不建待办 */
    todo?: string;
    /** 实例级优劣势效果（随状态实例生效/过期，经 advantageRules condition 检测器生效） */
    effects?: AdvantageEffectConfig[];
  };
  /**
   * advantage 通道参数：写入 PendingAdvantageSource（anchor = 施用者回合过期）。
   * self = 自身检定优势；incoming = 反向条目（针对持有者的检定，写入全部敌方标记）。
   */
  advantage?: {
    self: FeatureAdvantageSpec;
    incoming?: FeatureAdvantageSpec;
  };
  /** heal 渠道 spec（spec 数据层，P3 引擎结算；engineAvailable=false 期间按 manual 兜底） */
  heal?: HealSpec;
  /** resource_conv 渠道 spec（spec 数据层，P3 引擎结算；engineAvailable=false 期间按 manual 兜底） */
  resourceConv?: ResourceConvSpec;
  /**
   * wildShape 通道参数（德鲁伊荒野变形）：无推导参数——野兽代表表
   * （wildShapeBeasts.WILD_SHAPE_BEASTS）由弹窗读取；变身/还原在消费方执行。
   */
  wildShape?: {};
  /**
   * parry 通道参数（战斗大师格挡）：伤害减免 = 卓越骰 + 属性调整值。
   * 反应来源由 reactionRules 的 damage_taken 检测器按通道补齐（卡面无需 reaction 声明）。
   */
  parry?: { ability: AbilityKey };
  /** 解析来源：registry = 代码注册表（缺省）；spec_db = 仓库 spec 文件 */
  source?: 'registry' | 'spec_db';
  /** 渠道引擎是否已实现；spec_db 条目 channel 未登记 ENGINE_READY_CHANNELS 时为 false */
  engineAvailable?: boolean;
  /**
   * 效果落地路由（缺省推导，见 deriveEffectLanding）：显式注册优先；
   * manual → dm，container → hybrid（子形态各自推导），engineAvailable=false → dm，否则 auto。
   */
  effectLanding?: EffectLanding;
}

/**
 * attack_rider 资源消耗与效果契约（至圣斩/震慑拳类「命中触发」特性）。
 * damage 骰在弹窗内与武器骰合并输入，重击一起翻倍；伤害类型分组件走抗性结算。
 */
export interface AttackRiderSpec {
  /** 资源消耗：pool = 特性池（气等）；spellSlot = 法术位（环级可升级，每高 1 环 +perSlotDice）；free = 零资源（神圣打击/散打技巧） */
  cost: { kind: 'pool'; cost: number } | { kind: 'spellSlot' } | { kind: 'free' };
  /** 基础追加伤害骰；函数形态按攻击者卡推导（神圣打击 8 级 1d8 → 14 级 2d8、伤害类型随子职业变体） */
  damage?: { dice: string; damageType: string } | ((attacker: Character) => { dice: string; damageType: string });
  /** 目标生物类型匹配时追加骰（至圣斩对不死/邪眷） */
  bonusDice?: { dice: string; damageType: string; vs: string[] };
  /** spellSlot 成本按环级升级：每高于基准环 1 级追加一组骰 */
  perSlotDice?: { dice: string; damageType: string };
  /**
   * 攻击检定前/后加值 rider（精准攻击）：命中由攻击弹窗判定，池在攻击确认时扣。
   * 与 damage 互斥——加值型 rider 不进入伤害结算的命中触发区。
   */
  attackRollBonus?: {
    /** 加值来源：'superiority' = 卓越骰结果（UI 采集线下骰值） */
    source: 'superiority';
  };
  /** 命中后豁免 rider（震慑拳）：失败挂状态 + TurnTodo 提醒解除 */
  save?: {
    ability: AbilityKey;
    /** DC 由攻击者角色卡推导（8 + 熟练 + 属性调整值） */
    dc: (attacker: Character) => number;
    /** 失败挂载的状态（statusLibrary definitionId；纯位移 rider 可省略） */
    failStatus?: 'stunned' | 'prone' | 'frightened' | 'goaded' | 'disarmed';
    /** 状态持续回合数（durationRounds 2 ≈ 至施用者下回合结束） */
    durationRounds?: number;
    todo?: string;
  };
  /**
   * 豁免失败位移 rider（推撞攻击）：状态型 failStatus 表达不了的纯位移效果。
   * 有沙盘 token 时自动推离攻击者 cells 格（切比雪夫方向、clamp 边界）；无 token 记提示行。
   */
  push?: {
    feet: number;
  };
  /**
   * 每回合一次 rider（神圣打击）：cost free 但限制每参战者每回合发动一次。
   * 记账在 record.perRoundFeatureUsed（combatantId → 特性名数组），回合推进清空。
   */
  perRound?: boolean;
  /**
   * 仅用于反应攻击的 rider（反击/指挥官奇袭）：不在常规命中触发的 rider 列表中出现，
   * 由 DM 端在反应攻击的伤害弹窗里按 reactionName 注入。
   */
  reactionOnly?: boolean;
  /** 反应触发时机（reactionOnly 用）：melee_miss = 被近战攻击未命中时可由 reactionRules 自动检测（反击） */
  reactionTrigger?: 'melee_miss';
  /**
   * 命中后指定盟友获得一次性半速反应移动授权（灵动攻击）：
   * 伤害弹窗内需选择盟友，落地时写入该盟友的 moveGrant（免原攻击目标借机）。
   */
  moveGrant?: boolean;
  /** rider 需要选择一名盟友（灵动攻击）：落地时必须带 allyTargetId */
  requiresAllyTarget?: boolean;
  /**
   * 命中后为目标写入「下一次其他生物攻击该目标时优势」（扰乱打击）。
   * 落地时给除施加者/目标外的每个存活参战者挂一次性 pending（targetId 限定该目标）。
   */
  pendingIncoming?: { scene?: 'attack'; reason?: string };
  /**
   * 本次攻击触及 +N 尺（突刺攻击）：攻击弹窗提供开关，命中后由常规 rider 结算加骰。
   * 仅影响本次攻击的射程判定，不额外扣资源（骰在命中时随 rider 消耗）。
   */
  reachBonus?: number;
  /**
   * 发动时给自身写入针对所选目标的 pending 优势（诡诈攻击）：
   * 附赠动作 + 指定目标，targetId 限定本次优势，命中后由常规 rider 结算加骰。
   */
  selfAdvantageOnUse?: {
    scene: CheckScene | CheckSceneGroup | 'any';
    reason?: string;
    /** 可选目标的最大距离（尺），弹窗据此过滤敌人 */
    rangeFeet: number;
  };
  /**
   * 横扫攻击：命中后选副目标，按原攻击总值判定是否命中，命中则受到卓越骰同类型伤害
   * （不并入主目标伤害）。rangeFeet = 副目标距主目标的最大距离。
   */
  sweep?: { rangeFeet: number };
  /**
   * 命中时多选一 rider（散打技巧）：勾选后弹窗内选一项落地——带豁免的项失败挂
   * failStatus / 成功无效果；带 push 的项失败位移；带 directStatus 的项无豁免直挂状态。
   */
  choice?: {
    options: {
      key: string;
      label: string;
      save?: { ability: AbilityKey; dc: (attacker: Character) => number };
      failStatus?: 'stunned' | 'prone' | 'frightened' | 'goaded' | 'disarmed';
      push?: { feet: number };
      directStatus?: string;
      durationRounds?: number;
      todo?: string;
    }[];
  };
  /**
   * 延迟引爆 rider（渗透劲类）：命中勾选不结算即时效果，改为在目标身上挂标记状态
   * （metadata.attackerId 记录施劲者）；引爆由 DM 后续主动发起（耗动作），引爆 DC/伤害由
   * detonate 声明。同一时间仅一个目标受影响（挂载前由执行器解除旧标记）。
   */
  embed?: {
    statusId: string;
    detonate: {
      ability: AbilityKey;
      dc: (attacker: Character) => number;
      damageDice: string;
      damageType: string;
    };
  };
  /** 弹窗勾选区与声明摘要文案；函数形态按攻击者动态展示骰面 */
  hint: string | ((attacker: Character) => string);
}

/** 解析 rider 提示：静态文案原样返回，函数文案按攻击者卡推导（骰面随等级） */
export function resolveAttackRiderHint(spec: AttackRiderSpec, attacker: Character): string {
  return typeof spec.hint === 'function' ? spec.hint(attacker) : spec.hint;
}

const registry = new Map<string, FeatureCapability>();

function register(featureName: string, capability: FeatureCapability): void {
  registry.set(`feature:${featureName}`, capability);
}

// P1 注册表：仅已接入的通道；新增通道时在此登记，勿在 UI 组件硬编码分支

// 激励骰面派生：诗人 1-4 级 d6、5-9 d8、10-14 d10、15+ d12（5e 激励特性随等级成长）。
// 非诗人（或 NPC/无角色卡）默认 d6——DM 对魔法物品等来源裁量发放。
function bardicDieSides(caster: Combatant): number {
  const char = caster.characterId ? characterStore.get(caster.characterId) : null;
  const cls = String(char?.profession?.class ?? (char as any)?.class ?? '');
  if (cls.includes('吟游诗人') && char) {
    const lv = characterStore.getEffectiveLevel(char);
    if (lv >= 15) return 12;
    if (lv >= 10) return 10;
    if (lv >= 5) return 8;
  }
  return 6;
}

register('诗人激励', {
  channel: 'checkModifier',
  checkModifier: {
    dice: (caster) => ({ count: 1, sides: bardicDieSides(caster), flatBonus: 0 }),
    diceLabel: (caster) => `d${bardicDieSides(caster)}`,
    scene: 'any',
    reason: (caster) => `${caster.name} 的吟游诗人激励（d${bardicDieSides(caster)}）`,
  },
  hint: '附赠动作发出激励骰：目标下一次能力检定/攻击/豁免可将骰面加到结果上',
});

// 吐息武器（龙裔种族特性）：动作呼出锥状能量，范围内敏捷豁免失败全额伤害、成功减半。
// 伤害类型随龙系血统变化（火/电/毒/寒/酸/钝击），注册表给默认值，结算弹窗可切换。
function casterProfBonus(caster: Combatant): number {
  const char = caster.characterId ? characterStore.get(caster.characterId) : null;
  return typeof char?.proficiencyBonus === 'number' ? char.proficiencyBonus : 2;
}
function casterConMod(caster: Combatant): number {
  const char = caster.characterId ? characterStore.get(caster.characterId) : null;
  return char?.abilities?.constitution?.modifier
    ?? Math.floor((((caster as any).constitution ?? 10) - 10) / 2);
}

register('吐息武器', {
  channel: 'aoe_save',
  aoeSave: {
    damage: { dice: '2d6', damageType: '火焰' },
    saveAbility: 'dexterity',
    dc: (caster) => 8 + casterProfBonus(caster) + casterConMod(caster),
    halfOnSave: true,
  },
  hint: '动作呼出破坏性能量（形状与尺寸见特性描述），范围内目标敏捷豁免失败受全额伤害、成功减半',
});

// P2 注册表：C 类状态切换与优劣势通道
register('狂暴', {
  channel: 'status',
  status: {
    statusKey: 'rage',
    durationRounds: 10,
    effects: [
      { mode: 'advantage', scene: 'check', ability: 'strength', appliesTo: 'self', label: '狂暴' },
      { mode: 'advantage', scene: 'saving_throw', ability: 'strength', appliesTo: 'self', label: '狂暴' },
    ],
    todo: '狂暴持续中：力量检定/力量豁免优势，近战武器伤害加值（+2/+3/+4 按等级），钝击/穿刺/挥砍抗性；回合内未攻击且未受伤则提前结束',
  },
  hint: '附赠动作进入狂暴：力量检定/豁免优势 + 近战伤害加值 + 物理抗性（伤害加值与抗性请手动结算）',
});

register('鲁莽攻击', {
  channel: 'advantage',
  advantage: {
    self: { mode: 'advantage', scene: 'attack_melee', reason: '鲁莽攻击（近战武器攻击优势）' },
    incoming: { mode: 'advantage', scene: 'attack_melee', reason: '目标处于鲁莽攻击（对你的近战攻击优势）' },
  },
  hint: '本回合近战武器攻击优势，代价是下回合开始前敌人的近战攻击对你也有优势',
});

// P3 注册表：attack_rider 命中触发通道（至圣斩/震慑拳）
register('至圣斩', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'spellSlot' },
    damage: { dice: '2d8', damageType: '光耀' },
    bonusDice: { dice: '1d8', damageType: '光耀', vs: ['undead', 'fiend'] },
    perSlotDice: { dice: '1d8', damageType: '光耀' },
    hint: '命中时消耗 1 环法术位：+2d8 光耀（不死/邪眷再 +1d8），每高 1 环再 +1d8',
  },
});

/** 通用豁免 DC：8 + 熟练 + 指定属性调整值（武僧气系/散打技巧 WIS 同款） */
function dcWith(ability: AbilityKey) {
  return (attacker: Character): number => {
    const prof = attacker.proficiencyBonus ?? 2 + Math.floor((characterStore.getEffectiveLevel(attacker) - 1) / 4);
    return 8 + prof + (attacker.abilities?.[ability]?.modifier ?? 0);
  };
}

// P6-2 注册表：战斗大师战技（卓越骰 1 粒 = 池 cost 1，战技骰随等级 d8→d10→d12）。
// 豁免属性/失败状态/推撞距离读 MANEUVER_RULES（battleMaster.ts 单一事实源）。
const TRIP = MANEUVER_RULES['摔绊攻击'];
register('摔绊攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    save: {
      ability: TRIP.saveAbility,
      dc: battleMasterDc,
      failStatus: TRIP.failStatus,
      durationRounds: 2,
      todo: '倒地：起身需半速移动（至下回合）',
    },
    hint: (attacker) => `命中时消耗 1 粒卓越骰：+${superiorityDie(attacker).label} 伤害，目标力量豁免 DC 8+熟练+力敏调，失败倒地`,
  },
});

const MENACE = MANEUVER_RULES['恐吓攻击'];
register('恐吓攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    save: {
      ability: MENACE.saveAbility,
      dc: battleMasterDc,
      failStatus: MENACE.failStatus,
      durationRounds: 2,
      todo: '恐惧解除检查（至施用者下回合结束）',
    },
    hint: (attacker) => `命中时消耗 1 粒卓越骰：+${superiorityDie(attacker).label} 伤害，目标感知豁免 DC 8+熟练+力敏调，失败恐惧至施用者下回合结束`,
  },
});

const GOAD = MANEUVER_RULES['挑衅攻击'];
register('挑衅攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    save: {
      ability: GOAD.saveAbility,
      dc: battleMasterDc,
      failStatus: GOAD.failStatus,
      durationRounds: 2,
      todo: '挑衅解除检查（至施用者下回合结束）',
    },
    hint: (attacker) => `命中时消耗 1 粒卓越骰：+${superiorityDie(attacker).label} 伤害，目标感知豁免 DC 8+熟练+力敏调，失败挑衅（对挑衅者以外目标攻击劣势）至施用者下回合结束`,
  },
});

const PUSH = MANEUVER_RULES['推撞攻击'];
register('推撞攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    save: {
      ability: PUSH.saveAbility,
      dc: battleMasterDc,
    },
    push: { feet: PUSH.pushFeet },
    hint: (attacker) => `命中时消耗 1 粒卓越骰：+${superiorityDie(attacker).label} 伤害，目标力量豁免 DC 8+熟练+力敏调，失败被推离 15 尺`,
  },
});

const DISARM = MANEUVER_RULES['缴械攻击'];
register('缴械攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    save: {
      ability: DISARM.saveAbility,
      dc: battleMasterDc,
      failStatus: DISARM.failStatus,
      durationRounds: 2,
      todo: '缴械：一件手持武器落在脚边（拾取需自由互动/动作）',
    },
    hint: (attacker) => `命中时消耗 1 粒卓越骰：+${superiorityDie(attacker).label} 伤害，目标力量豁免 DC 8+熟练+力敏调，失败缴械一件手持武器`,
  },
});

// P2 主动通道：精准攻击（攻击检定加值）/ 重整旗鼓（附赠动作临时生命）/ 格挡（受击反应减伤）
register('精准攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    attackRollBonus: { source: 'superiority' },
    hint: (attacker) => `攻击检定前/后消耗 1 粒卓越骰：把 ${superiorityDie(attacker).label} 骰值加在本次攻击检定上（须在效果生效前决定）`,
  },
});

register('重整旗鼓', {
  channel: 'heal',
  heal: { type: 'temp', superiorityDice: true, abilityMod: 'charisma', target: 'ally' },
  hint: '附赠动作消耗 1 粒卓越骰：选择一名能看见或听见你的盟友，其获得卓越骰骰值 + 魅力调整值的临时生命',
});

register('格挡', {
  channel: 'parry',
  parry: { ability: 'dexterity' },
  hint: '受到其他生物近战攻击伤害时，反应消耗 1 粒卓越骰：减伤 = 卓越骰骰值 + 敏捷调整值',
});

// P3 注册表：反应与盟友链（反击 / 指挥官奇袭 / 灵动攻击 / 扰乱打击）
register('扰乱打击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    pendingIncoming: { scene: 'attack', reason: '扰乱打击' },
    hint: (attacker) => `命中时消耗 1 粒卓越骰：+${superiorityDie(attacker).label} 伤害；除你之外生物对目标的下一次攻击具有优势（至你下回合开始）`,
  },
});

register('灵动攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    moveGrant: true,
    requiresAllyTarget: true,
    hint: (attacker) => `命中时消耗 1 粒卓越骰：+${superiorityDie(attacker).label} 伤害，并指定一名盟友；该盟友可立即用反应移动至多一半速度，且不引发本次所攻击目标的借机攻击`,
  },
});

// 反击：仅在近战攻击未命中自身时由 reactionRules 检测（reactionOnly 不进常规 rider 列表）。
// 命中后伤害弹窗注入「反击」rider（消耗 1 卓越骰加伤害，与用户决策「命中勾选消耗」一致）。
register('反击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    reactionOnly: true,
    reactionTrigger: 'melee_miss',
    hint: (attacker) => `近战攻击未命中你时，用反应消耗 1 粒卓越骰发动一次近战武器攻击；命中时把 ${superiorityDie(attacker).label} 加入伤害`,
  },
});

// 指挥官奇袭：攻击动作内入口（附赠动作 + 1 卓越骰在 DM 端授予时扣除），盟友获得反应攻击机会。
// 盟友命中后伤害弹窗注入免费「指挥官奇袭」rider 追加已消耗骰面值。
register('指挥官奇袭', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'free' },
    damage: (attacker) => superiorityDamage(attacker),
    reactionOnly: true,
    hint: (attacker) => `攻击动作中放弃一次攻击并用附赠动作消耗 1 粒卓越骰，指定盟友立即用反应发动一次武器攻击；命中时把 ${superiorityDie(attacker).label} 加入伤害`,
  },
});

// P4 注册表：攻击形态与移动（诡诈 / 突刺 / 横扫 / 灵巧步法）
// 诡诈/突刺/横扫：命中触发 rider 结算卓越骰；前置形态（优势/触及）为声明效果不额外扣骰，
// 骰在命中勾选 rider 时消耗一次（工具半自动口径）。
register('诡诈攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    selfAdvantageOnUse: { scene: 'attack', reason: '诡诈攻击', rangeFeet: 5 },
    hint: (attacker) => `附赠动作指定 5 尺内目标：对其下一次攻击获得优势；命中时消耗 1 粒卓越骰 +${superiorityDie(attacker).label} 伤害`,
  },
});

register('突刺攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    damage: (attacker) => superiorityDamage(attacker),
    reachBonus: 5,
    hint: (attacker) => `近战武器攻击时触及 +5 尺（攻击弹窗开关）；命中时消耗 1 粒卓越骰 +${superiorityDie(attacker).label} 伤害`,
  },
});

register('横扫攻击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    sweep: { rangeFeet: 5 },
    hint: (attacker) => `近战武器命中后消耗 1 粒卓越骰，选距原目标 5 尺内的另一生物：原攻击检定若命中它，其受到 ${superiorityDie(attacker).label} 同类型伤害`,
  },
});

register('灵巧步法', {
  channel: 'status',
  status: {
    statusKey: 'evasive_footwork',
    untilNextTurn: true,
    acFromDie: true,
    todo: '灵巧步法：AC 加卓越骰至下回合开始（移动结束后可手动解除）',
  },
  hint: '移动时消耗 1 粒卓越骰：把骰值加入 AC 直至本次移动结束（本项目按至你的下一回合开始锚定）',
});

// 拓展书示例（塔莎的万事坩埚 · 法师剑咏）：剑歌——附赠动作激活，AC 加智力调整值（至少 +1）。
// 属「可选拓展规则」：需团组在 设置→特殊规则 挂载 tce-bladesong 才生效（未挂载时拒绝激活）。
// 只把 AC 落进引擎（实例 ac_modifier，属性调整值在施用者角色卡上推导）；
// 步行速度 +10、特技检定优势、专注体质豁免加值属同一状态但交 TurnTodo 提醒 DM 手动结算。
register('剑歌', {
  channel: 'status',
  status: {
    statusKey: 'bladesong',
    durationRounds: 10,
    acFromAbility: 'intelligence',
    acMin: 1,
    requiresRuleVariant: 'tce-bladesong',
    todo: '剑歌持续中：AC 加智力调整值（至少 +1）、步行速度 +10 尺、敏捷（特技）检定优势、专注体质豁免加值；穿上中甲/重甲或持盾时结束',
  },
  hint: '附赠动作进入剑歌：AC 加智力调整值（至少 +1）；移动速度/特技优势/专注豁免请按描述手动结算',
});

// P6-2 注册表：散打技巧（武僧散打宗 3 级）——疾风连击命中时三选一，无资源消耗。
// 弹窗内勾选后单选效应；倒地/推动带豁免（DC 8+熟练+感调），封锁反应直挂状态。
register('散打技巧', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'free' },
    choice: {
      options: [
        {
          key: 'prone',
          label: '击倒地',
          save: { ability: 'dexterity', dc: dcWith('wisdom') },
          failStatus: 'prone',
          durationRounds: 2,
          todo: '倒地：起身需半速移动（至下回合）',
        },
        {
          key: 'push',
          label: '推离 15 尺',
          save: { ability: 'strength', dc: dcWith('wisdom') },
          push: { feet: 15 },
        },
        {
          key: 'no_reactions',
          label: '封锁反应',
          directStatus: 'no_reactions',
          durationRounds: 2,
          todo: '无法反应解除（至施用者下回合结束）',
        },
      ],
    },
    hint: '疾风连击命中时三选一：敏捷豁免失败倒地 / 力量豁免失败推离 15 尺 / 封锁反应至你下回合结束（DC 8+熟练+感调）',
  },
});

// P6-2 注册表：神圣打击（圣武士 4 誓言 8 级拷贝）——每回合一次 free rider。
// 伤害骰 8 级 1d8 → 14 级 2d8；伤害类型按卡上描述关键词（光耀/毒素/雷鸣），通用文本并入武器类型。
register('神圣打击', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'free' },
    perRound: true,
    damage: (attacker) => {
      const dice = characterStore.getEffectiveLevel(attacker) >= 14 ? '2d8' : '1d8';
      const desc = (attacker.features ?? []).find(f => f.name === '神圣打击')?.description ?? '';
      const damageType = desc.includes('光耀') ? '光耀' : desc.includes('毒素') ? '毒素' : desc.includes('雷鸣') ? '雷鸣' : '';
      return { dice, damageType };
    },
    hint: '命中时每回合一次：武器攻击额外 +1d8（14 级 2d8）神圣能量伤害，类型随誓言变体',
  },
});

register('震慑拳', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 1 },
    save: {
      ability: 'constitution',
      dc: (attacker) => {
        // 熟练加值：卡上缺失时按等级推导（L1-4→2，每 4 级 +1）
        const prof = attacker.proficiencyBonus ?? 2 + Math.floor((characterStore.getEffectiveLevel(attacker) - 1) / 4);
        return 8 + prof + (attacker.abilities?.wisdom?.modifier ?? 0);
      },
      failStatus: 'stunned',
      durationRounds: 2,
      todo: '震慑解除检查（至施用者下回合结束）',
    },
    hint: '命中时消耗 1 点气：目标体质豁免 DC 8+熟练+感调，失败震慑至施用者下回合结束',
  },
});

// P5 注册表：渗透劲延迟引爆（散打宗 17 级）。埋劲走 attack_rider 命中勾选（3 气在命中时刻扣），
// 引爆为 DM 主动入口：带劲力标记时特性按钮变为引爆弹窗（CON 豁免失败 HP0 / 成功 10d10 暗蚀，耗动作）。
register('渗透劲', {
  channel: 'attack_rider',
  attackRider: {
    cost: { kind: 'pool', cost: 3 },
    embed: {
      statusId: 'quivering_palm',
      detonate: {
        ability: 'constitution',
        dc: (attacker) => {
          const prof = attacker.proficiencyBonus ?? 2 + Math.floor((characterStore.getEffectiveLevel(attacker) - 1) / 4);
          return 8 + prof + (attacker.abilities?.wisdom?.modifier ?? 0);
        },
        damageDice: '10d10',
        damageType: '暗蚀',
      },
    },
    hint: '命中时消耗 3 点气：劲力埋入目标体内（同一时间仅一个目标），之后可用动作引爆——目标体质豁免 DC 8+熟练+感调，失败生命归 0、成功受 10d10 暗蚀',
  },
});

function casterChaMod(caster: Combatant): number {
  const char = caster.characterId ? characterStore.get(caster.characterId) : null;
  return char?.abilities?.charisma?.modifier
    ?? Math.floor((((caster as any).charisma ?? 10) - 10) / 2);
}

// P5 注册表：容器预选通道（引导神力/暗影技艺类多形态特性）。
// 角色卡「…」信息对话框四选一固化 chosenForm，战斗层按所选形态能力接管通道路由；
// 池扣与动作扣始终按容器特性本身（卡上容器为池主，子形态不重复扣）。
register('引导神力', {
  channel: 'container',
  container: {
    forms: [
      {
        key: '生命', label: '生命',
        capability: {
          channel: 'heal',
          heal: { type: 'hp', levelFactor: 5, levelAttr: '圣武士等级' },
          hint: '引导神力（生命）：恢复生命等于 5×圣武士等级（可分配给范围内生物，此处简化为自身恢复）',
        },
      },
      {
        key: '毁灭', label: '毁灭',
        capability: {
          channel: 'manual',
          hint: '引导神力（毁灭）：下一次神威打击的伤害骰全部取最大值，请按描述手动结算',
        },
      },
      {
        key: '不灭信念', label: '不灭信念',
        capability: {
          channel: 'reaction',
          hint: '引导神力（不灭信念）：承受伤害时触发，按誓言描述手动结算（反应类，满足条件时自动提示）',
        },
      },
      {
        key: '光辉', label: '光辉',
        capability: {
          channel: 'aoe_save',
          aoeSave: {
            damage: { dice: '2d10', damageType: '光耀' },
            saveAbility: 'dexterity',
            dc: (caster) => 8 + casterProfBonus(caster) + casterChaMod(caster),
            halfOnSave: true,
          },
          hint: '引导神力（光辉）：范围内敏捷豁免失败受 2d10 光耀、成功减半（可见目标）',
        },
      },
    ],
    unchosenHint: '「引导神力」未预选形态，请回角色卡特性「…」信息对话框预选后使用',
  },
});

register('暗影技艺', {
  channel: 'container',
  container: {
    forms: [
      { key: '黑暗术', label: '黑暗术', capability: { channel: 'manual', hint: '暗影技艺（黑暗术）：消耗 2 气，15 尺球形黑暗区域，黑暗内视觉失效，请手动结算' } },
      { key: '黑暗视觉', label: '黑暗视觉', capability: { channel: 'manual', hint: '暗影技艺（黑暗视觉）：消耗 2 气，获得黑暗视觉至下回合结束，请手动结算' } },
      { key: '行动无踪', label: '行动无踪', capability: { channel: 'manual', hint: '暗影技艺（行动无踪）：消耗 2 气，隐身于暗影中（轻步/潜行优势），请手动结算' } },
      { key: '沉默术', label: '沉默术', capability: { channel: 'manual', hint: '暗影技艺（沉默术）：消耗 2 气，10 尺球形静默区域（言语/施法含声成分受阻），请手动结算' } },
    ],
    unchosenHint: '「暗影技艺」未预选形态，请回角色卡特性「…」信息对话框预选后使用',
  },
});

// P5 注册表：荒野变形（德鲁伊 2 级战斗变形）。变身 = 参战者战斗形状按野兽模板整体替换
// （HP/AC/速度/六维/攻击），原形数据快照存参战者 wildShape.snapshot；再次点按特性 =
// 自愿解除还原（HP 保留野兽侧受损语义由 DM 手动校正）；野兽 HP 归 0 自动恢复原形。
// 野兽池扣（2 次/短休）按特性池体系在弹窗确认时扣（poolInfo 透传）。
register('荒野变形', {
  channel: 'wildShape',
  wildShape: {},
  hint: '荒野变形：变身为野兽（图鉴野兽模板，CR 按德鲁伊等级），参战者战斗数据整体替换为野兽数据；再次使用可恢复原形',
});

/**
 * 推导单个能力的默认落地路由（不做副作用；容器子形态递归填充）。
 * 显式 effectLanding 优先；manual → dm；container → hybrid；engineAvailable=false → dm；否则 auto。
 */
function deriveEffectLanding(capability: FeatureCapability): EffectLanding {
  if (capability.effectLanding) return capability.effectLanding;
  if (capability.channel === 'manual') return 'dm';
  if (capability.channel === 'container') return 'hybrid';
  if (capability.engineAvailable === false) return 'dm';
  return 'auto';
}

/** 返回带 effectLanding 的能力副本；容器子形态逐个递归填充（不改注册表原对象）。 */
function withEffectLanding(capability: FeatureCapability): FeatureCapability {
  const landing = deriveEffectLanding(capability);
  if (capability.channel === 'container' && capability.container) {
    return {
      ...capability,
      effectLanding: landing,
      container: {
        ...capability.container,
        forms: capability.container.forms.map((form) => ({
          ...form,
          capability: withEffectLanding(form.capability),
        })),
      },
    };
  }
  return { ...capability, effectLanding: landing };
}

/**
 * 查特性能力（三级解析，决策 4：技能为核心、调用时导入引擎）：
 *  1. REGISTRY（代码注册表，含推导函数的通道；同名覆盖 spec 文件）
 *  2. SPEC_DB（仓库静态 spec 文件，纯数据通道；engineAvailable 标记渠道引擎是否已实现）
 *  3. manual 兜底（现有行为：池扣自动化 + 手动结算提示）
 * 各分支统一带出 effectLanding（显式优先，缺省推导）。
 */
export function resolveFeatureCapability(featureName: string): FeatureCapability {
  const reg = registry.get(`feature:${featureName}`);
  if (reg) return withEffectLanding(reg);
  const entry = SPEC_DB[featureName];
  if (entry) {
    return withEffectLanding({
      channel: entry.channel,
      ...(entry.channel === 'heal' ? { heal: entry.spec as HealSpec } : {}),
      ...(entry.channel === 'resource_conv' ? { resourceConv: entry.spec as ResourceConvSpec } : {}),
      source: 'spec_db',
      engineAvailable: ENGINE_READY_CHANNELS.has(entry.channel),
    });
  }
  return withEffectLanding({ channel: 'manual' });
}
