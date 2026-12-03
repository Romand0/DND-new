// src/data/advantageRules.ts
// 注册式优劣势引擎：纯函数模块，无 React / store 依赖
import type {
  Combatant,
  NpcAttack,
  CheckScene,
  CheckSceneGroup,
  AdvantageReason,
  AdvantageResult,
  ManualMode,
  PendingAdvantageSource,
  AdvantageEffectConfig,
} from '@/types/combat';
import type { Attack, Character } from '@/types/character';
import type { Battleground } from '@/types/battleground';
import type { Effect } from '@/types/status';
import { globalStatusManager } from './statusManager';
import { isHiddenFrom } from './hiddenRules';
import statusLibrary from './statusLibrary';
import { deriveAttackFlags } from './conditionRules';
import { detectPassiveFeatureRules } from './passiveCombatRules';
import { getConditionSourceId } from './statusRuntime';
import { getEffectiveTierAt, canSenseInDark, canSeeThroughHide, type LightTier } from './visionRules';

// =======================
// 场景匹配（通配组 → 具体场景）
// =======================

const SCENE_GROUPS: Record<CheckSceneGroup, CheckScene[]> = {
  attack: ['attack_melee', 'attack_ranged', 'attack_thrown', 'spell_attack'],
  check: ['ability_check', 'skill_check'],
};

/** 判断 sourceScene（可能是通配组/any/具体场景）是否命中当前 ctx.scene */
export function sceneMatches(
  sourceScene: CheckScene | CheckSceneGroup | 'any',
  ctxScene: CheckScene,
): boolean {
  if (sourceScene === 'any') return true;
  if (sourceScene === ctxScene) return true;
  // 通配组匹配
  if (sourceScene in SCENE_GROUPS) {
    return SCENE_GROUPS[sourceScene].includes(ctxScene);
  }
  return false;
}

// =======================
// 上下文 & 检测器类型
// =======================

export interface AdvantageContext {
  scene: CheckScene;
  currentRound?: number;
  attacker?: Combatant | null;
  target?: Combatant | null;
  attackerCharacter?: Character | null;
  targetCharacter?: Character | null;
  attack?: Attack | NpcAttack | null;
  usageMode?: 'melee' | 'thrown';
  attackerPos?: { col: number; row: number } | null;
  targetPos?: { col: number; row: number } | null;
  distanceCells?: number;
  /** 攻击者体型（重型武器劣势判定：微型/小型持重型武器攻击劣势）。
   *  PC 由宿主读角色卡 size，NPC 读模板 size；缺省时回退 attackerCharacter.size */
  attackerSize?: string;
  saveAbility?: 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma';
  /** 来源法术名（豁免场景：目标对哪个法术做豁免；被动技能按名称识别魅惑/催眠类效应） */
  sourceSpellName?: string;
  /** 战斗记录 ID（状态型优劣势查 active 实例时的 combatId） */
  recordId?: string;
  /** 回合上下文（状态型过期判定；放映模式由 getCombatRoundCtx 提供） */
  roundCtx?: { currentRound?: number; turnCombatantId?: string; turnRound?: number };
  /** 所有参战者沙盘位置映射（combatantId → 坐标）。
   *  跨参战者相对距离判定（如协助：攻击对象在发出者 5 尺内）时需要；
   *  未传入时 requireTargetNearFromId 标记将无法命中。 */
  combatantPositions?: Record<string, { col: number; row: number } | null | undefined> | null;
  /** 全体参战者花名册（光环类被动判定：守护灵光/勇气灵光需查同阵营持有者）；
   *  未传入时光环检测器静默跳过。 */
  roster?: Combatant[] | null;
  /** 技能检定技能键（skill_check 场景；微光察觉劣势等按技能过滤的判定需要） */
  skillKey?: string;
  /** 沙盘光照数据快照（视野系统 R2：黑暗/微光优劣势判定；未传入时跳过几何判定） */
  battleground?: Pick<Battleground, 'ambientLight' | 'lightCells' | 'zones'> | null;
}

export type AdvantageDetector = (ctx: AdvantageContext) => AdvantageResult;

// =======================
// 武器辅助函数（内部使用，从 CombatAttackModal 迁移）
// =======================

