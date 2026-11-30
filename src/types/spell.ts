import type { ReactionTrigger, ReactionResolution } from '@/types/combat';

/**
 * 法术材料成分的结构化描述。
 * 缺省时由 materialInfo 文本惰性解析（价值/耗材关键字），见 data/spellMaterials.ts。
 */
export interface SpellMaterial {
  id: string;
  /** 材料名（如「一小块羊毛」） */
  name: string;
  /** 补充说明（可空） */
  description?: string;
  /** 作为耗材：施放后消失 */
  consumed?: boolean;
  /** 最低金币价值；>0 表示材料包不可替代 */
  costGp?: number;
}

/**
 * 法术作为反应触发的声明（数据驱动，见 data/reactionRules.ts 检测器）。
 * 只声明「何时能反应、用哪种解决方式」，具体效果沿用既有法术流程/状态库结算，
 * 引擎不内置任何具体法术名或效果逻辑。
 */
export interface SpellReaction {
  /** 触发时机（attack_targeted：被指定为攻击目标；spell_cast：他人施法） */
  trigger: ReactionTrigger;
  /** 解决方式，缺省 'spell'（提示 DM 走法术流程） */
  resolution?: ReactionResolution;
  /** 可使用者范围：self = 被攻击者本人（缺省）；ally = 同阵营（不含本人） */
  scope?: 'self' | 'ally';
  /** 弹窗提示文案（DM 结算指引） */
  prompt?: string;
  /** 消耗法术位环级；0 = 不耗环（缺省 = 法术自身环级） */
  slotLevel?: number;
}

/** 施法检定方式：攻击检定 / 豁免 / 自动命中（无需检定） */
export type SpellCheckKind = 'attack' | 'save' | 'none';

export type SpellSaveAbility =
  | 'strength' | 'dexterity' | 'constitution'
  | 'intelligence' | 'wisdom' | 'charisma';

/**
 * 直伤法术的机械参数，供手动施法管线预填（伤害骰/伤害类型/检定方式）。
 * 覆盖「单段攻击 / 豁免 / 自动命中」的标准直伤；多段射线靠 rays 标注总段数，
 * 状态 rider（推离/点燃/中毒）不在本表范围内。
 */
export interface SpellMechanics {
  check: SpellCheckKind;
  /** check='save' 时的豁免属性 */
  saveAbility?: SpellSaveAbility;
  /** 伤害类型键（与 damageRules 的 DamageType 对齐，如 fire/cold/poison） */
  damageType?: string;
  /** 豁免成功时伤害减半 */
  halfOnSave?: boolean;
  /** 多段攻击（射线）总段数；缺省 1。伤害骰为各段合计 */
  rays?: number;
  /** 伤害骰随等级/环位缩放 */
  scaling:
    | { kind: 'cantrip'; tiers: { casterLevel: number; dice: string }[] }
    | { kind: 'slot'; baseLevel: number; baseDice: string; perSlotDice?: string };
}

export interface Spell {
  id: string;
  name: string;
  level: number;
  school: string;
  castingTime: string;
  range: string;
  /** 反应触发声明（可选；仅声明式数据，不含效果逻辑） */
  reaction?: SpellReaction;
  components: {
    verbal: boolean;
    somatic: boolean;
    material: boolean;
  };
  duration: string;
  description: string;
  classes: string[];
  notes?: string;
  ritual?: boolean;         // 是否为仪式法术
  concentration?: boolean;  // 是否需要专注
  source?: string;          // 来源书，如 "PHB"、"TCE"
  campaignId?: string | null; // 归属团组（null/缺省 = 出版物条目，团组无关全局共享）
  /** 覆盖行指向的种子 id；编辑种子条目时派生，云端只存覆盖/墓碑/自建行 */
  seedId?: string | null;
  /** 墓碑标记：删除种子条目时写入的删除行，合并时剔除对应种子 */
  deleted?: boolean;
  hasHeightened?: boolean;
  heightenedEffect?: string;
  materialInfo?: string;
  /** 结构化材料清单；缺省时按 materialInfo 解析为单条需求 */
  materials?: SpellMaterial[];
  bindingsCount?: number;  // 绑定的流程数量
  /** 伤害类型（可选；缺省时施法弹窗会尝试从描述推断，DM 可手动改） */
  damageType?: string;
  /** 直伤机械参数（可选；存在时手动施法管线据此预填伤害骰/检定方式） */
  mechanics?: SpellMechanics;
  /** 法术描述内嵌表格（Wikidot 语法：`|| 表头 ||` + `| 行 |`，导入器自动提取 / 手动维护） */
  table?: string;
}
