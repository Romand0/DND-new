// D&D 状态效果系统 —— DSL 接口定义
// 核心设计理念：状态 = 声明周期（开始+结束）+ 效果列表 + 条件检测器

// ======================
// 一、效果（Effect）—— 状态的"作用"
// ======================

/** 效果类型枚举 —— 可扩展，目前预留核心能力占位 */
export type EffectType =
  // 动作系统
  | 'action_block'           // 阻止动作（canUseAction 门控）
  | 'bonus_action_block'     // 阻止附赠动作（canUseBonusAction 门控）
  | 'reaction_block'         // 阻止反应（预留）
  // 专注系统
  | 'concentration_break'    // 打断已有专注
  | 'concentration_block'    // 无法开始新的专注
  // 言语能力
  | 'speech_block'           // 无法说话
  // 先攻
  | 'initiative_disadvantage' // 先攻掷骰劣势
  // 移动（预留）
  | 'speed_set'              // 速度设为特定值
  | 'speed_halved'           // 速度减半（预留）
  | 'speed_zero'             // 速度归零（预留）
  // 豁免/检定
  | 'save_advantage'         // 特定豁免优势
  | 'save_disadvantage'      // 特定豁免劣势
  | 'check_advantage'        // 特定检定优势
  | 'check_disadvantage'     // 特定检定劣势
  // 攻击
  | 'attack_disadvantage'    // 攻击劣势
  | 'attack_advantage'       // 攻击优势
  // 通用优劣势（引擎见 data/advantageRules.ts，config 见 AdvantageEffectConfig）
  | 'advantage'              // 任意场景优劣势（方向+场景+能力限制由实例参数决定）
  // 伤害（预留）
  | 'damage_vulnerability'   // 易伤（预留）
  | 'damage_resistance'      // 抗性（预留）
  | 'damage_immunity'        // 免疫（预留）
  // 检定奖惩（引擎见 data/checkModifierRules.ts）
  | 'check_modifier'         // 检定数值平移（如祝福术 1d4，config 见 CheckModifierEffectConfig）
  // 护甲等级加值（引擎见 combatStore.getStatusAcBonus；config.amount 或实例 metadata.acBonus）
  | 'ac_modifier'            // 临时 AC 加值（如战斗大师灵巧步法）
  // 武器增益（引擎见 data/weaponBuffRules.ts；config 见 WeaponBuffEffectConfig）
  // 命中加值 / 附加伤害骰 / 固定伤害 / 武器伤害骰·类型覆盖 / 目标标记
  | 'weapon_buff'            // 武器攻击增益（神恩/猎人印记/魔化武器等）
  // 感知（预留）
  | 'sight_block'            // 目盲（预留）
  | 'hearing_block'          // 耳聋（预留）
  // 生命恢复（流程治疗结算读取）
  | 'healing_block'          // 无法恢复生命
  // 其他
  | 'custom';                // 自定义效果（由具体状态定义解释）

/** 效果定义 —— 状态的"原子操作" */
export interface Effect {
  id: string;                    // 效果唯一标识（如 "incapacitated.action_block"）
  type: EffectType;            // 效果类型
  target: 'self' | 'allies' | 'enemies' | 'all';  // 效果目标范围
  config?: Record<string, any>; // 效果配置参数（预留扩展）
  description?: string;          // 人类可读描述
}

// ======================
// 二、条件检测器（Condition Checker）—— 声明周期的" gate"
// ======================

/** 检测器类型 —— 决定状态何时开始/结束 */
export type CheckerType =
  | 'manual'              // 手动触发（DM/玩家主动声明）
  | 'hp_threshold'        // HP 阈值（如 HP<=0 时昏迷）
  | 'save_success'        // 豁免成功（如死亡豁免成功 3 次恢复）
  | 'save_failure'        // 豁免失败（如死亡豁免失败 3 次死亡）
  | 'turn_count'          // 回合数（如持续 N 回合）
  | 'caster_dismiss'      // 施法者解除（如专注法术）
  | 'concentration_break' // 专注被打断
  | 'rest'                // 休息（短休/长休）
  | 'time_passed'         // 现实时间流逝
  | 'custom';             // 自定义逻辑（由具体状态定义）

/** 条件检测器配置 */
export interface ConditionChecker {
  type: CheckerType;
  /** 检测器配置参数 */
  config?: Record<string, any>;
  /** 人类可读的条件描述 */
  description: string;
}

// ======================
// 三、状态定义（StatusDefinition）—— 静态编码
// ======================

/** 状态持续时间类型 */
export type DurationType =
  | 'instantaneous'   // 立即（如圣言术的瞬间效果）
  | 'rounds'          // 持续 N 回合
  | 'minutes'         // 持续 N 分钟（战斗外）
  | 'hours'           // 持续 N 小时
  | 'permanent'       // 永久（直到条件满足）
  | 'concentration';  // 需要专注维持

/** 状态分类：标准 5e 条件 vs 通用效果载体 */
export type StatusKind = 'condition' | 'effect';