// 判断是否远程武器
function isRangedWeapon(attack: Attack | NpcAttack): boolean {
  // 怪物图鉴口径：提取器（parse-monsters.mjs）对近战也恒填 normalRange/maxRange（触及5尺 → 5/5），
  // 「normalRange>0 即远程」启发式对怪物近战全误判；range 前缀「触及/射程」是解析链的
  // 权威近远程标记（种子全量命中），「触及」直接判近战（含触及>5 的长触及）
  if (attack.range?.startsWith('触及')) return false;
  if (attack.subtype) {
    if (attack.subtype.includes('远程') || attack.subtype.includes('弹药')) return true;
  }
  if (attack.normalRange !== undefined && attack.normalRange > 0) return true;
  if (attack.maxRange !== undefined && attack.maxRange > 0) return true;
  return false;
}

// 判断是否投掷武器
function isThrownWeapon(attack: Attack | NpcAttack): boolean {
  if (attack.properties && attack.properties.some(p => p.includes('弹药'))) return false;
  if (attack.subtype && attack.subtype.includes('弹药')) return false;
  if (attack.subtype && attack.subtype.includes('投掷')) return true;
  if (attack.properties) {
    return attack.properties.some(p => p.includes('投掷'));
  }
  return false;
}

// 射程段判定（简化版）
type RangeTier = 'melee' | 'normal' | 'max' | 'outOfRange';
function getRangeTier(attack: Attack | NpcAttack, distanceCells: number): RangeTier {
  // 简化版：基于 normalRange/maxRange 判断
  const distanceFeet = distanceCells * 5;
  const normalRange = attack.normalRange ?? 0;
  const maxRange = attack.maxRange ?? 0;
  // 近战范围（5尺内）
  if (distanceFeet <= 5) return 'melee';
  // 常规射程内
  if (normalRange > 0 && distanceFeet <= normalRange) return 'normal';
  // 最大射程内
  if (maxRange > 0 && distanceFeet <= maxRange) return 'max';
  // 超出射程
  if (normalRange > 0 || maxRange > 0) return 'outOfRange';
  return 'melee';
}

// =======================
// 注册表 + 注册 API
// =======================

const detectors = new Map<string, AdvantageDetector>();

export function registerDetector(name: string, fn: AdvantageDetector): void {
  detectors.set(name, fn);
}

export function unregisterDetector(name: string): void {
  detectors.delete(name);
}

export function listDetectors(): string[] {
  return Array.from(detectors.keys());
}

// =======================
// 内置检测器 1：equipment（不熟练护甲劣势）
// =======================

function detectEquipment(ctx: AdvantageContext): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  // 仅攻击/法术攻击场景适用
  const applicableScenes: CheckScene[] = ['attack_melee', 'attack_ranged', 'attack_thrown', 'spell_attack'];
  if (!applicableScenes.includes(ctx.scene)) return { advantage, disadvantage };

  const character = ctx.attackerCharacter;
  if (character) {
    const armorId = character.wornArmorId;
    if (armorId) {
      const armor = (character.equipment as any[] | undefined)?.find((e: any) => (e.childId || e.id) === armorId);
      if (armor && armor.subtype) {
        const profs = character.proficiencies?.armor || [];
        if (!profs.includes(armor.subtype)) {
          disadvantage.push({ kind: 'equipment', label: '不熟练的护甲' });
        }
      }
    }
  }
  return { advantage, disadvantage };
}

// =======================
// 内置检测器 2：positional（5尺远程 + 投掷最大射程段劣势）
// =======================

function detectPositional(ctx: AdvantageContext): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  // 仅远程攻击场景适用
  const applicableScenes: CheckScene[] = ['attack_ranged', 'attack_thrown'];
  if (!applicableScenes.includes(ctx.scene)) return { advantage, disadvantage };
  if (!ctx.attack) return { advantage, disadvantage };

  const thrown = isThrownWeapon(ctx.attack);
  const rangedOnly = isRangedWeapon(ctx.attack) && !thrown;
  const treatAsRanged = rangedOnly || (thrown && ctx.scene === 'attack_thrown');
  const distanceCells = ctx.distanceCells ?? 0;

  // 劣势：从 5 尺距离发动远程攻击
  if (treatAsRanged && distanceCells === 1) {
    disadvantage.push({ kind: 'positional', label: '从 5 尺距离发动远程攻击' });
  }
  // 劣势：纯远程武器（弓弩等）处于最大射程段（5e：超出常规射程但未超最大射程为劣势）
  if (rangedOnly && getRangeTier(ctx.attack, distanceCells) === 'max') {
    disadvantage.push({ kind: 'positional', label: '远程武器处于最大射程段' });
  }
  // 劣势：投掷武器处于最大射程段
  if (thrown && ctx.scene === 'attack_thrown' && getRangeTier(ctx.attack, distanceCells) === 'max') {
    disadvantage.push({ kind: 'positional', label: '投掷武器处于最大射程段' });
  }
  return { advantage, disadvantage };
}

