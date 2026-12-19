// DM Toolkit - Character Type Definitions
import type { ReactionResolution, ReactionTrigger } from './combat';
import type { StatusInstance } from './status';

export interface AbilityScore {
  score: number;
  modifier: number;
}

export interface Abilities {
  strength: AbilityScore;
  dexterity: AbilityScore;
  constitution: AbilityScore;
  intelligence: AbilityScore;
  wisdom: AbilityScore;
  charisma: AbilityScore;
}

export interface HitDice {
  type: string;
  total: number;
  used: number;
}

export interface Attack {
  id?: string;
  name: string;
  attackBonus: string;
  damage: string;
  damageType: string;
  range: string;
  properties: string[];
  subtype?: string;
  /** 常规射程（单位：尺），用于“投掷”或“弹药”属性 */
  normalRange?: number;
  /** 最大射程（单位：尺），用于“投掷”或“弹药”属性 */
  maxRange?: number;
  /** 双手拿持状态下的伤害骰（“多用”属性） */
  twoHandedDamage?: string;
  /** 武器是否已装填（"装填"属性：当前弹匣状态，true=已装填可射击，false=需装填） */
  loaded?: boolean;
  /** 攻击是否视为魔法（装备库 magicCategory === '魔法物品' 或文本标注） */
  magical?: boolean;
  /** 武器是否镀银 */
  silvered?: boolean;
  /** 武器是否精金 */
  adamantine?: boolean;
  /** 双武器战斗副手攻击条目（弹窗内动态合成的临时攻击，非角色卡持久数据） */
  offhand?: boolean;
}

export interface SpellSlots {
  level1: { max: number; used: number };
  level2: { max: number; used: number };
  level3: { max: number; used: number };
  level4: { max: number; used: number };
  level5: { max: number; used: number };
  level6: { max: number; used: number };
  level7: { max: number; used: number };
  level8: { max: number; used: number };
  level9: { max: number; used: number };
}

export type SpellSlotLevel = keyof SpellSlots;

export interface Spells {
  cantrips: string[];
  spellSlots: SpellSlots;
  custom: string[];
}

export interface EquipmentTag {
  key: string;
  value: string;
}

export interface Equipment {
  /** 装备库模板 ID（从装备库选取时带入，自定义装备可空） */
  id?: string;
  /** 角色背包内实例 ID，格式 `{charId}-{random}`，由 addEquipment 自动生成 */
  childId?: string;
  name: string;
  quantity: number;
/** 每袋/每份所含个体数（如 50 发/袋、4 oz/瓶）。装备库继承，背包实例保留。 */
  packSize?: number;
/** 个体单位名称（如 "发"、"oz"、"瓶"）。装备库继承，背包实例保留。 */
  unit?: string;
  category: string;
  weight?: number;
  damageDice?: string;
  damageType?: string;
  acBase?: string;
  strengthReq?: number;
  stealthDisadvantage?: boolean;
  description?: string;
  price?: {
    amount: number;
    unit: 'pp' | 'gp' | 'ep' | 'sp' | 'cp';
  };
  properties?: string[];
  tags?: EquipmentTag[];
  source?: string;
  dataResource?: string;
  subtype?: string;
  /** 装备库的魔法分类（背包实例继承，用于判定攻击是否魔法） */
  magicCategory?: '魔法物品' | '非魔法物品';

  // ---- 魔法物品字段（从装备库模板继承；charges 在实例上表示当前充能数） ----
  /** 英文名（详情展示用） */
  nameEn?: string;
  /** Wikidot 语法表格（魔法物品描述附表，从装备库模板继承；渲染端见 WikidotTables） */
  table?: string;
  /** 是否需要同调 */
  attunement?: boolean;
  /** 同调先决条件文本（如「由术士、法师或奇术师同调」） */
  attunePrereq?: string;
  /** 魔法加值（+1/+2/+3 武器与护甲） */
  magicBonus?: number;
  /** 当前充能数（实例状态；模板上是初始值） */
  charges?: number;
  /** 充能恢复描述（如「每日黎明恢复 1d6+1 发」） */
  chargeRegen?: string;
  /** 是否被诅咒 */
  cursed?: boolean;
  /** 启动方式（如「动作」「附赠动作」） */
  activation?: string;

  // ---- 法术附属品（施法材料 / 卷轴）：由法术临时生成，不属于装备库模板 ----
  /** 归一化材料名（如「羊毛」「红宝石」），同类材料通用，多法术共享 */
  materialKey?: string;
  /** 材料原始名称（展示用） */
  materialName?: string;
  /** 生成来源法术 id（仅用于溯源展示，不参与匹配） */
  materialSourceSpellId?: string;
  /** 材料价值（gp）；用于「价值至少 X gp」的材料价值校验 */
  materialCostGp?: number;
  /** 该材料是否作为耗材（施放后消失） */
  materialConsumed?: boolean;
  /** 稀有度（2024 DMG）：普通 / 非普通 / 珍稀 / 极珍稀 / 传说 */
  rarity?: string;
  /** 卷轴所对应的法术 id */
  scrollSpellId?: string;
  /** 卷轴所对应的法术名 */
  scrollSpellName?: string;
  /** 卷轴法术环级 */
  scrollSpellLevel?: number;
}