/** 标准条件的机械规则描述（由 conditionRules 读取；通用状态不使用） */
export interface ConditionRuleSpec {
  /** 隐含条件（由条件包含图展开，不物化实例） */
  implies?: string[];
  /** 动作/反应/言语/专注/姿势门控 */
  blocks?: {
    action?: boolean;
    bonusAction?: boolean;
    reaction?: boolean;
    speech?: boolean;
    concentration?: boolean;
    somatic?: boolean;
  };
  /** 自动失败豁免属性 */
  autoFailSaves?: Array<'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma'>;
  /** 攻击判定修正（own=持有者发起的攻击；incoming=针对持有者的攻击） */
  attack?: {
    ownAdvantage?: boolean;
    ownDisadvantage?: boolean;
    incomingAdvantage?: boolean;
    incomingDisadvantage?: boolean;
    autoCritWithin5ft?: boolean;
  };
  /** 速度限制 */
  speed?: 'zero' | 'half';
  /** 伤害修正 */
  damage?: {
    resistanceAll?: boolean;
  };
  /** 力竭等级模型 */
  exhaustion?: {
    maxLevel: number;
    lethalAt: number;
  };
}

/** 状态定义 —— 编码在数据库中的"状态模板" */
export interface StatusDefinition {
  id: string;                          // 唯一标识（如 "incapacitated"）
  kind: StatusKind;                    // 标准条件 or 通用效果载体
  name: string;                         // 显示名称（如 "失能"）
  description: string;                  // 详细描述
  shortDescription?: string;            // 简短描述（UI 用）

  /** 标准条件的机械规则（仅 kind='condition' 使用） */
  condition?: ConditionRuleSpec;

  // --- 生命周期 ---
  /** 状态开始声明的触发条件 */
  startTrigger: ConditionChecker;
  /** 状态结束声明的触发条件 */
  endTrigger: ConditionChecker;

  // --- 持续时间 ---
  duration: {
    type: DurationType;
    value?: number;      // 具体数值（如 10 回合、1 小时）
  };

  // --- 核心：效果列表 ---
  effects: Effect[];

  /** 施加该状态时，需要联动写入参战者的字段补丁 */
  combatantPatch?: Record<string, any>;

  // --- 可选：叠加规则 ---
  stacking?: {
    rule: 'replace' | 'stack' | 'ignore';  // 同名状态叠加规则
    maxStacks?: number;                      // 最大叠加层数
  };

  // --- 可选：视觉/UI ---
  ui?: {
    badgeColor?: string;    // 状态标签颜色（如 "purple"）
    icon?: string;          // 图标标识
  };
}

// ======================
// 四、状态实例（StatusInstance）—— 运行时数据
// ======================

/** 适用域：全域（Character）vs 局域（Combatant） */
export type StatusScope = 'global' | 'combat';

/** 流程注入的持续结算规格（实例级；手动附加状态不带） */
export interface StatusFlowSpec {
  /** 来源法术名，日志用 */
  spellName?: string;
  /** 目标回合开始/结束时结算的持续伤害 */
  tick?: {
    timing: 'turn_start' | 'turn_end';
    expr: string;
    damageType: string;
  };
  /** 目标回合开始/结束时重复豁免，成功按配置结束 */
  save?: {
    ability: 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma';
    dc: number;
    endsOnSuccess: boolean;
    /** 豁免失败时立即承受的伤害（如魅影杀手/怪影杀手每回合结束 4d10 心灵） */
    failDamage?: { expr: string; damageType: string };
  };
  /** 持有者可消耗动作重复触发（如活力灵光附赠治疗、巫术箭动作续伤） */
  repeat?: {
    action: 'bonus' | 'action';
    name: string;
    expr: string;
    effect: 'healing' | 'damage';
    damageType?: string;
    /** 可选目标范围（尺）；0/缺省 = 仅自身 */
    auraFeet?: number;
    /** 触发者（施法者）参战者 ID；面板据此判断当前回合归属 */
    ownerId?: string;
  };
  /** 已结算过的绝对回合（防止同回合重复触发） */
  lastTickRound?: number;
  lastSaveRound?: number;
}

/** 回合上下文：回合驱动过期判定依据（放映模式由调用方从 currentTurn 推导） */
export interface StatusRoundCtx {
  currentRound?: number;
  /** 当前行动者（currentTurn.combatantId），供 combatantTurn 策略判定 */
  turnCombatantId?: string;
  /** 当前行动者的回合数（与 currentRound 同源，语义上独立携带） */
  turnRound?: number;
}

/** 状态实例 —— 附着在角色/参战者上的"激活状态" */
export interface StatusInstance {
  // --- 关联 ---
  instanceId: string;           // 实例唯一 ID
  definitionId: string;         // 关联的状态定义 ID
  targetId: string;             // 受影响对象 ID（Character.id 或 Combatant.id）

  // --- 上下文 ---
  scope: StatusScope;            // 适用域
  combatId?: string;            // 若为 combat 域，关联的战斗记录 ID