// =======================
// 内置检测器 3：heavy-weapon（小体型持重型武器攻击劣势）
// =======================

function detectHeavyWeapon(ctx: AdvantageContext): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  const applicableScenes: CheckScene[] = ['attack_melee', 'attack_ranged', 'attack_thrown'];
  if (!applicableScenes.includes(ctx.scene)) return { advantage, disadvantage };
  if (!ctx.attack) return { advantage, disadvantage };
  const isHeavy = (ctx.attack.properties ?? []).some(p => String(p).includes('重型'));
  if (!isHeavy) return { advantage, disadvantage };
  // 5e：微型/小型生物使用重型武器攻击检定有劣势（中体型及以上不受影响）
  const size = ctx.attackerSize ?? ctx.attackerCharacter?.size ?? '';
  if (size === '微型' || size === '小型') {
    disadvantage.push({ kind: 'equipment', label: `${size}生物使用重型武器` });
  }
  return { advantage, disadvantage };
}

// =======================
// 内置检测器 4：condition（扫描状态系统的优劣势效果）
// =======================

/** 旧式效果类型 → 优劣势语义（状态库中直接声明的固定效果，如中毒） */
const LEGACY_EFFECT_SCENE: Record<string, { scene: CheckScene | CheckSceneGroup | 'any'; mode: 'advantage' | 'disadvantage' }> = {
  attack_advantage: { scene: 'attack', mode: 'advantage' },
  attack_disadvantage: { scene: 'attack', mode: 'disadvantage' },
  check_advantage: { scene: 'check', mode: 'advantage' },
  check_disadvantage: { scene: 'check', mode: 'disadvantage' },
  save_advantage: { scene: 'saving_throw', mode: 'advantage' },
  save_disadvantage: { scene: 'saving_throw', mode: 'disadvantage' },
};

/**
 * 从一侧参战者的状态实例里提取优劣势条目。
 * @param appliesTo 只取指定作用方向（self = 持有者自己的检定，incoming = 针对持有者的检定）
 */