export interface Currency {
  cp: number;
  sp: number;
  ep: number;
  gp: number;
  pp: number;
}

export interface Skill {
  proficient: boolean;
  extra: number;
  expertise?: boolean; // 专精：熟练加值翻倍
}

export interface Skills {
  acrobatics: Skill;
  animalHandling: Skill;
  arcana: Skill;
  athletics: Skill;
  deception: Skill;
  history: Skill;
  insight: Skill;
  intimidation: Skill;
  investigation: Skill;
  medicine: Skill;
  nature: Skill;
  perception: Skill;
  performance: Skill;
  persuasion: Skill;
  religion: Skill;
  sleightOfHand: Skill;
  stealth: Skill;
  survival: Skill;
}

export type ProficiencyCategory = 'armor' | 'weapons' | 'tools' | 'languages' | 'savingThrows';

export interface Proficiencies {
  armor: string[];
  weapons: string[];
  tools: string[];
  languages: string[];
  savingThrows: string[];
}

/**
 * 特性作用方式分类（与 category 来源分类正交）：
 *  - stat：属性调整——融入角色具体数值（体型/速度/属性加成/专精/熟练项），玩家无需单独关注
 *  - passive：被动技能——常规战斗流程中独立生效（天生优劣势/黑暗视觉/偷袭/战斗风格）
 *  - active：主动技能——需主动运用（诗人激励/战技卓越骰等消耗型动作）
 */
export type FeatureRole = 'stat' | 'passive' | 'active' | 'profile';

/**
 * 特性作为反应触发的声明（数据驱动，与 SpellReaction 同口径）。
 * 只声明「何时能反应、用哪种解决方式」，具体效果由 DM 按既有流程结算。
 */
export interface FeatureReaction {
  trigger: ReactionTrigger;
  /** 解决方式，缺省 'spell'（提示 DM 走既有流程） */
  resolution?: ReactionResolution;
  /** 可使用者范围：self = 事件目标本人（缺省）；ally = 同阵营（不含本人） */
  scope?: 'self' | 'ally';
  /** 弹窗提示文案（DM 结算指引） */
  prompt?: string;
  /** 消耗法术位环级；0/缺省 = 不耗环 */
  slotLevel?: number;
}

/** 特性施法形态（主动技能路由器的动作成本依据） */
export type FeatureActivation = 'action' | 'bonus' | 'reaction' | 'free';

/**
 * 特性资源模型：
 *  - pool：池消耗（气/卓越骰/引导神力次数等，池量由 poolFormula 计算）
 *  - toggle：状态切换（无池消耗，如狂暴/鲁莽攻击，效果走状态引擎）
 *  - manual：手动裁定（无自动化通道，按钮提示 DM 按描述结算）
 */
export type FeatureResourceKind = 'pool' | 'toggle' | 'manual';

/**
 * 池量公式（职业资源满池计算）：
 *  - fixed：固定值（引导神力 1/短休、荒野变形 2/短休）
 *  - classLevel：职业等级 × multiplier（气 = 等级、圣疗 = 等级×5）
 *  - abilityMod：plus + 属性调整值（诗人激励 = 魅调、神圣感知 = 1 + 魅调）
 *  - levelTiers：取 min ≤ 角色等级的最大档（卓越骰 4/5/6、动作如潮 1→2）
 */
export interface FeaturePoolFormula {
  type: 'fixed' | 'classLevel' | 'abilityMod' | 'levelTiers';
  value?: number;
  multiplier?: number;
  plus?: number;
  ability?: AbilityKey;
  tiers?: { min: number; value: number }[];
  /** 池量下限（如激励 = max(1, 魅调)） */
  floor?: number;
  /** 恢复时机：short = 短休恢复，long = 长休恢复（长休同时恢复 short 池） */
  restKind: 'short' | 'long';
}