  // --- 生命周期 ---
  isActive: boolean;             // 是否激活
  declaredAt: number;            // 声明开始时间戳
  declaredEndAt?: number;       // 声明结束时间戳（如已结束）
  expiresAt?: number;           // 预计过期时间（minutes/hours 型 duration 按真实时间计算）

  // 回合驱动过期（放映模式）：与 expiresAt（真实时间）互斥使用
  durationRounds?: number;      // 按回合计的持续时长（流程/面板配置）
  startRound?: number;          // 施放时的绝对回合数
  expiresAtRound?: number;      // 过期绝对回合 = startRound + durationRounds（expirePolicy='rounds'）
  anchorCombatantId?: string;   // 锚定参战者（expirePolicy='combatantTurn'：轮到该参战者的第 N 个回合时结束）
  turnCount?: number;           // expirePolicy='combatantTurn'：经过的锚定者回合数，>=N 即过期（默认 1=下一回合，2=下下回合…）
  expirePolicy?: 'rounds' | 'manual' | 'combatantTurn'; // rounds=按回合自动过期；manual=永续待手动取消（模拟模式）；combatantTurn=轮到锚定参战者第 N 个回合时结束

  // --- 元数据（运行时） ---
  metadata?: Record<string, any>; // 额外运行时数据
                                  // 如：死亡豁免计数、专注法术 ID 等
}

// ======================
// 五、状态库（StatusLibrary）—— 注册与查询
// ======================

/** 状态库接口 —— 所有状态定义的注册中心 */
export interface StatusLibrary {
  /** 注册一个状态定义 */
  register(definition: StatusDefinition): void;
  /** 根据 ID 获取状态定义 */
  get(id: string): StatusDefinition | undefined;
  /** 列出已注册状态（可按分类过滤） */
  list(kind?: StatusKind): StatusDefinition[];
  /** 列出标准 5e 条件 */
  listConditions(): StatusDefinition[];
  /** 列出通用效果载体 */
  listEffects(): StatusDefinition[];
  /** 根据效果类型反查相关状态 */
  findByEffect(effectType: EffectType): StatusDefinition[];
}

// ======================
// 六、状态管理器（StatusManager）—— 运行时操作
// ======================

/** 状态管理器接口 —— 声明开始/结束/查询 */
export interface StatusManager {
  /** 声明状态开始（检测器通过后） */
  declareStart(
    definitionId: string,
    targetId: string,
    scope: StatusScope,
    combatId?: string
  ): StatusInstance;

  /** 声明状态结束（检测器触发或手动） */
  declareEnd(instanceId: string): StatusInstance | null;

  /**
   * 恢复一条持久化实例到运行时（战斗结算/挂载链路专用）：
   * 与 declareStart 的区别是保留原 instanceId 与完整 metadata（实例级 effects 等）。
   * 同 definitionId+targetId 已有活跃实例时按 stacking 规则处理（replace/ignore）。
   */
  restoreInstance(instance: StatusInstance): StatusInstance;

  /** 按 instanceId 精确查实例（含已结束的，只读）——结算闭环判定用 */
  getInstanceById(instanceId: string): StatusInstance | null;

  /** 查询目标的所有激活状态；ctx 供回合驱动过期判定（放映模式传当前回合/当前行动者） */
  getActiveStatuses(targetId: string, scope?: StatusScope, ctx?: StatusRoundCtx): StatusInstance[];

  /** 目标活跃条件闭包（含隐含条件，如 paralyzed → incapacitated） */
  getActiveConditionClosure(targetId: string, scope?: StatusScope, ctx?: StatusRoundCtx): Set<string>;

  /** 检查目标是否具有特定效果 */
  hasEffect(targetId: string, effectType: EffectType, scope?: StatusScope): boolean;

  /** 获取目标的所有效果列表（用于优劣势判定、动作阻止等） */
  getEffects(targetId: string, scope?: StatusScope, ctx?: StatusRoundCtx): Effect[];

  /** 回合推进：处理持续时间衰减、触发结束检测 */
  advanceRound(combatId: string, ctx?: StatusRoundCtx): void;

  /** 清理过期状态 */
  cleanupExpired(): void;

  /** 读取某战斗的全部活跃实例（持久化 / 回合快照用；metadata 深拷贝） */
  getActiveCombatInstances(combatId: string): StatusInstance[];

  /** 以持久化 / 快照数据整场替换某战斗的实例（hydration / 回溯），逐条广播 start 供订阅方刷新 */
  loadCombatInstances(combatId: string, instances: StatusInstance[]): void;

  /** 订阅状态生命周期事件（start / end / expire / update）；返回取消订阅函数 */
  subscribe(listener: StatusChangeListener): () => void;
}

// ======================
// 七、辅助类型
// ======================

/** 状态变更事件 —— 用于订阅/通知 */
export interface StatusChangeEvent {
  /** update = 实例运行时元数据就地变更（如躲藏揭晓后收窄 unseenBy），不涉及启停 */
  type: 'start' | 'end' | 'expire' | 'update';
  instance: StatusInstance;
  definition: StatusDefinition;
  timestamp: number;
}

/** 状态变更监听器 */
export type StatusChangeListener = (event: StatusChangeEvent) => void;