function collectSideConditions(
  combatant: Combatant | null | undefined,
  appliesTo: 'self' | 'incoming',
  ctx: AdvantageContext,
): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  const instances = globalStatusManager.getActiveStatuses(combatant.id, 'combat', ctx.roundCtx);

  for (const instance of instances) {
    // 挑衅：来源已知时按「目标是否来源 + 来源是否 5 尺内」判定；无来源保留手动兜底
    if (instance.definitionId === 'goaded') {
      const sourceId = instance.metadata?.sourceId;
      if (typeof sourceId === 'string') {
        if (ctx.target?.id === sourceId) continue;
        const sourcePos = ctx.combatantPositions?.[sourceId];
        const selfPos = ctx.combatantPositions?.[combatant.id];
        if (sourcePos && selfPos) {
          const distance = Math.max(Math.abs(sourcePos.col - selfPos.col), Math.abs(sourcePos.row - selfPos.row));
          if (distance > 1) continue;
        }
      }
    }
    // 回避增益读取时失效：持有者失能或能力速度归零时增益不再生效
    //（速度 = 上限 speed+speedModifier；已耗移动/疾走属移动经济，不影响回避）
    if (instance.definitionId === 'dodging') {
      const speed = (combatant.speed ?? 30) + (combatant.speedModifier ?? 0);
      if (combatant.isDead || combatant.isUnconscious || combatant.isIncapacitated || speed <= 0) continue;
    }
    const definition = statusLibrary.get(instance.definitionId);
    // 标准条件的攻击修正统一走 conditionRules 闭包（detectCondition 内合并），
    // 避免定义里的 advantage 效果与规则表重复计数。
    if (definition?.kind === 'condition') continue;
    const statusLabel = definition?.name ?? instance.definitionId;
    const instanceEffects: Effect[] = [
      ...(definition?.effects ?? []),
      ...(Array.isArray(instance.metadata?.effects) ? (instance.metadata.effects as Effect[]) : []),
    ];
    for (const eff of instanceEffects) {
      // 通用载体：参数在 config 上
      let cfg: AdvantageEffectConfig | null = null;
      if (eff.type === 'advantage') {
        const raw = eff.config as AdvantageEffectConfig | undefined;
        if (raw && (raw.mode === 'advantage' || raw.mode === 'disadvantage')) cfg = raw;
      } else if (LEGACY_EFFECT_SCENE[eff.type as string]) {
        const legacy = LEGACY_EFFECT_SCENE[eff.type as string];
        cfg = { mode: legacy.mode, scene: legacy.scene, label: statusLabel };
      }
      if (!cfg) continue;
      // 方向过滤：缺省 self（状态挂在谁身上就影响谁自己的检定）
      const direction = cfg.appliesTo ?? 'self';
      if (direction !== appliesTo) continue;
      if (!sceneMatches(cfg.scene, ctx.scene)) continue;
      // 属性限制：仅在豁免/属性检定场景有 ctx 属性可比对
      if (cfg.ability && ctx.saveAbility && cfg.ability !== ctx.saveAbility) continue;
      const baseLabel = cfg.label ?? eff.description ?? statusLabel;
      const reason: AdvantageReason = {
        kind: 'condition',
        label: cfg.fromName ? `${baseLabel}（来自 ${cfg.fromName}）` : baseLabel,
        statusInstanceId: instance.instanceId,
      };
      if (cfg.mode === 'advantage') advantage.push(reason);
      else disadvantage.push(reason);
    }
  }
  return { advantage, disadvantage };
}

/** 标准条件闭包 → 攻击优劣势（own/incoming 分开，含隐含条件） */
function collectConditionRuleAttack(
  combatant: Combatant | null | undefined,
  side: 'self' | 'incoming',
  ctx: AdvantageContext,
): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  if (!combatant || !sceneMatches('attack', ctx.scene)) return { advantage, disadvantage };

  const closure = globalStatusManager.getActiveConditionClosure(combatant.id, 'combat', ctx.roundCtx);
  const flags = deriveAttackFlags(closure);
  let ownDisadvantage = flags.ownDisadvantage;
  // 恐惧：攻击劣势只对恐惧源生效；无来源（手动兜底）沿用旧的全攻击劣势
  if (ownDisadvantage && closure.has('frightened')) {
    const sourceId = getConditionSourceId(combatant.id, 'frightened');
    if (sourceId && ctx.target?.id && ctx.target.id !== sourceId) {
      const others = new Set(closure);
      others.delete('frightened');
      ownDisadvantage = deriveAttackFlags(others).ownDisadvantage;
    }
  }
  if (side === 'self') {
    if (flags.ownAdvantage) advantage.push({ kind: 'condition', label: '条件：自身攻击优势' });
    if (ownDisadvantage) disadvantage.push({ kind: 'condition', label: '条件：自身攻击劣势' });
  } else {
    if (flags.incomingAdvantage) advantage.push({ kind: 'condition', label: '条件：受击优势' });
    if (flags.incomingDisadvantage) disadvantage.push({ kind: 'condition', label: '条件：受击劣势' });
  }
  return { advantage, disadvantage };
}

function detectCondition(ctx: AdvantageContext): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  const roller = ctx.attacker;
  if (roller) {
    const own = collectSideConditions(roller, 'self', ctx);
    const ownRules = collectConditionRuleAttack(roller, 'self', ctx);
    advantage.push(...own.advantage, ...ownRules.advantage);
    disadvantage.push(...own.disadvantage, ...ownRules.disadvantage);
  }
  // 对方身上标记「针对持有者的检定」的效果（如昏迷 → 攻击者对其有优势）
  const counterpart = ctx.target && ctx.target.id !== roller?.id ? ctx.target : null;
  if (counterpart) {
    const incoming = collectSideConditions(counterpart, 'incoming', ctx);
    const incomingRules = collectConditionRuleAttack(counterpart, 'incoming', ctx);
    advantage.push(...incoming.advantage, ...incomingRules.advantage);
    disadvantage.push(...incoming.disadvantage, ...incomingRules.disadvantage);
  }
  return { advantage, disadvantage };
}