export interface Feature {
  id?: string;
  name: string;
  description: string;
  category: string;
  source?: string;
  // 生效等级：职业特性在角色未达到该级前隐藏显示（数据仍在卡上）
  level?: number;
  /** 作用方式分类；缺省时读端按名称关键词派生（见 deriveFeatureRole），显式值优先 */
  role?: FeatureRole;
  /** 玩法体系归属；与选项库 OptionTrait.system 同口径 */
  system?: string;
  systemKind?: 'container' | 'member';
  /** 反应触发声明（可选；哨兵/专长等数据驱动反应来源） */
  reaction?: FeatureReaction;
  /** 施法形态（主动技能；缺省按 manual 兜底处理） */
  activation?: FeatureActivation;
  /** 资源模型（主动技能） */
  resource?: FeatureResourceKind;
  /** 池量公式（resource='pool' 且为池主时存在） */
  poolFormula?: FeaturePoolFormula;
  /** 消耗的池条目名（成员引用池主；缺省：池主自身 / system 容器名） */
  pool?: string;
  /** 单次消耗池量（缺省 1） */
  cost?: number;
  /** 容器形态预选（引导神力/暗影技艺类）：角色卡信息对话框四选一固化，战斗层按此路由子形态 */
  chosenForm?: string;
}

export interface Character {
  id: string;
  name: string;
  /** 团组归属：NULL/undefined = 无归属（仅站点管理员可见跨团组视角） */
  campaignId?: string | null;
  /** 试验场影子卡标记：由试验场人偶生成自动创建，角色列表隐藏、不参与云端同步 */
  isSandbox?: boolean;
  gender: 'male' | 'female' | 'other' | '';
  profession: {
    class: string;
    subclass?: string; // 3级可选的子职业
  };
  level: number;
  race: string;
  background: string;
  alignment: string;
  experience: number;
  size: string;

  abilities: Abilities;
  /** 初始属性值：手填基线快照，不随 CharacterDetail 加减按钮变化（加减只写 abilities） */
  baseAbilities?: Abilities;
  /** 特性属性加值的任选结果：key = 规则 ID（`${optionId}#${index}`），value = 已选属性（互异） */
  abilityBonusChoices?: Record<string, AbilityKey[]>;
  /** 特性熟练项的任选结果：key = 规则 ID，value = 已选条目（技能/语言/工具中文名） */
  proficiencyChoices?: Record<string, string[]>;
  /** 手动来源标记（旧数据补充）：key = `skill:<skillKey>` / `save:<abilityKey>` / `<分类>:<条目名>`，
   *  value = 来源说明（如「种族 · 精灵（旧数据）」）。仅用于展示，不参与熟练判定 */
  proficiencySourceMarks?: Record<string, string>;
  proficiencyBonus: number;
  passivePerception: number;
  armorClass: number;
  speed: number;
  maxHp: number;
  currentHp: number;
  tempHp: number;
  hitDice: HitDice;

  attacks: Attack[];
  spells: Spells;

  equipment: Equipment[];
  currency: Currency;

  skills: Skills;
  proficiencies: Proficiencies;
  saveExpertise?: AbilityKey[]; // 豁免专精列表
  // 豁免加值覆盖：NPC 的某属性豁免加值通常等于属性调整值，
  // 个别情况下需要单独设定；若该属性未设置（undefined），则回退到属性调整值+熟练加值
  saveBonusOverride?: Partial<Record<AbilityKey, number>>;

  /** 施法关键属性，由职业决定；未设置时通过 class 名自动推断 */
  spellcastingAbility?: AbilityKey;

  features: Feature[];

  appearance: string;
  personality: string;
  ideals: string;
  bonds: string;
  flaws: string;

  createdAt?: number;
  updatedAt?: number;

  /** 当前穿戴的护甲引用 —— 优先存 childId，回退兼容 id */
  wornArmorId: string | null;
  /** 当前穿戴的服装引用 —— 优先存 childId，回退兼容 id */
  wornOutfitId: string | null;
  /** 备战左槽：进战斗时自动手持的背包物品 childId；null=空 */
  readiedLeft: string | null;
  /** 备战右槽：进战斗时自动手持的背包物品 childId；null=空 */
  readiedRight: string | null;
  /** 言语能力：能否说话或发出声音（true=可以，false=不可以）。默认为 true，某些状态可剥夺 */
  canSpeak?: boolean;
  /** 姿势能力：能否做姿势成分（true=可以，false=不可以）。默认为 true，束缚等状态可剥夺 */
  canSomatic?: boolean;
  /** 持久状态源：战斗结算继承的状态实例（global 域），下次开战自动挂载到参战者。
   *  这是状态的唯一持久化位置——globalStatusManager 为纯内存运行时，刷新即失 */
  statuses?: StatusInstance[];
  /** 职业资源池已用量：key = `feature:<池条目名>`，战斗结算并入 / 休息重置时变更 */
  featurePools?: Record<string, { used: number }>;
}

/** 手持槽状态 */
export type HandState = 'ready' | 'action' | 'unavailable';

/** 手持槽 */
export interface HandSlot {
  /** 手的状态：ready=待用，action=动作中，unavailable=不可用 */
  state: HandState;
  /** 拿持的装备 ID（优先 childId，回退 id），null 表示未拿持 */
  equipmentId: string | null;
}

export type AbilityKey = keyof Abilities;
export type SkillKey = keyof Skills;