// =======================
// 内置检测器 3：pending（扫描待消费标记）
// =======================

function detectPending(ctx: AdvantageContext): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  if (!ctx.attacker) return { advantage, disadvantage };
  const sources: PendingAdvantageSource[] = ctx.attacker.pendingAdvantageSources || [];
  const currentRound = ctx.currentRound;
  for (const s of sources) {
    if (s.consumed) continue;
    // 过期检查（expireRound 与 expireOnCombatantId 任一命中即跳过；
    // expireOnCombatantId 过期由 useRoundTurn 在回合推进时清理，此处兜底避免未清理时误命中）
    if (s.expireRound !== -1 && currentRound !== undefined && currentRound > s.expireRound) continue;
    // 场景匹配（支持通配组 'attack'/'check' + 'any' + 精确匹配）
    if (!sceneMatches(s.scene, ctx.scene)) continue;
    // 目标限制（仅针对指定目标生效）
    if (s.targetId && ctx.target && s.targetId !== ctx.target.id) continue;
    // requireTargetNearFromId：必须 ctx.target 与 fromId（发出者）切比雪夫距离 ≤ 1
    if (s.requireTargetNearFromId) {
      if (!s.fromId || !ctx.target) continue;
      const fromPos = ctx.combatantPositions?.[s.fromId] ?? null;
      const toPos = ctx.targetPos ?? ctx.combatantPositions?.[ctx.target.id] ?? null;
      if (!fromPos || !toPos) continue;
      const dist = Math.max(Math.abs(fromPos.col - toPos.col), Math.abs(fromPos.row - toPos.row));
      if (dist > 1) continue;
    }
    const reason: AdvantageReason = {
      kind: 'pending',
      label: s.fromName ? `${s.reason}（来自 ${s.fromName}）` : s.reason,
      pendingSourceId: s.id,
    };
    if (s.mode === 'advantage') advantage.push(reason);
    else disadvantage.push(reason);
  }
  return { advantage, disadvantage };
}

// =======================
// 核心函数：detectAdvantage
// =======================

export function detectAdvantage(ctx: AdvantageContext): AdvantageResult {
  const result: AdvantageResult = { advantage: [], disadvantage: [] };
  for (const fn of detectors.values()) {
    const r = fn(ctx);
    result.advantage.push(...r.advantage);
    result.disadvantage.push(...r.disadvantage);
  }
  return result;
}

// =======================
// resolveRollMode（手动优先 > 自动检测，优劣势互斥抵消）
// =======================

export function resolveRollMode(
  manual: ManualMode,
  auto: AdvantageResult,
): { mode: 'none' | 'advantage' | 'disadvantage'; reasons: AdvantageReason[] } {
  if (manual !== 'none') {
    return { mode: manual, reasons: [{ kind: 'manual', label: '手动指定' }] };
  }
  // D&D 5e：同时存在优劣势则互相抵消
  if (auto.advantage.length > 0 && auto.disadvantage.length > 0) {
    return { mode: 'none', reasons: [] };
  }
  if (auto.advantage.length > 0) {
    return { mode: 'advantage', reasons: auto.advantage };
  }
  if (auto.disadvantage.length > 0) {
    return { mode: 'disadvantage', reasons: auto.disadvantage };
  }
  return { mode: 'none', reasons: [] };
}

// =======================
// getMatchedPendingSourceIds（从 auto 结果中提取 kind='pending' 的 id）
// =======================

export function getMatchedPendingSourceIds(auto: AdvantageResult): string[] {
  const ids: string[] = [];
  for (const r of auto.advantage) {
    if (r.kind === 'pending' && r.pendingSourceId) ids.push(r.pendingSourceId);
  }
  for (const r of auto.disadvantage) {
    if (r.kind === 'pending' && r.pendingSourceId) ids.push(r.pendingSourceId);
  }
  return ids;
}

// =======================
// 内置检测器 5：trait（怪物特质识别，NpcCreator 从模板特质打标）
// =======================

// 魔法抗性（Magic Resistance）：对法术及魔法效应的豁免检定具有优势。
// 豁免上下文无「来源是否法术」信息，一律给优势，由 DM 在对非魔法效应豁免时手动取消。
function detectTrait(ctx: AdvantageContext): AdvantageResult {
  if (ctx.scene !== 'saving_throw') return { advantage: [], disadvantage: [] };
  if (!ctx.attacker?.magicResistance) return { advantage: [], disadvantage: [] };
  return {
    advantage: [{ kind: 'trait', label: '魔法抗性（对法术及魔法效应豁免优势）' }],
    disadvantage: [],
  };
}

// =======================
// 内置检测器 6：passive-feature（PC 角色卡被动技能，规则表驱动）
// =======================

// PC 被动规则（矮人体魄/勇敢/妖精血统/侏儒狡黠/险境感知/守护灵光/勇气灵光）声明在
// passiveCombatRules.ts 的规则表里：条目名是稳定键，文本正则只做参数/来源匹配。
// 黑暗视觉：本工具无光照/隐藏系统，暂无机械效果点，仅随特性展示，预留此检测入口。
function detectPassiveFeature(ctx: AdvantageContext): AdvantageResult {
  return detectPassiveFeatureRules(ctx);
}

// =======================
// 内置检测器 7：environment-light（黑暗中的不可见攻防，视野系统 R2）
// =======================

const ATTACK_SCENES: CheckScene[] = ['attack_melee', 'attack_ranged', 'attack_thrown', 'spell_attack'];

/** 参战者感官：结构化 senses 优先，旧 darkvision 字段兜底 */
function sensesOf(c: Combatant | null | undefined): Combatant['senses'] {
  if (!c) return undefined;
  if (c.senses && Object.keys(c.senses).length > 0) return c.senses;
  return c.darkvision ? { darkvision: c.darkvision } : undefined;
}

/**
 * 黑暗可见性判定（5e unseen attacker / unseen target）：
 * - 掷骰方（攻方）看不见目标 → 攻击劣势
 * - 目标看不见掷骰方（攻方隐于黑暗）→ 攻击优势
 * 双方互不可见时优劣势抵消（resolveRollMode 统一处理）。
 * 位置基准：以被观察者所在格光照 + 观察者感官降档判定；震颤感知/盲视尺数覆盖距离者不受黑暗影响。
 */
function detectEnvironmentLight(ctx: AdvantageContext): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  if (!ATTACK_SCENES.includes(ctx.scene)) return { advantage, disadvantage };
  const attacker = ctx.attacker;
  const target = ctx.target;
  const bg = ctx.battleground;
  if (!attacker || !bg) return { advantage, disadvantage };

  const aPos = ctx.attackerPos ?? ctx.combatantPositions?.[attacker.id] ?? null;
  const tPos = ctx.targetPos ?? (target ? ctx.combatantPositions?.[target.id] : undefined) ?? null;
  if (!aPos || !tPos) return { advantage, disadvantage };

  const aSenses = sensesOf(attacker);
  const tSenses = sensesOf(target);
  const dist = ctx.distanceCells;

  // 攻方视角：目标格对攻方是否黑暗且攻方无法在黑暗中定位 → 看不见目标
  const targetSeenByAttacker =
    getEffectiveTierAt(bg, tPos, aSenses).tier !== 'darkness' || canSenseInDark(aSenses, dist);
  // 守方视角：攻方格对守方是否黑暗且守方无法定位 → 目标看不见攻方
  const attackerSeenByTarget = target
    ? getEffectiveTierAt(bg, aPos, tSenses).tier !== 'darkness' || canSenseInDark(tSenses, dist)
    : true;

  if (!targetSeenByAttacker) {
    disadvantage.push({ kind: 'environment', label: '黑暗：看不见目标' });
  }
  if (!attackerSeenByTarget) {
    advantage.push({ kind: 'environment', label: '黑暗：目标看不见你' });
  }
  return { advantage, disadvantage };
}

// =======================
// 内置检测器 8：environment-dim（微光下依赖视觉的察觉劣势）
// =======================

function detectEnvironmentDim(ctx: AdvantageContext): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  if (ctx.scene !== 'skill_check') return { advantage, disadvantage };
  // 只作用于察觉（依赖视觉的感知）；其他技能检定不受微光影响
  if (ctx.skillKey !== 'perception') return { advantage, disadvantage };
  const roller = ctx.attacker;
  const bg = ctx.battleground;
  if (!roller || !bg) return { advantage, disadvantage };
  const pos = ctx.attackerPos ?? ctx.combatantPositions?.[roller.id] ?? null;
  if (!pos) return { advantage, disadvantage };
  const tier: LightTier = getEffectiveTierAt(bg, pos, sensesOf(roller)).tier;
  if (tier === 'dim') {
    disadvantage.push({ kind: 'environment', label: '微光环境（依赖视觉的察觉劣势）' });
  }
  return { advantage, disadvantage };
}

// =======================
// 内置检测器 9：unseen（躲藏/隐形可见性）
// =======================

/** 读取参战者当前的可见性状态（hidden 优先于 invisible：两者同时存在按 hidden 结算一攻揭晓） */
function getVisibilityState(
  combatant: Combatant | null | undefined,
  ctx: AdvantageContext,
): 'hidden' | 'invisible' | null {
  if (!combatant) return null;
  const instances = globalStatusManager.getActiveStatuses(combatant.id, 'combat', ctx.roundCtx);
  const ids = new Set(instances.map(i => i.definitionId));
  if (ids.has('hidden')) return 'hidden';
  if (ids.has('invisible')) return 'invisible';
  return null;
}

/**
 * 躲藏/隐形可见性判定：
 * - 目标处于 hidden/invisible 且攻方感官无法看破 → 攻方劣势
 * - 攻击者处于 hidden/invisible 且守方感官无法看破 → 攻方优势
 * - hidden 额外受 per-observer unseenBy 约束（被动察觉未看破才成立）；invisible 无此粒度
 * 感官豁免：hidden 可被盲视/真实视觉看破；invisible 仅真实视觉看破（尺数需覆盖距离）。
 * 双方互相不可见时优劣势抵消（resolveRollMode 统一处理）。
 */
function detectUnseen(ctx: AdvantageContext): AdvantageResult {
  const advantage: AdvantageReason[] = [];
  const disadvantage: AdvantageReason[] = [];
  if (!ATTACK_SCENES.includes(ctx.scene)) return { advantage, disadvantage };
  const attacker = ctx.attacker;
  const target = ctx.target;
  if (!attacker || !target) return { advantage, disadvantage };

  const dist = ctx.distanceCells;
  const targetState = getVisibilityState(target, ctx);
  const attackerState = getVisibilityState(attacker, ctx);

  // per-observer 门控：该观察者已看破躲藏位置则不再构成优劣势；invisible 不受此约束
  const targetUnseenByAttacker = targetState !== 'hidden' || isHiddenFrom(target.id, attacker.id, ctx.roundCtx);
  const attackerUnseenByTarget = attackerState !== 'hidden' || isHiddenFrom(attacker.id, target.id, ctx.roundCtx);

  if (targetState && targetUnseenByAttacker && !canSeeThroughHide(sensesOf(attacker), dist, targetState)) {
    disadvantage.push({
      kind: 'condition',
      label: targetState === 'hidden' ? '目标处于躲藏（无法定位）' : '目标处于隐形',
    });
  }
  if (attackerState && attackerUnseenByTarget && !canSeeThroughHide(sensesOf(target), dist, attackerState)) {
    advantage.push({
      kind: 'condition',
      label: attackerState === 'hidden' ? '你处于躲藏（目标无法定位）' : '你处于隐形',
    });
  }
  return { advantage, disadvantage };
}

// =======================
// 模块初始化：注册内置检测器
// =======================

registerDetector('equipment', detectEquipment);
registerDetector('positional', detectPositional);
registerDetector('heavy-weapon', detectHeavyWeapon);
registerDetector('pending', detectPending);
registerDetector('condition', detectCondition);
registerDetector('trait', detectTrait);
registerDetector('passive-feature', detectPassiveFeature);
registerDetector('environment-light', detectEnvironmentLight);
registerDetector('environment-dim', detectEnvironmentDim);
registerDetector('unseen', detectUnseen);
