// DSL 编译器 - 节点执行引擎
// 将流程图中的节点转换为可执行的逻辑
// Phase 2：图遍历执行（按边驱动 + trigger 匹配）、安全表达式求值、真实数据注入
// （施法加值/AC/属性修正/完整骰式/沙盘距离）。
// Phase 3：战斗身份映射落地——context.combatants 注入参战者映射，NPC 豁免/AC/HP 直读
// 参战者字段，PC 经 characterId 回落角色卡；效果结算纯计算不落库（由战斗弹窗确认后回写）。
import type {
  FlowDefinition,
  FlowNodeDef,
  FlowExecutionContext,
  NodeExecutionResult,
  PreCastCheckReport,
  CastStartConfig,
  CheckResult,
  SavingThrowConfig,
  FlowLogEntry,
  FlowDiceSource,
  FlowDiceRequest
} from '@/types/flow';
import type { Character, AbilityKey } from '@/types/character';
import type { Combatant, CheckScene, CheckSceneGroup, CheckModifierMode, CheckModifierDice, WeaponBuffEffectConfig, SummonPlan } from '@/types/combat';
import type { Spell } from '@/types/spell';
import { characterStore } from '@/data/characterStore';
import { spellStore } from '@/data/spellStore';
import { rollDie, rollDice } from '@/data/diceService';
import { deriveCanGesticulate, SOMATIC_BLOCKING_CONDITIONS, type SomaticBlockingCondition } from '@/data/somaticCheck';
import { listActiveDefinitionIds } from '@/data/statusRuntime';
import { globalStatusManager } from '@/data/statusManager';
import { deriveAutoFailSaveAbilities, type ConditionAbility } from '@/data/conditionRules';
import { parseDice } from '@/utils/diceExpr';
import { bearing8, oppositeBearing, BEARING_LABELS } from '@/data/battleGeometry';
import { evaluateSpellMaterials } from '@/data/spellMaterials';
import { getHeldEquipmentIds } from '@/data/spellFocus';
import { evaluateExpression } from '@/lib/flowExpression';
import { createUntypedResolution, normalizeDamageType, resolveDamage } from '@/data/damageRules';
import { getCombatantAffinities } from '@/data/combatAffinities';
import statusLibrary from '@/data/statusLibrary';
import type { Effect, StatusFlowSpec } from '@/types/status';
import type { DamageSource, DamageType } from '@/types/damage';
import { ZONE_PRESETS, type ZoneType } from '@/types/battleground';
import { computeAoeCells, filterAoeTargets, spellAoeSpec, describeAoeSpec as aoeShapeLabel, type AoeSpec } from '@/data/aoeShapes';
import type { GridBounds, GridPos } from '@/data/battleGeometry';

/** 六属性全名（AbilityKey 收窄用） */
const ABILITY_KEYS: AbilityKey[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];

/** 通用伤害修饰状态 ID（statusLibrary 注册，抗性/免疫/易伤实例的统一载体） */
export const GENERIC_AFFINITY_STATUS_ID = 'damage_affinity';

/** 通用检定奖惩状态 ID（statusLibrary 注册，状态型奖惩实例的统一载体） */
export const GENERIC_CHECK_MODIFIER_STATUS_ID = 'check_modifier';

/** 通用优劣势状态 ID（statusLibrary 注册，状态型优劣势实例的统一载体） */
export const GENERIC_ADVANTAGE_STATUS_ID = 'advantage';

/** 六属性中文标签（优劣势描述用） */
const ABILITY_LABELS: Record<string, string> = {
  strength: '力量', dexterity: '敏捷', constitution: '体质',
  intelligence: '智力', wisdom: '感知', charisma: '魅力',
};

/** 优劣势场景中文标签（摘要文本用） */
const ADVANTAGE_SCENE_LABELS: Record<string, string> = {
  any: '任意检定',
  attack: '攻击检定',
  check: '属性/技能检定',
  attack_melee: '近战攻击',
  attack_ranged: '远程攻击',
  attack_thrown: '投掷攻击',
  spell_attack: '法术攻击',
  ability_check: '属性检定',
  skill_check: '技能检定',
  saving_throw: '豁免检定',
};

/** 优劣势效果的可读描述（如「获得攻击检定优势」） */
function buildAdvantageDescription(mode: 'advantage' | 'disadvantage', scene: string, ability?: string): string {
  const sceneLabel = ADVANTAGE_SCENE_LABELS[scene] ?? scene;
  const abilityLabel = ability ? `${ABILITY_LABELS[ability] ?? ability}` : '';
  return `获得${sceneLabel}${abilityLabel}${mode === 'advantage' ? '优势' : '劣势'}`;
}

/** 奖惩骰式可读文本（如 "1d4"、"1d4+1"、"2"） */
function formatModifierDice(dice: CheckModifierDice): string {
  const count = Math.max(0, Math.floor(Number(dice.count) || 0));
  const sides = Math.max(0, Math.floor(Number(dice.sides) || 0));
  const flat = Number(dice.flatBonus ?? 0);
  if (count > 0 && sides > 0) return flat !== 0 ? `${count}d${sides}${flat > 0 ? '+' : ''}${flat}` : `${count}d${sides}`;
  return String(flat);
}

/** 伤害类型中文标签（摘要文本用） */
const DAMAGE_TYPE_LABELS: Record<string, string> = {
  bludgeoning: '钝击', piercing: '穿刺', slashing: '挥砍', fire: '火焰', cold: '寒冷',
  lightning: '闪电', acid: '酸蚀', poison: '毒素', force: '力场', necrotic: '黯蚀',
  radiant: '光耀', psychic: '心灵', thunder: '雷鸣',
};

const SOURCE_KIND_LABELS: Record<string, string> = { weapon: '武器', spell: '法术', effect: '效果' };

/** 生成人类可读的效果描述（摘要/状态说明共用） */
function buildAffinityDescription(
  affinityKind: string,
  types: string[],
  sourceKind?: string
): string {
  const kindLabel = affinityKind === 'immunity' ? '免疫' : affinityKind === 'vulnerability' ? '易伤' : '抗性';
  const scopeLabel = sourceKind ? `${SOURCE_KIND_LABELS[sourceKind] ?? sourceKind}攻击造成的` : '';
  const typesLabel = types.length > 0
    ? types.map(t => DAMAGE_TYPE_LABELS[t] ?? t).join('/')
    : '全部类型';
  return `获得${kindLabel}：${scopeLabel}${typesLabel}伤害`;
}

/** 从 Character.abilities 安全取属性调整值（AbilityScore {score, modifier}） */
function abilityModifier(char: Character, ability: string): number {
  const entry = char.abilities?.[ability as AbilityKey];
  if (!entry || typeof entry.score !== 'number') return 0;
  return Math.floor((entry.score - 10) / 2);
}

/** 从 Combatant 六维字段安全取属性调整值（NPC 参战者无角色卡） */
function combatantAbilityModifier(c: Combatant, ability: string): number {
  const score = (c as unknown as Record<string, unknown>)[ability];
  return typeof score === 'number' ? Math.floor((score - 10) / 2) : 0;
}

/** NPC 参战者施法属性启发式：无角色卡时取精神三维（智/感/魅）最大调整值（怪物天生施法属性的常见落点） */
export function combatantCastingModifier(c: Combatant): number {
  return Math.max(
    combatantAbilityModifier(c, 'intelligence'),
    combatantAbilityModifier(c, 'wisdom'),
    combatantAbilityModifier(c, 'charisma'),
  );
}

/** 节点结果到出边 trigger 的匹配（§2.2 边目录语义） */
function triggerMatches(trigger: string, result: NodeExecutionResult): boolean {
  switch (trigger) {
    case 'on_complete': return true;
    case 'on_success': return result.status === 'success';
    case 'on_failure': return result.status === 'failure';
    case 'on_partial': return result.status === 'partial';
    case 'on_true': return result.output?.result === true;
    case 'on_false': return result.output?.result === false;
    default: return false;
  }
}

export class FlowCompiler {
  // ======================
  // 身份解析（战斗参战者 ↔ 角色卡）
  // ======================

  /** 按身份取参战者：combatants 映射存在时 id 即参战者 id；无映射（非战斗场景）恒 null */
  private resolveCombatant(id: string, context: FlowExecutionContext): Combatant | null {
    return context.combatants?.[id] ?? null;
  }

  /**
   * 按身份取角色卡：PC 参战者经 characterId 引用；无 combatants 映射（非战斗场景）时
   * id 直接当角色卡 ID（旧行为）；纯 NPC 参战者返回 null。
   */
  private resolveCharacter(id: string, context: FlowExecutionContext): Character | null {
    const combatant = context.combatants?.[id];
    if (combatant) {
      return combatant.characterId ? characterStore.get(combatant.characterId) : null;
    }
    if (!context.combatants) return characterStore.get(id);
    return null;
  }

  /** 施法属性调整值：PC 读角色卡施法属性；NPC 读 spellcasting.ability，缺失时取精神三维最大调整值 */
  private resolveSpellcastingModifier(context: FlowExecutionContext): { value: number; source: string; ability?: AbilityKey } {
    const character = this.resolveCharacter(context.casterId, context);
    if (character) {
      const ability = characterStore.getSpellcastingAbility(character);
      return {
        value: ability ? abilityModifier(character, ability) : 0,
        source: character.name,
        ...(ability ? { ability } : {}),
      };
    }
    const combatant = this.resolveCombatant(context.casterId, context);
    if (combatant) {
      const rawAbility = String(combatant.spellcasting?.ability ?? '').toLowerCase();
      const ability = ABILITY_KEYS.includes(rawAbility as AbilityKey) ? rawAbility as AbilityKey : null;
      return {
        value: ability ? combatantAbilityModifier(combatant, ability) : combatantCastingModifier(combatant),
        source: combatant.name,
        ...(ability ? { ability } : {}),
      };
    }
    return { value: 0, source: '未指定施法者' };
  }

  /** 目标豁免加值：纯 NPC 参战者 = 属性调整值 + 熟练属性 × 熟练加值（与 SpellCheckStep 推导一致） */
  private npcSaveBonus(c: Combatant, ability: AbilityKey): number {
    const mod = combatantAbilityModifier(c, ability);
    const pb = typeof c.proficiencyBonus === 'number' ? c.proficiencyBonus : 0;
    return mod + (c.proficientSaves?.includes(ability) ? pb : 0);
  }


  // ======================
  // 骰源钩子（现场投骰手动输入）：返回 null/undefined 回落自动掷
  // ======================

  /** d20 检定骰：骰源返回 1-20 整数则采用，否则自动掷 */
  private async rollCheckD20(req: FlowDiceRequest, diceSource?: FlowDiceSource): Promise<number> {
    if (diceSource) {
      const v = await diceSource(req);
      if (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 20) {
        return Math.floor(v);
      }
    }
    return rollDie(20);
  }

  /** 效果骰组：骰源返回长度 = count 的数组则逐颗采用，否则自动掷（一次掷骰全目标共用） */
  private async rollEffectValueWithSource(
    value: string,
    reqBase: FlowDiceRequest,
    diceSource?: FlowDiceSource,
  ): Promise<{ effectValue: number; diceDetail: { expr: string; count: number; sides: number; bonus: number; values: number[]; manual?: boolean } | null }> {
    let parsed: { count: number; sides: number; bonus: number };
    try {
      parsed = parseDice(value);
    } catch {
      return { effectValue: 0, diceDetail: null };
    }
    if (parsed.count <= 0 || parsed.sides <= 0) {
      return { effectValue: parsed.count === 0 ? parsed.bonus : 0, diceDetail: null };
    }

    if (diceSource) {
      const v = await diceSource({ ...reqBase, expr: value, count: parsed.count, sides: parsed.sides });
      if (Array.isArray(v) && v.length === parsed.count && v.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= parsed.sides)) {
        const values = v.map(n => Math.floor(n));
        return {
          effectValue: values.reduce((sum, n) => sum + n, 0) + parsed.bonus,
          diceDetail: { expr: value, count: parsed.count, sides: parsed.sides, bonus: parsed.bonus, values, manual: true },
        };
      }
    }

    const result = rollDice({ sides: parsed.sides as 4 | 6 | 8 | 10 | 12 | 20, count: parsed.count, mode: 'independent' });
    return {
      effectValue: result.values.reduce((sum, n) => sum + n, 0) + parsed.bonus,
      diceDetail: { expr: value, count: parsed.count, sides: parsed.sides, bonus: parsed.bonus, values: result.values },
    };
  }

  /**
   * 执行流程：从 cast_start 入口按边遍历整张图。
   * 每个节点至多执行一次（visited 守卫防环）；执行轨迹写入 context.log（FlowLogEntry），
   * 节点输出缓存进 context.results。返回最后一个执行节点的结果（通常为 cast_end）。
   */
  async executeFlow(
    flow: FlowDefinition,
    context: FlowExecutionContext,
    diceSource?: FlowDiceSource
  ): Promise<NodeExecutionResult> {
    const startNode = flow.nodes.find(node => node.type === 'cast_start');

    if (!startNode) {
      throw new Error('流程缺少施法开始节点');
    }

    const nodeById = new Map(flow.nodes.map(n => [n.id, n]));
    const outEdges = new Map<string, FlowDefinition['edges'][number][]>();
    for (const edge of flow.edges) {
      const list = outEdges.get(edge.from) ?? [];
      list.push(edge);
      outEdges.set(edge.from, list);
    }

    const visited = new Set<string>();
    let lastResult: NodeExecutionResult | null = null;
    // 步数上限：节点数 × 出边数，防异常图死循环（visited 已挡环，这里是双保险）
    const maxSteps = flow.nodes.length * Math.max(1, flow.edges.length) + flow.nodes.length;
    let steps = 0;

    // 深度优先：按声明顺序展开匹配的出边（分支语义由 triggerMatches 决定）
    const stack: FlowNodeDef[] = [startNode];
    while (stack.length > 0 && steps < maxSteps) {
      const node = stack.shift()!;
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      steps++;

      const result = await this.executeNode(node, context, diceSource);
      lastResult = result;

      // 日志与输出缓存
      context.results.set(node.id, result.output);
      const logEntry: FlowLogEntry = {
        timestamp: Date.now(),
        nodeId: node.id,
        nodeType: node.type,
        status: result.status === 'partial' ? 'partial' : result.status,
        message: typeof result.output?.message === 'string' ? result.output.message : '',
        data: result.output,
      };
      context.log.push(logEntry);

      // 匹配出边入栈（保持声明顺序）
      const nextEdges = (outEdges.get(node.id) ?? []).filter(e => triggerMatches(e.trigger, result));
      for (const edge of nextEdges) {
        const next = nodeById.get(edge.to);
        if (next && !visited.has(next.id)) stack.unshift(next);
      }
    }

    if (steps >= maxSteps && stack.length > 0) {
      return {
        status: 'failure',
        output: { error: '流程执行步数超限（疑似异常图结构），已中止', executedNodeIds: [...visited] },
      };
    }

    return lastResult ?? { status: 'failure', output: { error: '流程未执行任何节点' } };
  }

  /**
   * 执行单个节点
   */
  async executeNode(
    node: FlowNodeDef,
    context: FlowExecutionContext,
    diceSource?: FlowDiceSource
  ): Promise<NodeExecutionResult> {
    switch (node.type) {
      case 'cast_start':
        return this.executeCastStartNode(node, context);
      case 'select_target':
        return this.executeSelectTargetNode(node, context);
      case 'saving_throw':
        return this.executeSavingThrowNode(node, context, diceSource);
      case 'attack_roll':
        return this.executeAttackRollNode(node, context, diceSource);
      case 'condition_branch':
        return this.executeConditionBranchNode(node, context);
      case 'apply_effect':
        return this.executeApplyEffectNode(node, context, diceSource);
      case 'scaled_effect':
        return this.executeScaledEffectNode(node, context, diceSource);
      case 'concentration_check':
        return this.executeConcentrationCheckNode(node, context, diceSource);
      case 'cast_end':
        return this.executeCastEndNode(node, context);
      case 'custom':
        return this.executeCustomNode(node, context);
      default:
        throw new Error(`未知的节点类型: ${node.type}`);
    }
  }

  /**
   * 执行智能施法开始节点
   */
  private async executeCastStartNode(
    node: FlowNodeDef,
    context: FlowExecutionContext
  ): Promise<NodeExecutionResult> {
    // 使用流程级别的 spellId，而不是节点级别
    const spellId = context.spellId;

    if (!spellId) {
      return {
        status: 'failure',
        output: { error: '流程未绑定法术' }
      };
    }

    const spell = spellStore.getById(spellId);
    if (!spell) {
      return {
        status: 'failure',
        output: { error: '法术不存在' }
      };
    }

    // 施法者身份：PC 参战者经 characterId 查角色卡；纯 NPC 参战者用最小桩（成分/施法时间检查降级通过）
    const casterCharacter = this.resolveCharacter(context.casterId, context);
    const casterCombatant = this.resolveCombatant(context.casterId, context);
    const caster: Character = casterCharacter ?? (casterCombatant
      ? {
          name: casterCombatant.name,
          canSpeak: casterCombatant.canSpeak !== false,
          canGesticulate: casterCombatant.canGesticulate !== false,
        } as unknown as Character
      : null as unknown as Character);
    if (!caster) {
      return {
        status: 'failure',
        output: { error: '施法者不存在' }
      };
    }

    const config = node.config as CastStartConfig;

    // 执行前置检查
    const casterPos = context.positions?.[context.casterId] ?? null;
    const checkReport = await this.executePreCastChecks(
      spell, caster, config, context.targets, context.positions, casterPos, casterCombatant,
    );

    // 如果检查失败，直接返回失败结果
    if (checkReport.overall === 'fail') {
      return {
        status: 'failure',
        output: {
          checkReport,
          error: '前置检查失败，法术无法施放'
        }
      };
    }

    // 检查通过，继续执行
    return {
      status: 'success',
      output: {
        spellId, // 从流程级别获取
        checkReport,
        spellSlotReserved: true,
        message: '前置检查通过，可以继续施法'
      }
    };
  }

  /**
   * 执行目标选择节点
   */
  private async executeSelectTargetNode(
    node: FlowNodeDef,
    context: FlowExecutionContext
  ): Promise<NodeExecutionResult> {
    const config = node.config;
    const mode = config?.mode || 'single';
    const maxCount = config?.maxCount || 1;

    // ── 区域模式：AoE 几何权威计算（群体效果锁定目标 / 区域效果产出法术区域格子）──
    if (mode === 'area') {
      return this.executeAreaTargetNode(node, context);
    }

    // 检查目标数量是否符合要求
    if (context.targets.length === 0) {
      return {
        status: 'failure',
        output: { error: '未选择目标' }
      };
    }

    if (mode === 'single' && context.targets.length > 1) {
      return {
        status: 'failure',
        output: { error: '单体目标模式下只能选择一个目标' }
      };
    }

    if (context.targets.length > maxCount) {
      return {
        status: 'failure',
        output: { error: `最多只能选择 ${maxCount} 个目标` }
      };
    }

    return {
      status: 'success',
      output: {
        mode,
        selectedTargets: context.targets,
        message: `已选择 ${context.targets.length} 个目标`
      }
    };
  }

  /**
   * 区域目标节点（select_target mode='area'）：范围施法的两类效应（语义显式区分）。
   * - 群体效果（group）：AoE 格子内所有存活参战者自动锁定 → 写回 context.targets，
   *   后续效果节点（豁免/攻击/伤害/状态）按多目标逐个结算。
   * - 区域效果（zone）：AoE 格子集作为「法术区域」输出，由 apply_effect zone 节点
   *   （zoneCellsFromArea）落地为沙盘地形区域；效果经由区域在回合内触发（zoneRules）。
   * - both：先锁定再落区域（油腻术类：施放即豁免 + 区域滞留）。
   * 几何单一事实源：computeAoeCells（与 UI 预览同源同参）；法术描述为形状规格唯一来源。
   * 群体锁定含施法者自身（火球术会炸到自己——规则如此）；死亡参战者排除；未放置跳过。
   */
  private executeAreaTargetNode(
    node: FlowNodeDef,
    context: FlowExecutionContext
  ): NodeExecutionResult {
    const config = node.config;
    const areaModeRaw = String(config?.areaMode ?? 'group');
    if (areaModeRaw !== 'group' && areaModeRaw !== 'zone' && areaModeRaw !== 'both') {
      return {
        status: 'failure',
        output: { error: `未知的区域效应类别「${areaModeRaw}」（可选 group/zone/both）` },
      };
    }
    const areaMode = areaModeRaw as 'group' | 'zone' | 'both';

    const area = this.computeAreaCells(context);
    if ('error' in area) {
      return { status: 'failure', output: { error: area.error } };
    }

    const output: Record<string, any> = {
      mode: 'area',
      areaMode,
      shape: area.spec.shape,
      shapeLabel: aoeShapeLabel(area.spec),
      method: context.area?.method ?? 'template',
      origin: context.area?.origin,
      direction: context.area?.direction,
      selfOriginated: context.area?.selfOriginated === true,
      areaCells: area.cells.map(c => `${c.col},${c.row}`),
      cellCount: area.cells.length,
      note: area.note,
    };

    // 群体锁定：范围内存活参战者写回 context.targets（后续效果节点按多目标结算）。
    // 锁定结果同时进 output，供宿主摘要与先攻表格展示。
    if (areaMode === 'group' || areaMode === 'both') {
      const locked = filterAoeTargets(area.result, Object.values(context.combatants ?? {}).map(c => ({
        id: c.id,
        pos: context.positions?.[c.id] ?? null,
      }))).filter(t => context.combatants?.[t.id]?.isDead !== true);
      const lockedIds = locked.map(t => t.id);
      context.targets = lockedIds;
      output.selectedTargets = lockedIds;
      output.lockedNames = lockedIds.map(id => context.combatants?.[id]?.name ?? id);
      output.message = lockedIds.length > 0
        ? `${aoeShapeLabel(area.spec)}覆盖 ${area.cells.length} 格，锁定 ${lockedIds.length} 名目标：${output.lockedNames.join('、')}`
        : `${aoeShapeLabel(area.spec)}覆盖 ${area.cells.length} 格，范围内没有存活参战者（法术仍将消耗资源）`;
    } else {
      if (area.cells.length === 0) {
        return { status: 'failure', output: { error: '施法范围未覆盖任何格子（可能越界），请重新选择施法点' } };
      }
      output.message = `区域效果：${aoeShapeLabel(area.spec)}覆盖 ${area.cells.length} 格`;
    }

    return { status: 'success', output };
  }

  /**
   * 从范围施法输入 + 法术描述计算 AoE 格子（select_target 区域模式与 zone 节点共用）。
   * computeAoeCells 为纯函数，两次调用（UI 预览 / 编译器执行）同参同果。
   */
  private computeAreaCells(
    context: FlowExecutionContext,
  ): { cells: GridPos[]; spec: AoeSpec; note: string; result: ReturnType<typeof computeAoeCells> } | { error: string } {
    const areaInput = context.area;
    if (!areaInput) {
      return { error: '范围施法缺少施法点数据（origin/direction），请在目标步骤选取施法范围' };
    }
    const spell = context.spellId ? spellStore.getById(context.spellId) : null;
    if (!spell) {
      return { error: '流程未绑定法术，无法解析范围形状' };
    }
    const spec = spellAoeSpec(spell);
    if (!spec) {
      return { error: `无法从法术《${spell.name}》描述解析范围形状（描述需写明形状与尺寸，如「半径20尺」「30尺锥状」）` };
    }
    const result = computeAoeCells({
      spec,
      origin: areaInput.origin,
      direction: areaInput.direction,
      selfOriginated: areaInput.selfOriginated,
      bounds: areaInput.bounds as GridBounds | undefined,
    }, areaInput.method ?? 'template');
    return { cells: result.cells, spec, note: result.note, result };
  }

  /**
   * 执行前置检查
   */
  private async executePreCastChecks(
    spell: Spell,
    caster: Character,
    config: CastStartConfig,
    targets: string[],
    positions?: FlowExecutionContext['positions'],
    casterPos?: { col: number; row: number } | null,
    casterCombatant?: Combatant | null,
  ): Promise<PreCastCheckReport> {
    const activeConditions = casterCombatant ? listActiveDefinitionIds(casterCombatant.id) : [];
    const componentSubject = casterCombatant ?? caster;
    const components = this.checkComponents(spell, componentSubject, activeConditions, caster);
    const range = this.checkRange(spell, config, targets, positions, casterPos);
    const time = this.checkTime(spell, config, caster);

    // 计算总体结果
    const checks = [components.available, range.inRange, time.available];
    const overall: CheckResult = checks.every(Boolean)
      ? 'pass'
      : checks.some(Boolean)
        ? 'partial'
        : 'fail';

    // 生成自动检查报告文本
    const autoChecks: string[] = [];

    // 添加成分检查（components 可能缺失：用户自定义/云端导入的法术不一定带该字段）
    if (config.autoChecks.components) {
      const componentChecks: string[] = [];
      if (spell.components?.verbal) {
        componentChecks.push(`施法者可言语: ${componentSubject.canSpeak !== false ? '是' : '否'}`);
      }
      if (spell.components?.somatic) {
        componentChecks.push(`施法者可做手势: ${components.somaticDetail?.canGesticulate !== false ? '是' : '否'}`);
      }
      if (spell.components?.material) {
        const md = (components as any).materialDetail;
        if (!md) componentChecks.push('材料组件: 已准备');
        else if (md.viaScroll) componentChecks.push('材料组件: 卷轴满足');
        else if (md.viaPouch) componentChecks.push('材料组件: 材料包替代');
        else if (md.viaFocus) componentChecks.push(`材料组件: 手持${md.focusLabel || '法器'}替代`);
        else if (md.satisfied) componentChecks.push('材料组件: 材料齐备');
        else componentChecks.push(`材料组件: 缺少 ${(md.missingNames || []).join('、')}`);
      }
      if (componentChecks.length > 0) {
        autoChecks.push(`成分检查: ${componentChecks.join(', ')}`);
      }
    }

    // 添加距离检查（真实沙盘距离：切比雪夫 × 5 尺；无位置数据时跳过并注明）
    if (config.autoChecks.range) {
      autoChecks.push(`距离检查: ${range.current}尺 ≤ 要求${range.required}尺 - ${range.inRange ? '通过' : '失败'}${range.assumed ? '（无位置数据，跳过校验）' : ''}`);
    }

    // 添加时间检查
    if (config.autoChecks.time) {
      const required = (config.overrideTime ?? spell.castingTime) || '1 action';
      const available = this.isCastingTimeAvailable(required, caster);
      autoChecks.push(`时间检查: ${required} - ${available ? '可用' : '不可用'}`);
    }

    return {
      components,
      range,
      time,
      overall,
      autoChecks
    };
  }

  /**
   * 检查法术成分
   */
  private checkComponents(
    spell: Spell,
    combatant: any,
    activeConditions: string[],
    character?: Character | null,
  ) {
    const required: string[] = [];
    if (spell.components?.verbal)   required.push('V');
    if (spell.components?.somatic)  required.push('S');
    if (spell.components?.material) required.push('M');

    const missing: string[] = [];

    // V 检查（已有）
    if (spell.components?.verbal && combatant.canSpeak === false) {
      missing.push('V');
    }

    // S 检查（新增）
    let somaticDetail: any;
    if (spell.components?.somatic) {
      const derived = deriveCanGesticulate(combatant, activeConditions);

      // DM 手动覆盖优先：若 canGesticulate 被显式设为 false，则强制不可用
      const finalCanGesticulate = combatant.canGesticulate === false ? false : derived;

      if (!finalCanGesticulate) {
        missing.push('S');
      }

      // 收集详情
      const blocking = activeConditions.filter(c =>
        SOMATIC_BLOCKING_CONDITIONS.has(c as SomaticBlockingCondition)
      );
      somaticDetail = {
        canGesticulate: finalCanGesticulate,
        blockingConditions: combatant.isIncapacitated
          ? ['incapacitated', ...blocking]
          : blocking,
        manualOverride: combatant.canGesticulate === false && derived === true,
      };
    }

    // M 检查：PC 有角色卡背包装备时按材料机制评估（材料/材料包/卷轴），
    // NPC 桩无装备数据时降级通过（战斗门禁由施法弹窗的战斗背包评估兜底）
    let materialDetail: any;
    if (spell.components?.material) {
      const equipment = Array.isArray((combatant as any)?.equipment)
        ? ((combatant as any).equipment as import('@/types/character').Equipment[])
        : null;
      if (equipment) {
        // 仅作信息展示，不加入 missing：材料门禁以施法弹窗的战斗背包评估为准
        // （编译器拿到的是角色源背包，不含战斗中拾取/消耗）
        const evalResult = evaluateSpellMaterials(spell, equipment, {
          character,
          heldIds: getHeldEquipmentIds(combatant),
        });
        materialDetail = {
          satisfied: evalResult.satisfied,
          viaPouch: evalResult.viaPouch,
          viaFocus: evalResult.viaFocus,
          focusLabel: evalResult.focusLabel,
          viaScroll: evalResult.viaScroll,
          missingNames: evalResult.missing.map(m => m.name),
        };
      }
    }

    return {
      required,
      available: missing.length === 0,
      missing: missing.length > 0 ? missing : undefined,
      somaticDetail,
      materialDetail,
    };
  }

  /**
   * 检查施法距离
   * Phase 2：施法者与目标均有沙盘位置时按切比雪夫距离（×5 尺/格）真实校验，
   * 目标取所有可定位目标中最近者；任一方无位置数据时跳过校验（inRange=true + assumed 标记），保持旧行为兼容。
   */
  private checkRange(
    spell: Spell,
    config: CastStartConfig,
    targets: string[],
    positions?: FlowExecutionContext['positions'],
    casterPos?: { col: number; row: number } | null,
  ) {
    // 解析法术射程字符串中的数字（如 "60尺" → 60，"120尺" → 120），特殊射程回退默认 30
    const spellRange = typeof spell.range === 'string'
      ? parseInt(spell.range.replace(/\D/g, ''), 10)
      : NaN;
    const required = config.overrideRange ?? (Number.isFinite(spellRange) ? spellRange : 30);

    if (casterPos && positions && targets.length > 0) {
      let nearest = Infinity;
      for (const targetId of targets) {
        const pos = positions[targetId];
        if (!pos) continue;
        const cells = Math.max(Math.abs(casterPos.col - pos.col), Math.abs(casterPos.row - pos.row));
        nearest = Math.min(nearest, cells * 5);
      }
      if (Number.isFinite(nearest)) {
        return { required, current: nearest, inRange: nearest <= required, assumed: false };
      }
    }

    return { required, current: 0, inRange: true, assumed: true };
  }

  /**
   * 检查施法时间
   */
  private checkTime(spell: Spell, config: CastStartConfig, caster: Character) {
    const required = (config.overrideTime ?? spell.castingTime) || '1 action';

    // 检查施法时间是否可用
    const available = this.isCastingTimeAvailable(required, caster);

    return {
      required,
      available
    };
  }

  /**
   * 检查是否有组件
   */
  private hasComponent(caster: any, component: string): boolean {
    switch (component) {
      case 'verbal':
        return caster.canSpeak !== false;
      case 'somatic':
        return caster.canGesticulate !== false;
      case 'material':
        return true; // 简化处理
      default:
        return true;
    }
  }

  /**
   * 检查施法时间是否可用
   */
  private isCastingTimeAvailable(castingTime: string, caster: Character): boolean {
    // 简化处理：假设总是可用
    // 实际实现中需要检查动作点数
    return true;
  }

  /**
   * 执行豁免检定节点
   * Phase 2 修复：属性调整值从 AbilityScore.score 重算（旧代码对象直接减法得 NaN，判定恒失败）；
   * 熟练加值走 characterStore.getSaveBonus（PC 标准豁免）；节点状态反映多目标结果（全成/全败/混合）。
   */
  /**
   * 施法者法术豁免 DC：角色卡优先，纯 NPC 参战者用模板天生施法 DC，启发式兜底。
   * 返回 null 表示无法确定（缺角色卡且缺参战者）。
   */
  private resolveCasterSaveDC(context: FlowExecutionContext): number | null {
    const casterCharacter = this.resolveCharacter(context.casterId, context);
    const casterDc = casterCharacter ? characterStore.getSpellSaveDC(casterCharacter) : null;
    if (casterDc !== null) return casterDc;
    const casterCombatant = this.resolveCombatant(context.casterId, context);
    if (!casterCombatant) return null;
    const sc = casterCombatant.spellcasting;
    if (sc && typeof sc.dc === 'number') return sc.dc;
    const pb = typeof casterCombatant.proficiencyBonus === 'number' ? casterCombatant.proficiencyBonus : 2;
    return 8 + pb + combatantCastingModifier(casterCombatant);
  }

  private async executeSavingThrowNode(
    node: FlowNodeDef,
    context: FlowExecutionContext,
    diceSource?: FlowDiceSource
  ): Promise<NodeExecutionResult> {
    const config = node.config as SavingThrowConfig;
    const ability = config?.ability || 'dexterity';

    // DC 语义：留空 = 施法者法术豁免 DC（8 + 施法属性调整值 + 熟练）；显式数字 = 固定 DC（非法数字回落 10）
    // 施法者无角色卡（纯 NPC 参战者）时启发式：8 + 熟练加值 + 精神三维最大调整值
    let dc: number;
    const rawDc = config?.dc?.toString().trim() ?? '';
    if (rawDc === '') {
      const resolved = this.resolveCasterSaveDC(context);
      if (resolved === null) {
        return {
          status: 'failure',
          output: { error: 'DC 未配置且施法者无法术豁免 DC' },
        };
      }
      dc = resolved;
    } else {
      dc = parseInt(rawDc, 10);
      if (isNaN(dc)) dc = 10;
    }

    const results: any[] = [];

    for (const targetId of context.targets) {
      const targetCombatant = this.resolveCombatant(targetId, context);
      const targetCharacter = this.resolveCharacter(targetId, context);
      if (!targetCombatant && !targetCharacter) {
        results.push({
          targetId,
          success: false,
          error: '目标不存在'
        });
        continue;
      }

      // 豁免加值：纯 NPC 参战者走参战者字段；PC（有角色卡）走角色卡熟练豁免；数据缺失时回退属性调整值
      let saveBonus: number;
      if (targetCharacter) {
        try {
          saveBonus = characterStore.getSaveBonus(targetCharacter, ability as AbilityKey);
        } catch {
          saveBonus = abilityModifier(targetCharacter, ability);
        }
      } else {
        saveBonus = this.npcSaveBonus(targetCombatant, ability as AbilityKey);
      }
      const targetName = targetCombatant?.name ?? targetCharacter?.name ?? targetId;
      const abilityScore = targetCharacter
        ? targetCharacter.abilities?.[ability as AbilityKey]?.score
        : (targetCombatant as unknown as Record<string, unknown>)[ability];

      // 标准条件自动失败：闭包汇总（麻痹/石化/震慑/昏迷 → 力量&敏捷），
      // 另兼容仅设 isUnconscious 未挂状态实例的旧数据
      const autoFailAbilities = deriveAutoFailSaveAbilities(
        globalStatusManager.getActiveConditionClosure(targetId, 'combat'),
      );
      const autoFail = autoFailAbilities.has(ability as ConditionAbility)
        || (!!targetCombatant?.isUnconscious && (ability === 'strength' || ability === 'dexterity'));
      if (autoFail) {
        results.push({
          targetId,
          targetName,
          ability,
          abilityScore,
          saveBonus,
          modifierTotal: 0,
          dc,
          d20Roll: 0,
          total: 0,
          success: false,
          autoFail: true,
        });
        continue;
      }

      // 现场投骰：骰源注入时先询问手动值（附 DC 上下文供输入界面显示），null 回落自动掷
      const d20Roll = await this.rollCheckD20(
        { purpose: 'save', targetId, targetName, ability, dc },
        diceSource,
      );
      // 检定奖惩（如灾祸术 -1d4）：钩子返回奖惩总值（惩罚为负），随后计入检定总和
      const modifierTotal = context.modifierResolver
        ? await context.modifierResolver('saving_throw', targetId)
        : 0;
      const total = d20Roll + saveBonus + modifierTotal;
      const success = total >= dc;

      results.push({
        targetId,
        targetName,
        ability,
        abilityScore,
        saveBonus,
        modifierTotal,
        dc,
        d20Roll,
        total,
        success
      });
    }

    const valid = results.filter(r => !r.error);
    const successCount = valid.filter(r => r.success).length;
    const status: NodeExecutionResult['status'] =
      valid.length === 0 ? 'failure'
      : successCount === valid.length ? 'success'
      : successCount === 0 ? 'failure'
      : 'partial';

    return {
      status,
      output: {
        results,
        dc,
        ability,
        message: `豁免检定完成，${successCount}/${valid.length} 个目标成功`
      }
    };
  }

  /**
   * 执行法术攻击节点
   * Phase 2 修复：攻击加值走 characterStore.getSpellAttackBonus（旧硬编码 5）；
   * 目标 AC 优先读 target.armorClass（旧硬编码 15）；自然 20 必中 / 自然 1 必失。
   */
  private async executeAttackRollNode(
    node: FlowNodeDef,
    context: FlowExecutionContext,
    diceSource?: FlowDiceSource
  ): Promise<NodeExecutionResult> {
    // 施法者攻击加值：有角色卡走 getSpellAttackBonus；纯 NPC 参战者优先读模板解析出的
    // 天生施法 attackBonus（如「法术攻击命中+4」），缺失时启发式 = 熟练加值 + 精神三维最大调整值
    const casterCharacter = this.resolveCharacter(context.casterId, context);
    let spellAttackBonus: number;
    if (casterCharacter) {
      spellAttackBonus = characterStore.getSpellAttackBonus(casterCharacter) ?? 0;
    } else {
      const casterCombatant = this.resolveCombatant(context.casterId, context);
      if (!casterCombatant) {
        return {
          status: 'failure',
          output: { error: '施法者不存在' }
        };
      }
      const sc = casterCombatant.spellcasting;
      if (sc && typeof sc.attackBonus === 'number') {
        spellAttackBonus = sc.attackBonus;
      } else {
        const pb = typeof casterCombatant.proficiencyBonus === 'number' ? casterCombatant.proficiencyBonus : 2;
        spellAttackBonus = pb + combatantCastingModifier(casterCombatant);
      }
    }

    // 攻击段数（多段射线）：基准段数 + 可选的环位/等级增长
    const cfg = node.config ?? {};
    const baseSeg = Number(cfg.segments);
    let segments = Number.isFinite(baseSeg) && baseSeg >= 1 ? Math.floor(baseSeg) : 1;
    const segScale = String(cfg.segmentScale ?? 'none');
    if (segScale === 'spell_level') {
      const spell = context.spellId ? spellStore.getById(context.spellId) : null;
      const baseLevel = Number(cfg.segmentBaseLevel);
      const per = Number(cfg.segmentPerLevel);
      const slot = context.castSlotLevel ?? spell?.level ?? baseLevel;
      const baseLv = Number.isFinite(baseLevel) ? baseLevel : 1;
      const extra = Math.max(0, Math.floor((Number.isFinite(slot) ? slot : baseLv) - baseLv));
      segments += extra * (Number.isFinite(per) ? per : 1);
    } else if (segScale === 'caster_level') {
      const caster = this.resolveCharacter(context.casterId, context);
      const level = caster?.level ?? 0;
      const tiers = String(cfg.segmentCasterTiers ?? '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
        .map(s => { const m = s.match(/^(\d+)\s*:\s*(\d+)$/); return m ? { level: Number(m[1]), segments: Number(m[2]) } : null; })
        .filter((t): t is { level: number; segments: number } => !!t)
        .sort((a, b) => a.level - b.level);
      for (const t of tiers) if (level >= t.level) segments = t.segments;
    }
    segments = Math.max(1, Math.floor(segments));

    const results: any[] = [];
    const hitsMap: Record<string, number> = {};

    for (const targetId of context.targets) {
      const targetCombatant = this.resolveCombatant(targetId, context);
      const targetCharacter = this.resolveCharacter(targetId, context);
      if (!targetCombatant && !targetCharacter) {
        results.push({
          targetId,
          hit: false,
          error: '目标不存在'
        });
        continue;
      }

      // 目标 AC：参战者 ac 优先（战斗背包不参与重算，弹窗侧已传入计算后的值时可在此覆盖），
      // 角色卡 armorClass 兜底，均无按 15 估算
      const targetAC = typeof targetCombatant?.ac === 'number'
        ? targetCombatant.ac
        : typeof (targetCharacter as unknown as { armorClass?: number } | null)?.armorClass === 'number'
          ? (targetCharacter as unknown as { armorClass: number }).armorClass
          : 15;
      const targetName = targetCombatant?.name ?? targetCharacter?.name ?? targetId;
      // 检定奖惩：法术攻击的掷骰方是施法者（奖惩挂施法者身上），惩罚计入攻击总和。
      // 多段射线共用一次奖惩计算（避免逐段重复消费次数型奖惩）。
      const modifierTotal = context.modifierResolver
        ? await context.modifierResolver('spell_attack', context.casterId)
        : 0;

      const segmentRolls: any[] = [];
      let hitCount = 0;
      for (let seg = 0; seg < segments; seg++) {
        // 现场投骰：骰源注入时先询问手动值（附 AC 上下文），null 回落自动掷
        const d20Roll = await this.rollCheckD20(
          {
            purpose: 'attack',
            targetId,
            targetName,
            ac: targetAC,
            ...(segments > 1 ? { label: `第 ${seg + 1}/${segments} 段攻击` } : {}),
          },
          diceSource,
        );
        const attackTotal = d20Roll + spellAttackBonus + modifierTotal;
        // D&D 5e：自然 20 必中，自然 1 必失
        const hit = d20Roll === 20 ? true : d20Roll === 1 ? false : attackTotal >= targetAC;
        if (hit) hitCount++;
        segmentRolls.push({
          index: seg + 1,
          d20Roll,
          attackBonus: spellAttackBonus,
          modifierTotal,
          attackTotal,
          targetAC,
          isNatural20: d20Roll === 20,
          isNatural1: d20Roll === 1,
          hit,
        });
      }

      hitsMap[targetId] = hitCount;
      const entry: any = {
        targetId,
        targetName,
        segments,
        hitCount,
        hits: segmentRolls,
      };
      // 单段保持旧字段（d20Roll/attackTotal/hit… 平铺），多段额外带 hits[] 明细
      if (segments === 1) Object.assign(entry, segmentRolls[0]);
      entry.hit = hitCount > 0;
      results.push(entry);
    }

    context.segmentHits = hitsMap;

    const valid = results.filter(r => !r.error);
    const totalHits = valid.reduce((sum, r) => sum + r.hitCount, 0);
    const totalSegments = valid.length * segments;
    const fullTargets = valid.filter(r => r.hitCount === segments).length;
    const anyHitTargets = valid.filter(r => r.hitCount > 0).length;
    const status: NodeExecutionResult['status'] =
      valid.length === 0 ? 'failure'
      : fullTargets === valid.length ? 'success'
      : anyHitTargets === 0 ? 'failure'
      : 'partial';

    return {
      status,
      output: {
        segments,
        results,
        message: segments > 1
          ? `攻击检定完成，共 ${totalHits}/${totalSegments} 段命中`
          : `攻击检定完成，${totalHits}/${valid.length} 个目标被击中`
      }
    };
  }

  /**
   * 执行条件分支节点
   * Phase 2 修复：裸 eval 换成白名单表达式求值器（flowExpression.ts），
   * 作用域注入 state / results / spell / caster / targets / prev。
   */
  private async executeConditionBranchNode(
    node: FlowNodeDef,
    context: FlowExecutionContext
  ): Promise<NodeExecutionResult> {
    const config = node.config;
    const condition = config?.condition || 'true';

    // 作用域：stateSnapshot 只读暴露；results 已是 Map，摊平成对象便于表达式引用
    const resultsObj: Record<string, any> = {};
    context.results.forEach((v, k) => { resultsObj[k] = v; });

    const scope: Record<string, unknown> = {
      state: context.stateSnapshot ?? {},
      results: resultsObj,
      spell: context.spellId ? spellStore.getById(context.spellId) : null,
      caster: this.resolveCharacter(context.casterId, context) ?? this.resolveCombatant(context.casterId, context),
      targets: context.targets,
      prev: resultsObj.results ?? null,
    };

    try {
      const conditionResult = evaluateExpression(condition, scope);

      return {
        status: 'success',
        output: {
          condition,
          result: conditionResult,
          message: `条件分支: ${condition} = ${conditionResult}`
        }
      };
    } catch (error) {
      return {
        status: 'failure',
        output: {
          error: `条件表达式错误: ${error}`
        }
      };
    }
  }

  /**
   * 执行效果应用节点
   * Phase 2 修复：骰式完整解析（NdM+K 全骰投掷，旧代码 8d6 只掷一颗）；
   * 同一次执行内所有目标共用一次伤害掷骰（5e 标准：伤害掷一次应用于全部目标）。
   */
  private async executeApplyEffectNode(
    node: FlowNodeDef,
    context: FlowExecutionContext,
    diceSource?: FlowDiceSource
  ): Promise<NodeExecutionResult> {
    const config = node.config;
    const effectType = config?.effectType || 'damage';
    const value = config?.value || '0';
    const damageType = config?.damageType || '';
    const halfDamageOnSave = config?.halfDamageOnSave === true;

    // 召唤（魔邓肯忠犬/之剑、conjure 系列 等）：编译器不落库，产出待落地规格 SummonPlan，
    // 由 CombatSession.onFlowResolved 调 summonLifecycle.instantiateSummons 统一造兵+落位+重排。
    // 落位锚点恒为施法者（targetId=casterId），召唤物数量/时长/专注/控制方/阵营全走节点参数。
    if (effectType === 'summon') {
      const templateId = String(config?.summonTemplateId ?? '').trim() || undefined;
      let statBlock: Record<string, unknown> | undefined;
      if (typeof config?.summonStatBlock === 'string' && config.summonStatBlock.trim()) {
        try {
          const parsed = JSON.parse(config.summonStatBlock);
          if (parsed && typeof parsed === 'object') statBlock = parsed as Record<string, unknown>;
        } catch {
          return { status: 'failure', output: { error: '内联 statblock 不是合法 JSON' } };
        }
      } else if (config?.summonStatBlock && typeof config.summonStatBlock === 'object') {
        statBlock = config.summonStatBlock as Record<string, unknown>;
      }
      if (!templateId && !statBlock) {
        return {
          status: 'failure',
          output: { error: '召唤缺少模板或内联 statblock' },
        };
      }
      const count = Math.max(1, Math.floor(Number(config?.summonCount ?? 1)) || 1);
      const durationRounds = Math.max(0, Math.floor(Number(config?.summonDuration ?? 0)) || 0);
      const controllerRaw = String(config?.summonController ?? '');
      const controller = controllerRaw === 'player' || controllerRaw === 'dm' ? controllerRaw : undefined;
      const factionRaw = String(config?.summonFaction ?? '');
      const faction =
        factionRaw === 'ally' || factionRaw === 'enemy' || factionRaw === 'neutral' ? factionRaw : undefined;
      const placement = String(config?.summonPlacement ?? 'near_caster') === 'choose' ? 'choose' : 'near_caster';
      const disposalRaw = String(config?.summonDisposal ?? '');
      const disposal = disposalRaw === 'corpse' || disposalRaw === 'vanish' ? disposalRaw : undefined;
      const plan: SummonPlan = {
        templateId,
        statBlock,
        count,
        durationRounds,
        concentration: config?.summonConcentration === true || config?.summonConcentration === 'true',
        controller,
        faction,
        placement,
        disposal,
        spellId: context.spellId,
      };
      const anchorId = context.casterId;
      const caster = this.resolveCombatant(anchorId, context);
      const casterChar = this.resolveCharacter(anchorId, context);
      const currentHp = caster
        ? (typeof caster.currentHp === 'number' ? caster.currentHp : (caster.maxHp ?? 0))
        : (casterChar?.currentHp ?? 0);
      const results = [{
        targetId: anchorId,
        targetName: caster?.name ?? casterChar?.name,
        success: true,
        effectApplied: true,
        effectType: 'summon',
        summon: plan,
        effectValue: 0,
        finalValue: 0,
        oldHp: currentHp,
        newHp: currentHp,
        tempAbsorbed: 0,
        notes: [] as string[],
        message: `召唤 ${count} 只（${templateId ?? (statBlock as Record<string, unknown> | undefined)?.name ?? '自定义'}）`,
      }];
      return {
        status: 'success',
        output: {
          effectType,
          value: '0',
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `召唤完成，共 ${count} 只`,
        },
      };
    }

    // 检定奖惩（祝福术/灾祸术 等）：与状态附加同款「编译器不落库」原则。
    // 产出待落地记录（statusId 固定 check_modifier + 实例级 effects），由 CombatSession.onFlowResolved
    // 统一落地：uses>0 → 写 combatant.pendingCheckModifiers（次数型）；
    //            uses=0 → globalStatusManager.applyEffect（状态型，随专注/回合过期）。
    // 新增奖惩类法术只需配节点参数（方向/骰式/范围/强制/次数），引擎与状态库零改动。
    if (effectType === 'check_modifier') {
      const MODIFIER_STATUS_ID = 'check_modifier';
      const modeRaw = String(config?.modifierMode ?? 'bonus');
      if (modeRaw !== 'bonus' && modeRaw !== 'penalty') {
        return {
          status: 'failure',
          output: { error: `未知的奖惩方向「${modeRaw}」（可选 bonus/penalty）` },
        };
      }
      const modifierMode = modeRaw as CheckModifierMode;
      let diceSpec: CheckModifierDice = { count: 0, sides: 0, flatBonus: 0 };
      const diceExpr = String(config?.modifierDice ?? '').trim();
      if (diceExpr) {
        try {
          const parsed = parseDice(diceExpr);
          diceSpec = {
            count: Math.max(0, parsed.count),
            sides: Math.max(0, parsed.sides),
            flatBonus: parsed.bonus || 0,
          };
          // parseDice 对无法识别的表达式不抛错而是回落 {count:1,sides:0}，
          // 这里必须显式判定「有骰数却无面数」为非法，否则会签出永远掷 0 的奖惩
          if (diceSpec.count > 0 && diceSpec.sides <= 0) {
            return {
              status: 'failure',
              output: { error: `奖惩骰式「${diceExpr}」无法解析` },
            };
          }
        } catch {
          return {
            status: 'failure',
            output: { error: `奖惩骰式「${diceExpr}」无法解析` },
          };
        }
      }
      const flatBonus = Number(config?.modifierFlat ?? 0);
      if (Number.isFinite(flatBonus) && flatBonus !== 0) {
        diceSpec = { ...diceSpec, flatBonus: (diceSpec.flatBonus ?? 0) + flatBonus };
      }
      if (diceSpec.count <= 0 && diceSpec.sides <= 0 && Math.abs(diceSpec.flatBonus ?? 0) <= 0) {
        return {
          status: 'failure',
          output: { error: '检定奖惩缺少骰式或固定值（至少配置其一）' },
        };
      }
      const sceneRaw = String(config?.modifierScene ?? 'any');
      const ALLOWED_SCENES = new Set([
        'any', 'attack', 'check', 'attack_melee', 'attack_ranged', 'attack_thrown',
        'spell_attack', 'ability_check', 'skill_check', 'saving_throw',
      ]);
      if (!ALLOWED_SCENES.has(sceneRaw)) {
        return {
          status: 'failure',
          output: { error: `未知的适用范围「${sceneRaw}」` },
        };
      }
      const scene = sceneRaw as CheckScene | CheckSceneGroup | 'any';
      const forcedRaw = config?.modifierForced;
      // 兼容布尔与字符串两种写法（表单 select 存字符串）
      const forced = modifierMode === 'penalty'
        ? true
        : !(forcedRaw === false || forcedRaw === 'false' || forcedRaw === '0');
      const uses = Math.max(0, Math.floor(Number(config?.modifierUses ?? 0)) || 0);

      // 状态型沿用状态附加的持续时间语义（rounds / untilCasterTurn）
      const durationTypeRaw = String(config?.durationType ?? 'rounds');
      const untilCasterTurn = durationTypeRaw === 'untilCasterTurn';
      const turnCount = Math.max(1, Math.floor(Number(config?.durationTurns ?? 1)) || 1);
      const durationRounds = Math.max(0, Math.floor(Number(config?.durationRounds ?? 0)) || 0);

      const effect: Effect = {
        id: `flow.check_modifier.${modifierMode}`,
        type: 'check_modifier',
        target: 'self',
        config: {
          mode: modifierMode,
          dice: diceSpec,
          scene,
          forced,
        },
        description: `检定${modifierMode === 'penalty' ? '惩罚' : '奖励'} ${formatModifierDice(diceSpec)}`,
      };
      const definition = statusLibrary.get(MODIFIER_STATUS_ID);
      if (!definition) {
        return {
          status: 'failure',
          output: { error: '状态库缺少检定奖惩状态（check_modifier），请检查 statusLibrary' },
        };
      }
      const results = context.targets.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        const currentHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        return {
          targetId,
          success: true,
          effectApplied: true,
          effectType: 'check_modifier',
          statusId: MODIFIER_STATUS_ID,
          statusName: definition.name,
          statusEffects: [effect],
          durationRounds,
          ...(untilCasterTurn ? { untilNextTurn: true, turnCount } : {}),
          modifierUses: uses,
          effectValue: 0,
          finalValue: 0,
          oldHp: currentHp,
          newHp: currentHp,
          tempAbsorbed: 0,
          notes: [] as string[],
          message: effect.description ?? `附加检定奖惩：${definition.name}`,
        };
      });
      return {
        status: 'success',
        output: {
          effectType,
          statusId: MODIFIER_STATUS_ID,
          statusName: definition.name,
          modifierMode,
          modifierUses: uses,
          value: '0',
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `检定奖惩附加完成，${results.filter(r => r.success).length}个目标受影响`,
        },
      };
    }

    // 优劣势（妖火、克敌先机、真知术 等）：与 check_modifier 同款「编译器不落库」原则。
    // 产出待落地记录（statusId 固定 advantage + 实例级 effects），由 CombatSession.onFlowResolved
    // 统一落地：globalStatusManager.applyEffect（状态型，随专注/回合过期）。
    // 方向/场景/属性限制全部走节点参数，advantageRules 引擎与状态库零改动。
    if (effectType === 'advantage') {
      const ADVANTAGE_STATUS_ID = GENERIC_ADVANTAGE_STATUS_ID;
      const modeRaw = String(config?.advantageMode ?? 'advantage');
      if (modeRaw !== 'advantage' && modeRaw !== 'disadvantage') {
        return {
          status: 'failure',
          output: { error: `未知的优劣势方向「${modeRaw}」（可选 advantage/disadvantage）` },
        };
      }
      const advMode = modeRaw as 'advantage' | 'disadvantage';
      const sceneRaw = String(config?.advantageScene ?? 'any');
      const ALLOWED_SCENES = new Set([
        'any', 'attack', 'check', 'attack_melee', 'attack_ranged', 'attack_thrown',
        'spell_attack', 'ability_check', 'skill_check', 'saving_throw',
      ]);
      if (!ALLOWED_SCENES.has(sceneRaw)) {
        return {
          status: 'failure',
          output: { error: `未知的优劣势适用范围「${sceneRaw}」` },
        };
      }
      const scene = sceneRaw as CheckScene | CheckSceneGroup | 'any';
      const abilityRaw = String(config?.advantageAbility ?? '');
      const ability = ABILITY_KEYS.includes(abilityRaw as AbilityKey) ? abilityRaw as AbilityKey : undefined;
      const appliesToRaw = String(config?.advantageAppliesTo ?? 'self');
      if (appliesToRaw !== 'self' && appliesToRaw !== 'incoming') {
        return {
          status: 'failure',
          output: { error: `未知的优劣势作用方向「${appliesToRaw}」（可选 self/incoming）` },
        };
      }

      // 状态型沿用状态附加的持续时间语义（rounds / untilCasterTurn）
      const durationTypeRaw = String(config?.durationType ?? 'rounds');
      if (durationTypeRaw !== 'rounds' && durationTypeRaw !== 'untilCasterTurn') {
        return {
          status: 'failure',
          output: { error: `未知的持续时间类型「${durationTypeRaw}」（可选 rounds/untilCasterTurn）` },
        };
      }
      const untilCasterTurn = durationTypeRaw === 'untilCasterTurn';
      const turnCount = Math.max(1, Math.floor(Number(config?.durationTurns ?? 1)) || 1);
      const durationRounds = Math.max(0, Math.floor(Number(config?.durationRounds ?? 0)) || 0);

      const effect: Effect = {
        id: `flow.advantage.${advMode}.${scene}${ability ? `.${ability}` : ''}`,
        type: 'advantage',
        target: 'self',
        config: {
          mode: advMode,
          scene,
          appliesTo: appliesToRaw,
          ...(ability ? { ability } : {}),
        },
        description: buildAdvantageDescription(advMode, scene, ability),
      };
      const definition = statusLibrary.get(ADVANTAGE_STATUS_ID);
      if (!definition) {
        return {
          status: 'failure',
          output: { error: '状态库缺少通用优劣势状态（advantage），请检查 statusLibrary' },
        };
      }
      const results = context.targets.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        const currentHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        return {
          targetId,
          success: true,
          effectApplied: true,
          effectType: 'advantage',
          statusId: ADVANTAGE_STATUS_ID,
          statusName: definition.name,
          statusEffects: [effect],
          durationRounds,
          ...(untilCasterTurn ? { untilNextTurn: true, turnCount } : {}),
          advantageMode: advMode,
          effectValue: 0,
          finalValue: 0,
          oldHp: currentHp,
          newHp: currentHp,
          tempAbsorbed: 0,
          notes: [] as string[],
          message: effect.description ?? `附加优劣势：${definition.name}`,
        };
      });
      return {
        status: 'success',
        output: {
          effectType,
          statusId: ADVANTAGE_STATUS_ID,
          statusName: definition.name,
          advantageMode: advMode,
          value: '0',
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `优劣势附加完成，${results.filter(r => r.success).length}个目标受影响`,
        },
      };
    }

    // 武器增益（神恩/猎人印记/魔化武器 等）：与 check_modifier 同款「编译器不落库」原则。
    // 产出待落地记录（statusId 固定 weapon_buff + 实例级 effects），由 CombatSession.onFlowResolved
    // 统一落地 globalStatusManager.applyEffect（随专注/回合过期）。攻击加值与附加伤害骰
    // 由 data/weaponBuffRules.ts 在命中检定/伤害结算时只读派生——新增武器增益类法术只需配节点参数。
    if (effectType === 'weapon_buff') {
      const WEAPON_BUFF_STATUS_ID = 'weapon_buff';
      const definition = statusLibrary.get(WEAPON_BUFF_STATUS_ID);
      if (!definition) {
        return {
          status: 'failure',
          output: { error: '状态库缺少武器增益状态（weapon_buff），请检查 statusLibrary' },
        };
      }
      const attackBonus = Number(config?.weaponAttackBonus ?? 0);
      const flatDamage = Number(config?.weaponFlatDamage ?? 0);
      const extraDiceExpr = String(config?.weaponExtraDice ?? '').trim();
      const extraDamageType = String(config?.weaponDamageType ?? '').trim();
      // 升环附加骰（斩击子族）：weaponExtraDicePerLevel + weaponSpellBaseLevel，
      // 每高 1 环追加该骰式的骰数（如 1d6），按施法环级固化到 extraDice。
      const perLevelExpr = String(config?.weaponExtraDicePerLevel ?? '').trim();
      const spellBaseLevel = Math.max(0, Math.floor(Number(config?.weaponSpellBaseLevel ?? 0)) || 0);
      let effectiveExtraDiceExpr = extraDiceExpr;
      if (extraDiceExpr && perLevelExpr) {
        const castSlot = context.castSlotLevel ?? spellBaseLevel;
        const steps = castSlot > spellBaseLevel ? castSlot - spellBaseLevel : 0;
        if (steps > 0) {
          let base, per;
          try {
            base = parseDice(extraDiceExpr);
            per = parseDice(perLevelExpr);
          } catch {
            return { status: 'failure', output: { error: `武器增益升环骰式「${extraDiceExpr}/${perLevelExpr}」无法解析` } };
          }
          if (base.count <= 0 || base.sides <= 0 || per.count <= 0 || per.sides <= 0) {
            return { status: 'failure', output: { error: '武器增益升环骰式无效（需形如 1d6）' } };
          }
          const sides = per.sides;
          const newCount = base.count + steps * per.count;
          effectiveExtraDiceExpr = `${newCount}d${sides}${base.bonus ? `+${base.bonus}` : ''}`;
        }
      }
      let extraDice: { dice: string; damageType: string } | undefined;
      if (effectiveExtraDiceExpr) {
        let parsedExtra;
        try {
          parsedExtra = parseDice(effectiveExtraDiceExpr);
        } catch {
          return { status: 'failure', output: { error: `武器增益伤害骰「${effectiveExtraDiceExpr}」无法解析` } };
        }
        if (parsedExtra.count <= 0 || parsedExtra.sides <= 0) {
          return { status: 'failure', output: { error: `武器增益伤害骰「${effectiveExtraDiceExpr}」无效（需形如 1d6）` } };
        }
        extraDice = { dice: effectiveExtraDiceExpr, damageType: extraDamageType };
      }
      // 命中触发豁免（斩击子族）：能力中文名 + 施法者法术豁免 DC 固化；失败状态经状态库取显示名。
      const saveAbilityRaw = String(config?.weaponSaveAbility ?? '').trim();
      const ABILITY_LABEL: Record<string, string> = {
        strength: '力量', dexterity: '敏捷', constitution: '体质',
        intelligence: '智力', wisdom: '感知', charisma: '魅力',
      };
      let save: WeaponBuffEffectConfig['save'] | undefined;
      if (saveAbilityRaw) {
        if (!(saveAbilityRaw in ABILITY_LABEL)) {
          return { status: 'failure', output: { error: `未知的武器增益豁免属性「${saveAbilityRaw}」` } };
        }
        const dc = this.resolveCasterSaveDC(context);
        if (dc === null) {
          return { status: 'failure', output: { error: '武器增益豁免 DC 未配置且施法者无法术豁免 DC' } };
        }
        const failStatusRaw = String(config?.weaponSaveFailStatus ?? '').trim();
        const failStatus = failStatusRaw || undefined;
        const failLabel = failStatus
          ? (statusLibrary.get(failStatus)?.name ?? failStatus)
          : (String(config?.weaponSaveFailLabel ?? '').trim() || '副作用');
        const saveDurationRounds = Math.max(0, Math.floor(Number(config?.weaponSaveDuration ?? 0)) || 0);
        const saveTodo = String(config?.weaponSaveTodo ?? '').trim() || undefined;
        save = {
          abilityLabel: ABILITY_LABEL[saveAbilityRaw],
          dc,
          ...(failStatus ? { failStatus } : {}),
          failLabel,
          ...(saveDurationRounds > 0 ? { durationRounds: saveDurationRounds } : {}),
          ...(saveTodo ? { todo: saveTodo } : {}),
        };
      }
      const oneShot = config?.weaponOneShot === true;
      const residualTodo = String(config?.weaponResidualTodo ?? '').trim() || undefined;

      const damageTypeOverride = String(config?.weaponDamageTypeOverride ?? '').trim() || undefined;
      const diceOverrideRaw = String(config?.weaponDiceOverride ?? '').trim();
      let diceOverride: string | undefined;
      if (diceOverrideRaw) {
        let parsedOv;
        try {
          parsedOv = parseDice(diceOverrideRaw);
        } catch {
          return { status: 'failure', output: { error: `武器骰变更「${diceOverrideRaw}」无法解析` } };
        }
        if (parsedOv.count <= 0 || parsedOv.sides <= 0) {
          return { status: 'failure', output: { error: `武器骰变更「${diceOverrideRaw}」无效（需形如 1d8）` } };
        }
        diceOverride = diceOverrideRaw;
      }
      const appliesToRaw = String(config?.weaponAppliesTo ?? 'both');
      if (!['both', 'melee', 'ranged', 'unarmed'].includes(appliesToRaw)) {
        return { status: 'failure', output: { error: `未知的武器增益适用范围「${appliesToRaw}」（可选 both/melee/ranged/unarmed）` } };
      }
      const appliesTo = appliesToRaw as 'both' | 'melee' | 'ranged' | 'unarmed';
      const targetMark = config?.targetMark === true;
      if (!Number.isFinite(attackBonus) || !Number.isFinite(flatDamage)) {
        return { status: 'failure', output: { error: '武器增益的攻击/伤害加值必须为数字' } };
      }
      if (attackBonus === 0 && flatDamage === 0 && !extraDice && !diceOverride && !damageTypeOverride && !save && !oneShot) {
        return { status: 'failure', output: { error: '武器增益缺少效果（至少配置加值/附加骰/武器骰变更/类型覆盖/命中豁免/命中解消其一）' } };
      }
      // 目标标记类（猎人印记/脆弱咒）：状态挂在施法者身上，记被标记目标；缺目标报错
      const markedTargetId = targetMark ? context.targets[0] : undefined;
      if (targetMark && !markedTargetId) {
        return { status: 'failure', output: { error: '目标标记类武器增益需要选择一个目标' } };
      }
      const spellName = context.spellId ? spellStore.getById(context.spellId)?.name : undefined;
      const effect: Effect = {
        id: `flow.weapon_buff.${spellName ?? 'buff'}`,
        type: 'weapon_buff',
        target: 'self',
        config: {
          ...(attackBonus !== 0 ? { attackBonus } : {}),
          ...(flatDamage !== 0 ? { flatDamage } : {}),
          ...(extraDice ? { extraDice } : {}),
          ...(diceOverride ? { weaponDiceOverride: diceOverride } : {}),
          ...(damageTypeOverride ? { damageTypeOverride } : {}),
          ...(appliesTo !== 'both' ? { appliesTo } : {}),
          ...(markedTargetId ? { targetId: markedTargetId } : {}),
          ...(save ? { save } : {}),
          ...(oneShot ? { oneShot } : {}),
          ...(residualTodo ? { residualTodo } : {}),
          ...(spellName ? { spellName } : {}),
          sourceId: context.casterId,
        },
        description: `武器增益${spellName ? `：${spellName}` : ''}`,
      };
      // 默认挂在选中目标（self 模式=[施法者]；multi=友军灵光）；标记类统一挂施法者
      const statusTargetIds = targetMark
        ? [context.casterId]
        : (context.targets.length > 0 ? context.targets : [context.casterId]);
      const durationTypeRaw = String(config?.durationType ?? 'rounds');
      const untilCasterTurn = durationTypeRaw === 'untilCasterTurn';
      const turnCount = Math.max(1, Math.floor(Number(config?.durationTurns ?? 1)) || 1);
      const durationRounds = Math.max(0, Math.floor(Number(config?.durationRounds ?? 0)) || 0);
      const results = statusTargetIds.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        const currentHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        return {
          targetId,
          success: true,
          effectApplied: true,
          effectType: 'weapon_buff',
          statusId: WEAPON_BUFF_STATUS_ID,
          statusName: definition.name,
          statusEffects: [effect],
          durationRounds,
          ...(untilCasterTurn ? { untilNextTurn: true, turnCount } : {}),
          effectValue: 0,
          finalValue: 0,
          oldHp: currentHp,
          newHp: currentHp,
          tempAbsorbed: 0,
          notes: [] as string[],
          message: effect.description,
        };
      });
      return {
        status: 'success',
        output: {
          effectType,
          statusId: WEAPON_BUFF_STATUS_ID,
          statusName: definition.name,
          value: '0',
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `武器增益附加完成，${results.filter(r => r.success).length}个目标受影响`,
        },
      };
    }

    // 地形区域（着火、毒云 等）：与状态附加同款「编译器不落库」原则。
    // 产出待落地记录（effectType='zone' + 区域规格），由 CombatSession.onFlowResolved
    // 调 battlegroundStore.addZone 写入沙盘；伤害结算留给回合推进时的 zoneRules。
    // 新增区域类法术（油腻术、蛛网术、火墙）只需配节点参数，zoneRules 与沙盘零改动。
    if (effectType === 'zone') {
      const zoneTypeRaw = String(config?.zoneType ?? 'fire');
      if (!['fire', 'poison', 'difficult', 'custom'].includes(zoneTypeRaw)) {
        return {
          status: 'failure',
          output: { error: `未知的区域类型「${zoneTypeRaw}」（可选 fire/poison/difficult/custom）` },
        };
      }
      const zoneType = zoneTypeRaw as ZoneType;
      const preset = ZONE_PRESETS[zoneType];
      const amountRaw = config?.zoneDamageAmount;
      const amount = amountRaw === null || amountRaw === undefined || amountRaw === ''
        ? (preset.damage?.amount ?? 0)
        : Math.max(0, Math.floor(Number(amountRaw)) || 0);
      const typeRaw = String(config?.zoneDamageType ?? '').trim();
      // 兼容中文（火焰）与英文键（fire）两种写法
      const damageType: DamageType = normalizeDamageType(typeRaw) ?? preset.damage?.damageType ?? '火焰';
      const durationRaw = config?.zoneDurationRounds;
      const durationRounds = durationRaw === null || durationRaw === undefined || durationRaw === ''
        ? preset.durationRounds
        : Math.max(0, Math.floor(Number(durationRaw)) || 0);
      const magicalRaw = config?.zoneMagical;
      const magical = magicalRaw === undefined || magicalRaw === null
        ? (preset.damage?.magical ?? true)
        : !(magicalRaw === false || magicalRaw === 'false' || magicalRaw === '0');
      const radius = Math.max(0, Math.floor(Number(config?.zoneRadius ?? 0)) || 0);
      const diceRaw = String(config?.zoneDamageDice ?? '').trim();
      const saveAbilityRaw = String(config?.zoneSaveAbility ?? '').trim();
      const saveDcRaw = Number(config?.zoneSaveDC);
      const explicitZoneDc = Number.isFinite(saveDcRaw) && saveDcRaw > 0
        ? Math.max(1, Math.floor(saveDcRaw))
        : null;
      const zoneDc = explicitZoneDc ?? (saveAbilityRaw ? this.resolveCasterSaveDC(context) : null);
      const save = saveAbilityRaw && zoneDc !== null
        ? {
            ability: saveAbilityRaw,
            dc: zoneDc,
            onSuccess: config?.zoneSaveOnSuccess === 'none' ? 'none' as const : 'half' as const,
          }
        : undefined;
      const movable = config?.zoneMovable === true;
      const statusOnFailRaw = String(config?.zoneStatusOnFail ?? '').trim();
      const statusOnFail = statusOnFailRaw || undefined;
      const damageSpec = (amount > 0 || diceRaw)
        ? { amount, ...(diceRaw ? { dice: diceRaw } : {}), damageType, magical, ...(save ? { save } : {}) }
        : undefined;
      const damageText = diceRaw
        ? `${diceRaw} ${damageType}伤害${save ? `（DC${save.dc} ${save.ability} 豁免${save.onSuccess === 'half' ? '半伤' : '免伤'}）` : ''}`
        : amount > 0
          ? `${amount} 点${damageType}伤害${save ? `（DC${save.dc} ${save.ability} 豁免${save.onSuccess === 'half' ? '半伤' : '免伤'}）` : ''}`
          : '';

      // ── 区域效果（zoneCellsFromArea）：格子取自范围施法（select_target 区域模式）算得的
      // AoE 格子集——法术区域先成形，效果经由区域在回合内触发（zoneRules enter/end_turn）。
      // 与群体效果的区别：此处不锁定参战者，整个区域产出一条落地记录
      // （targetId=施法者，仅作宿主 zone 落地的宿主键，非伤害承受者）。
      if (config?.zoneCellsFromArea === true) {
        const area = this.computeAreaCells(context);
        if ('error' in area) {
          return { status: 'failure', output: { error: area.error } };
        }
        if (area.cells.length === 0) {
          return { status: 'failure', output: { error: '施法范围未覆盖任何格子（可能越界），请重新选择施法点' } };
        }
        const casterCombatant = this.resolveCombatant(context.casterId, context);
        const casterCharacter = this.resolveCharacter(context.casterId, context);
        const casterHp = casterCombatant
          ? (typeof casterCombatant.currentHp === 'number' ? casterCombatant.currentHp : (casterCombatant.maxHp ?? 0))
          : (casterCharacter?.currentHp ?? 0);
        const cells = area.cells.map(c => `${c.col},${c.row}`);
        return {
          status: 'success',
          output: {
            effectType,
            value: '0',
            dice: null,
            results: [{
              targetId: context.casterId,
              targetName: casterCombatant?.name ?? casterCharacter?.name ?? context.casterId,
              success: true,
              effectApplied: true,
              effectType: 'zone',
              zone: {
                type: zoneType,
                label: preset.label,
                cells,
                color: preset.color,
                ...(damageSpec ? { damage: damageSpec } : {}),
                durationRounds,
                movable,
                ...(statusOnFail ? { statusOnFail } : {}),
                source: context.spellId,
              },
              effectValue: 0,
              finalValue: 0,
              oldHp: casterHp,
              newHp: casterHp,
              tempAbsorbed: 0,
              notes: [] as string[],
              message: `生成【${preset.label}】（${aoeShapeLabel(area.spec)}）范围 ${cells.length} 格${durationRounds > 0 ? `，持续${durationRounds}轮` : ''}${damageText ? `，每次触发 ${damageText}` : ''}`,
            }],
            totalFinal: 0,
            anyResisted: false,
            anyImmune: false,
            anyVulnerable: false,
            message: `区域生成完成：${aoeShapeLabel(area.spec)}覆盖 ${cells.length} 格`,
          },
        };
      }

      // 回合数（createdRound / expireRound）由落地侧（CombatSession）按当前回合计算：
      // 编译器保持纯计算，不读战斗记录，避免预演与真实回合解耦。

      const results = context.targets.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        const pos = context.positions?.[targetId] ?? null;
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        if (!pos) {
          return { targetId, success: false, effectApplied: false, error: '目标未放置在沙盘上，无法确定区域位置' };
        }
        const cells: string[] = [];
        for (let dc = -radius; dc <= radius; dc++) {
          for (let dr = -radius; dr <= radius; dr++) {
            cells.push(`${pos.col + dc},${pos.row + dr}`);
          }
        }
        const currentHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        return {
          targetId,
          targetName: targetCombatant?.name ?? targetCharacter?.name ?? targetId,
          success: true,
          effectApplied: true,
          effectType: 'zone',
          zone: {
            type: zoneType,
            label: preset.label,
            cells,
            color: preset.color,
            ...(damageSpec ? { damage: damageSpec } : {}),
            durationRounds,
            movable,
            ...(statusOnFail ? { statusOnFail } : {}),
            source: context.spellId,
          },
          effectValue: 0,
          finalValue: 0,
          oldHp: currentHp,
          newHp: currentHp,
          tempAbsorbed: 0,
          notes: [] as string[],
          message: `生成【${preset.label}】${cells.length}格${durationRounds > 0 ? `，持续${durationRounds}轮` : ''}${damageText ? `，每次触发 ${damageText}` : ''}`,
        };
      });
      return {
        status: 'success',
        output: {
          effectType,
          value: '0',
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `区域生成完成，${results.filter(r => r.success).length}个目标位置受影响`,
        },
      };
    }

    // 强制位移：与地形区域同款「编译器不落库」原则。
    // 产出待落地记录（effectType='forced_move' + 位移计划），由 CombatSession.onFlowResolved
    // 调 useForcedMove.executeForcedMove 落位（单一落位引擎，手动入口共用）。
    // 推离类法术/战技只需配节点参数（方向裁决/距离/规避半径），落位引擎与沙盘零改动。
    if (effectType === 'forced_move') {
      const directionModeRaw = String(config?.fmDirectionMode ?? 'away');
      if (directionModeRaw !== 'away' && directionModeRaw !== 'toward') {
        return {
          status: 'failure',
          output: { error: `未知的位移方向「${directionModeRaw}」（可选 away/toward）` },
        };
      }
      const directionMode = directionModeRaw as 'away' | 'toward';
      const distanceCells = Math.max(0, Math.floor(Number(config?.fmDistanceCells ?? 1)) || 0);
      const avoidRadius = Math.max(0, Math.floor(Number(config?.fmAvoidRadius ?? 0)) || 0);
      const originId = context.casterId;
      const originPos = context.positions?.[originId] ?? null;

      const results = context.targets.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        const pos = context.positions?.[targetId] ?? null;
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        if (!pos) {
          return { targetId, success: false, effectApplied: false, error: '目标未放置在沙盘上，无法裁决位移方向' };
        }
        if (!originPos) {
          return { targetId, success: false, effectApplied: false, error: '施法者未放置在沙盘上，无法裁决位移方向' };
        }
        const relative = bearing8(originPos, pos);
        // 远离 = 沿「施法者指向目标」方向继续推离；朝向 = 反扇区推向施法者（R1.3/R1.4）
        const bearing = directionMode === 'away' ? relative : oppositeBearing(relative);
        if (bearing === 'same') {
          return { targetId, success: false, effectApplied: false, error: '施法者与目标同格，位移方向无定义' };
        }
        // 规避区：以目标当前位置为中心的方形展开（与 zone 的 cells 展开同款，flowCompiler zone 分支）
        const avoidCells: string[] = [];
        if (avoidRadius > 0) {
          for (let dc = -avoidRadius; dc <= avoidRadius; dc++) {
            for (let dr = -avoidRadius; dr <= avoidRadius; dr++) {
              avoidCells.push(`${pos.col + dc},${pos.row + dr}`);
            }
          }
        }
        const currentHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        return {
          targetId,
          targetName: targetCombatant?.name ?? targetCharacter?.name ?? targetId,
          success: true,
          effectApplied: true,
          effectType: 'forced_move',
          forcedMove: {
            targetId,
            originId,
            bearing,
            distanceCells,
            avoidCells,
          },
          effectValue: 0,
          finalValue: 0,
          oldHp: currentHp,
          newHp: currentHp,
          tempAbsorbed: 0,
          notes: [] as string[],
          message: `裁决${directionMode === 'away' ? '远离' : '朝向'}施法者 → ${BEARING_LABELS[bearing]}，至多 ${distanceCells} 格`,
        };
      });
      return {
        status: 'success',
        output: {
          effectType,
          value: '0',
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `强制位移裁决完成，${results.filter(r => r.success).length}个目标受影响`,
        },
      };
    }

    // 移除状态：按 definitionId 结束目标身上的活跃实例（由宿主通过 statusManager 落地）。
    // 编译器只产出待移除 ID 清单，不触碰状态机。
    if (effectType === 'remove_status') {
      const ids = String(config?.statusRemoveIds ?? config?.statusId ?? '')
        .split(/[,，、\s]+/)
        .map(s => s.trim())
        .filter(Boolean);
      if (ids.length === 0) {
        return { status: 'failure', output: { error: '移除状态节点缺少状态 ID（statusRemoveIds）' } };
      }
      const results = context.targets.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        const currentHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        return {
          targetId,
          success: true,
          effectApplied: true,
          effectType: 'status',
          removedStatusIds: ids,
          effectValue: 0,
          finalValue: 0,
          oldHp: currentHp,
          newHp: currentHp,
          tempAbsorbed: 0,
          notes: [] as string[],
          message: `移除状态：${ids.join('、')}`,
        };
      });
      return {
        status: 'success',
        output: {
          effectType: 'status',
          value: '0',
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `状态移除完成，${results.filter(r => r.success).length}个目标受影响`,
        },
      };
    }

    // 回满生命（律令医疗）：按目标当前损失量结算，避免固定值在低血量目标上溢出。
    if (effectType === 'full_heal') {
      const results = context.targets.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        const oldHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        const maxHp = targetCombatant ? (targetCombatant.maxHp ?? 0) : (targetCharacter?.maxHp ?? 0);
        const tempHpBefore = targetCombatant ? Math.max(0, targetCombatant.tempHp ?? 0) : 0;
        const healingBlocked = listActiveDefinitionIds(targetId).includes('no_heal');
        const healed = healingBlocked ? 0 : Math.max(0, maxHp - oldHp);
        return {
          targetId,
          targetName: targetCombatant?.name ?? targetCharacter?.name ?? targetId,
          success: true,
          effectApplied: true,
          effectType: 'healing',
          effectValue: healed,
          finalValue: healed,
          oldHp,
          newHp: healingBlocked ? oldHp : maxHp,
          maxHp,
          tempHpBefore,
          tempAbsorbed: 0,
          tempHpAfter: tempHpBefore,
          notes: healingBlocked ? ['目标处于无法恢复生命状态'] : [],
          message: healingBlocked ? '目标处于无法恢复生命状态' : `生命回满（+${healed}）`,
        };
      });
      return {
        status: 'success',
        output: {
          effectType: 'healing',
          value: 'full',
          dice: null,
          results,
          totalFinal: results.reduce((sum, r) => sum + (typeof r.finalValue === 'number' ? r.finalValue : 0), 0),
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `生命回满结算完成，${results.filter(r => r.success).length}个目标受影响`,
        },
      };
    }

    // 治疗池（群体医疗术）：总量固定，逐目标分配由宿主 UI 完成；编译器只产出池上限与目标清单。
    if (effectType === 'healing_pool') {
      const poolTotal = Math.max(0, Math.floor(Number(config?.value ?? 0)));
      if (poolTotal <= 0) {
        return { status: 'failure', output: { error: '治疗池缺少有效的总量（value）' } };
      }
      const results = context.targets.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        const oldHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        const maxHp = targetCombatant ? (targetCombatant.maxHp ?? 0) : (targetCharacter?.maxHp ?? 0);
        const tempHpBefore = targetCombatant ? Math.max(0, targetCombatant.tempHp ?? 0) : 0;
        return {
          targetId,
          targetName: targetCombatant?.name ?? targetCharacter?.name ?? targetId,
          success: true,
          effectApplied: true,
          effectType: 'healing',
          effectValue: 0,
          finalValue: 0,
          oldHp,
          newHp: oldHp,
          maxHp,
          poolTotal,
          tempHpBefore,
          tempAbsorbed: 0,
          tempHpAfter: tempHpBefore,
          notes: [] as string[],
          message: `治疗池共 ${poolTotal} 点，待分配`,
        };
      });
      return {
        status: 'success',
        output: {
          effectType: 'healing_pool',
          value: String(poolTotal),
          poolTotal,
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `治疗池 ${poolTotal} 点，${results.filter(r => r.success).length}个目标待分配`,
        },
      };
    }

    // 通用状态挂载：statusId 命中状态库时直接挂载定义，并注入持续时间 / 每回合伤害 / 重复豁免。
    // 未填 statusId 时保持下方伤害修饰分支（零回归）。
    const requestedStatusId = String(config?.statusId ?? '').trim();
    if (effectType === 'status' && requestedStatusId) {
      const definition = statusLibrary.get(requestedStatusId);
      if (!definition) {
        return { status: 'failure', output: { error: `状态库不存在「${requestedStatusId}」` } };
      }
      const durationTypeRaw = String(config?.durationType ?? 'rounds');
      if (durationTypeRaw !== 'rounds' && durationTypeRaw !== 'untilCasterTurn') {
        return {
          status: 'failure',
          output: { error: `未知的持续时间类型「${durationTypeRaw}」（可选 rounds/untilCasterTurn）` },
        };
      }
      const untilCasterTurn = durationTypeRaw === 'untilCasterTurn';
      const turnCount = Math.max(1, Math.floor(Number(config?.durationTurns ?? 1)) || 1);
      const durationRounds = Math.max(0, Math.floor(Number(config?.durationRounds ?? 0)) || 0);

      const tickExpr = String(config?.statusTickExpr ?? '').trim();
      const tickTypeRaw = String(config?.statusTickDamageType ?? '').trim();
      const tick = tickExpr
        ? {
            timing: config?.statusTickTiming === 'turn_start' ? 'turn_start' as const : 'turn_end' as const,
            expr: tickExpr,
            damageType: normalizeDamageType(tickTypeRaw) ?? '火焰',
          }
        : undefined;

      const saveAbilityRaw = String(config?.statusSaveAbility ?? '').trim();
      let repeatSave: StatusFlowSpec['save'];
      if (saveAbilityRaw) {
        const ability = ABILITY_KEYS.includes(saveAbilityRaw as AbilityKey) ? saveAbilityRaw as AbilityKey : null;
        if (!ability) {
          return { status: 'failure', output: { error: `未知的重复豁免属性「${saveAbilityRaw}」` } };
        }
        let dc = Number(config?.statusSaveDC);
        if (!Number.isFinite(dc) || dc <= 0) {
          const casterCharacter = this.resolveCharacter(context.casterId, context);
          const casterCombatant = this.resolveCombatant(context.casterId, context);
          const casterDc = casterCharacter
            ? characterStore.getSpellSaveDC(casterCharacter)
            : (casterCombatant?.spellcasting?.dc ?? null);
          dc = casterDc ?? 10;
        }
        const saveFailExpr = String(config?.statusSaveFailExpr ?? '').trim();
        const saveFailTypeRaw = String(config?.statusSaveFailDamageType ?? '').trim();
        repeatSave = {
          ability,
          dc: Math.max(1, Math.floor(dc)),
          endsOnSuccess: config?.statusSaveEnds !== false,
          ...(saveFailExpr
            ? { failDamage: { expr: saveFailExpr, damageType: normalizeDamageType(saveFailTypeRaw) ?? '心灵' } }
            : {}),
        };
      }

      const spellName = spellStore.getById(context.spellId)?.name ?? context.spellId;
      const repeatActionTypeRaw = String(config?.repeatActionType ?? '').trim();
      const repeatExpr = String(config?.repeatActionExpr ?? '').trim();
      let repeat: StatusFlowSpec['repeat'];
      if ((repeatActionTypeRaw === 'bonus' || repeatActionTypeRaw === 'action') && repeatExpr) {
        const repeatDamageTypeRaw = String(config?.repeatActionDamageType ?? '').trim();
        const repeatBaseLevel = Number(config?.repeatActionBaseLevel);
        const repeatPerRaw = String(config?.repeatActionPerLevelDice ?? '').trim();
        let repeatFinalExpr = repeatExpr;
        if (Number.isFinite(repeatBaseLevel) && repeatPerRaw) {
          const spell = context.spellId ? spellStore.getById(context.spellId) : null;
          const slotLevel = context.castSlotLevel ?? spell?.level ?? repeatBaseLevel;
          const extra = Math.max(0, Math.floor(slotLevel) - repeatBaseLevel);
          const baseDice = parseDice(repeatExpr);
          const perDice = parseDice(repeatPerRaw);
          if (extra > 0 && baseDice.sides > 0 && perDice.sides === baseDice.sides) {
            const count = baseDice.count + perDice.count * extra;
            const bonus = baseDice.bonus + perDice.bonus * extra;
            repeatFinalExpr = `${count}d${baseDice.sides}${bonus ? `+${bonus}` : ''}`;
          } else if (extra > 0 && baseDice.sides > 0 && perDice.sides === 0) {
            const bonus = baseDice.bonus + perDice.bonus * extra;
            repeatFinalExpr = `${baseDice.count}d${baseDice.sides}${bonus ? `+${bonus}` : ''}`;
          }
        }
        repeat = {
          action: repeatActionTypeRaw,
          name: String(config?.repeatActionName ?? '').trim() || `${definition.name}重复效果`,
          expr: repeatFinalExpr,
          effect: config?.repeatActionEffect === 'damage' ? 'damage' : 'healing',
          ownerId: context.casterId,
          ...(normalizeDamageType(repeatDamageTypeRaw) ? { damageType: normalizeDamageType(repeatDamageTypeRaw)! } : {}),
          ...(Number(config?.repeatAuraFeet) > 0 ? { auraFeet: Math.floor(Number(config?.repeatAuraFeet)) } : {}),
        };
      }
      const flowStatus = {
        spellName,
        ...(tick ? { tick } : {}),
        ...(repeatSave ? { save: repeatSave } : {}),
        ...(repeat ? { repeat } : {}),
      };

      const results = context.targets.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        const currentHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        const extras = [
          durationRounds > 0 ? `持续${durationRounds}回合` : '直到手动解除',
          tick ? `每${tick.timing === 'turn_start' ? '回合开始' : '回合结束'} ${tick.expr} ${tick.damageType}伤害` : '',
          repeatSave ? `每回合${repeatSave.ability}豁免 DC${repeatSave.dc}${repeatSave.endsOnSuccess ? '（成功结束）' : ''}${repeatSave.failDamage ? `（失败 ${repeatSave.failDamage.expr} ${repeatSave.failDamage.damageType}）` : ''}` : '',
        ].filter(Boolean).join('，');
        return {
          targetId,
          success: true,
          effectApplied: true,
          effectType: 'status',
          statusId: requestedStatusId,
          statusName: definition.name,
          durationRounds,
          flowStatus,
          ...(untilCasterTurn ? { untilNextTurn: true, turnCount } : {}),
          effectValue: 0,
          finalValue: 0,
          oldHp: currentHp,
          newHp: currentHp,
          tempAbsorbed: 0,
          notes: [] as string[],
          message: `附加状态【${definition.name}】${extras ? `（${extras}）` : ''}`,
        };
      });
      return {
        status: 'success',
        output: {
          effectType: 'status',
          statusId: requestedStatusId,
          statusName: definition.name,
          value: '0',
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `状态挂载完成，${results.filter(r => r.success).length}个目标受影响`,
        },
      };
    }

    // 状态附加（通用伤害修饰引擎）：节点配置 affinityKind/damageTypes/sourceKind/durationRounds
    // → 产出待落地记录（statusId 固定 damage_affinity + 实例级 effects），由战斗确认侧
    // （CombatSession.onFlowResolved）统一调 globalStatusManager.applyEffect 写入。
    // 与 HP 同款「编译器不落库」原则：重复执行预演不会叠加施加状态。
    // 新增防护类法术（任意伤害类型/来源组合）只需配节点参数，状态库与编译器零改动。
    if (effectType === 'status') {
      const affinityKind = String(config?.affinityKind ?? 'resistance');
      const effectTypeMap: Record<string, Effect['type']> = {
        resistance: 'damage_resistance',
        immunity: 'damage_immunity',
        vulnerability: 'damage_vulnerability',
      };
      const mappedEffectType = effectTypeMap[affinityKind];
      if (!mappedEffectType) {
        return {
          status: 'failure',
          output: { error: `未知的伤害修饰类型「${affinityKind}」（可选 resistance/immunity/vulnerability）` },
        };
      }
      const types = String(config?.damageTypes ?? '')
        .split(/[,，、\s]+/)
        .map(s => s.trim())
        .filter(Boolean);
      const sourceKindRaw = String(config?.sourceKind ?? '');
      const sourceKind = ['weapon', 'spell', 'effect'].includes(sourceKindRaw) ? sourceKindRaw : undefined;
      const durationTypeRaw = String(config?.durationType ?? 'rounds');
      if (durationTypeRaw !== 'rounds' && durationTypeRaw !== 'untilCasterTurn') {
        return {
          status: 'failure',
          output: { error: `未知的持续时间类型「${durationTypeRaw}」（可选 rounds/untilCasterTurn）` },
        };
      }
      const untilCasterTurn = durationTypeRaw === 'untilCasterTurn';
      // untilCasterTurn 的回合数：1=下一回合，2=下下回合…（非法值回退 1）
      const turnCount = Math.max(1, Math.floor(Number(config?.durationTurns ?? 1)) || 1);
      const durationRounds = Math.max(0, Math.floor(Number(config?.durationRounds ?? 0)) || 0);

      const effect: Effect = {
        id: `flow.damage_affinity.${affinityKind}`,
        type: mappedEffectType,
        target: 'self',
        config: {
          ...(types.length > 0 ? { types } : {}),
          ...(sourceKind ? { sourceKind } : {}),
        },
        description: buildAffinityDescription(affinityKind, types, sourceKind),
      };
      const affinityDefinition = statusLibrary.get(GENERIC_AFFINITY_STATUS_ID);
      if (!affinityDefinition) {
        return {
          status: 'failure',
          output: { error: '状态库缺少通用伤害修饰状态（damage_affinity），请检查 statusLibrary' },
        };
      }
      const results = context.targets.map((targetId) => {
        const targetCombatant = this.resolveCombatant(targetId, context);
        const targetCharacter = this.resolveCharacter(targetId, context);
        if (!targetCombatant && !targetCharacter) {
          return { targetId, success: false, effectApplied: false, error: '目标不存在' };
        }
        const currentHp = targetCombatant
          ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
          : (targetCharacter?.currentHp ?? 0);
        return {
          targetId,
          success: true,
          effectApplied: true,
          effectType: 'status',
          statusId: GENERIC_AFFINITY_STATUS_ID,
          statusName: affinityDefinition.name,
          statusEffects: [effect],
          durationRounds,
          ...(untilCasterTurn ? { untilNextTurn: true, turnCount } : {}),
          effectValue: 0,
          finalValue: 0,
          oldHp: currentHp,
          newHp: currentHp,
          tempAbsorbed: 0,
          notes: [] as string[],
          message: effect.description ?? `附加状态：${affinityDefinition.name}`,
        };
      });
      return {
        status: 'success',
        output: {
          effectType,
          statusId: GENERIC_AFFINITY_STATUS_ID,
          statusName: affinityDefinition.name,
          affinityKind,
          value: '0',
          dice: null,
          results,
          totalFinal: 0,
          anyResisted: false,
          anyImmune: false,
          anyVulnerable: false,
          message: `状态附加完成，${results.filter(r => r.success).length}个目标受影响`,
        },
      };
    }

    const rolled = await this.rollEffectComponents(config, effectType, diceSource);
    const results = this.applyValueToTargets(
      effectType,
      rolled.components,
      context,
      this.resolveNodeDamageSource(config, context),
      halfDamageOnSave,
      config?.noDamageOnSave === true,
    );
    const damageTypes = Array.from(new Set(
      rolled.components.map(c => c.type).filter((t): t is DamageType => !!t)
    ));

    return {
      status: 'success',
      output: {
        effectType,
        value,
        damageType: damageTypes.length === 1 ? damageTypes[0] : (normalizeDamageType(damageType) ?? damageType),
        dice: rolled.isMulti ? null : rolled.components[0]?.dice ?? null,
        diceList: rolled.isMulti
          ? rolled.components.map(c => ({ type: c.type ?? null, expression: c.expr, ...(c.dice ?? {}) }))
          : undefined,
        damageComponents: rolled.isMulti
          ? rolled.components.map(c => ({ type: c.type ?? null, expression: c.expr, base: c.amount }))
          : undefined,
        halfDamageOnSave,
        noDamageOnSave: config?.noDamageOnSave === true,
        results,
        totalFinal: results.reduce((sum, r) => sum + (typeof r.finalValue === 'number' ? r.finalValue : 0), 0),
        anyResisted: results.some(r => r.resisted),
        anyImmune: results.some(r => r.immune),
        anyVulnerable: results.some(r => r.vulnerable),
        message: `效果应用完成，${results.filter(r => r.effectApplied).length}个目标受影响`
      }
    };
  }

  /**
   * 执行分级效果节点（戏法缩放 / 升环施法）
   *
   * 分档表按 level 降序排列后取首个「缩放值 ≥ level」的档位；
   * 缩放值 = caster_level 时读施法者角色等级，spell_level 时读当前法术环位。
   * 掷骰与目标结算复用 apply_effect 的路径，保证语义一致。
   */
  private async executeScaledEffectNode(
    node: FlowNodeDef,
    context: FlowExecutionContext,
    diceSource?: FlowDiceSource
  ): Promise<NodeExecutionResult> {
    const config = node.config;
    const effectType = config?.effectType === 'healing'
      ? 'healing'
      : config?.effectType === 'temp_hp' ? 'temp_hp' : 'damage';
    const damageType = config?.damageType || '';

    // 归一化分档表：过滤非法行 + 按 level 降序（首个命中 = 最大可用档）
    const tiers = (Array.isArray(config?.tiers) ? config.tiers : [])
      .map(t => ({ level: Number(t?.level), value: String(t?.value ?? '') }))
      .filter(t => Number.isFinite(t.level) && t.value !== '')
      .sort((a, b) => b.level - a.level);

    // 公式模式三件套：基准环位 + 基准骰式 + 每级增量骰式，齐全时优先于分档表
    const baseLevel = Number(config?.baseLevel);
    const baseDiceRaw = typeof config?.baseDice === 'string' ? config.baseDice.trim() : '';
    const perLevelRaw = typeof config?.perLevelDice === 'string' ? config.perLevelDice.trim() : '';
    const hasFormula = Number.isFinite(baseLevel) && baseDiceRaw !== '' && perLevelRaw !== '';

    if (!hasFormula && tiers.length === 0) {
      return {
        status: 'failure',
        output: { error: '分级效果节点缺少有效配置：请提供 tiers 分档表，或同时填写 baseLevel / baseDice / perLevelDice 公式三件套' }
      };
    }

    const scaleBy = config?.scaleBy === 'spell_level' ? 'spell_level' : 'caster_level';
    let scaleValue: number;
    let scaleSource: string;
    if (scaleBy === 'spell_level') {
      // 升环施法：实际消耗的法术位环级（context.castSlotLevel，宿主从资源消耗步骤注入）
      // 优先于法术登记环位——3环火球用5环位施放时按 5 级缩放
      const spell = context.spellId ? spellStore.getById(context.spellId) : null;
      scaleValue = context.castSlotLevel ?? spell?.level ?? 0;
      scaleSource = spell
        ? `${spell.name}（法术位 ${scaleValue} 环${context.castSlotLevel != null && context.castSlotLevel !== spell.level ? `，登记 ${spell.level} 环` : ''}）`
        : '（未指定法术，按 0 环）';
    } else {
      // 施法者等级：PC 参战者经角色卡；纯 NPC 参战者无等级概念按 0 级
      const caster = this.resolveCharacter(context.casterId, context);
      scaleValue = caster?.level ?? 0;
      scaleSource = caster ? `${caster.name}（角色等级 ${scaleValue}）` : '（未指定施法者，按 0 级）';
    }

    // 表达式来源：公式三件套推导，否则取分档表命中行
    let expr: string;
    let matchedTier: { level: number; value: string };
    let formulaNote = '';
    if (hasFormula) {
      const extra = Math.max(0, Math.floor(scaleValue) - baseLevel);
      const base = parseDice(baseDiceRaw);
      const per = parseDice(perLevelRaw);
      const baseHasDice = base.sides > 0;
      const perHasDice = per.sides > 0;
      if (baseHasDice && perHasDice && base.sides !== per.sides) {
        return {
          status: 'failure',
          output: { error: `公式模式的骰面不一致（基准 ${baseDiceRaw} 与增量 ${perLevelRaw}），无法合并为单段骰式；请统一骰面或改用 tiers 分档表` }
        };
      }
      const sides = baseHasDice ? base.sides : per.sides;
      const count = (baseHasDice ? base.count : 0) + (perHasDice ? per.count * extra : 0);
      const bonus = base.bonus + per.bonus * extra;
      expr = sides > 0 && count > 0
        ? `${count}d${sides}${bonus > 0 ? `+${bonus}` : ''}`
        : `${bonus}`;
      matchedTier = { level: scaleValue, value: expr };
      formulaNote = extra > 0
        ? `基准 ${baseDiceRaw} + ${extra} × ${perLevelRaw}`
        : `未超过基准 ${baseLevel} 级，按基准 ${baseDiceRaw}`;
    } else {
      matchedTier = tiers.find(t => scaleValue >= t.level) ?? tiers[tiers.length - 1];
      expr = matchedTier.value;
    }

    const castingModifier = config?.addSpellcastingModifier === true
      ? this.resolveSpellcastingModifier(context)
      : null;
    const normalizedType = normalizeDamageType(damageType);

    // 多段射线：按上一攻击节点的逐目标命中段数，每命中一段各掷一次本骰式并合计
    if (config?.damagePerHit === true && effectType === 'damage') {
      const hitMap = context.segmentHits ?? {};
      const amountByTarget = new Map<string, number>();
      const diceByTarget: Record<string, any> = {};
      let totalHits = 0;
      for (const targetId of context.targets) {
        const hits = Math.max(0, Math.floor(hitMap[targetId] ?? 0));
        totalHits += hits;
        let sum = 0;
        const values: number[] = [];
        let sides = 0;
        let bonus = 0;
        for (let i = 0; i < hits; i++) {
          const r = await this.rollEffectValueWithSource(
            expr,
            { purpose: 'effect', expr, ...(hits > 1 ? { label: `第 ${i + 1}/${hits} 段伤害` } : {}) },
            diceSource,
          );
          sum += r.effectValue;
          if (r.diceDetail) {
            values.push(...r.diceDetail.values);
            sides = r.diceDetail.sides;
            bonus += r.diceDetail.bonus;
          }
        }
        if (castingModifier) sum = Math.max(0, sum + castingModifier.value * hits);
        amountByTarget.set(targetId, sum);
        diceByTarget[targetId] = hits > 0
          ? { expr, count: values.length, sides, bonus, values, hits }
          : null;
      }
      const results = this.applyValueToTargets(
        effectType,
        [{ type: normalizedType ?? undefined, amount: 0, expr }],
        context,
        this.resolveNodeDamageSource(config, context),
        false,
        false,
        amountByTarget,
      );
      return {
        status: 'success',
        output: {
          effectType,
          damageType: normalizedType ?? damageType,
          damagePerHit: true,
          segmentsHit: totalHits,
          scaleBy,
          scaleValue,
          scaleSource,
          matchedTier,
          formula: formulaNote,
          tiers,
          dice: null,
          diceByTarget,
          ...(castingModifier ? { castingModifier } : {}),
          results,
          totalFinal: results.reduce((s, r) => s + (typeof r.finalValue === 'number' ? r.finalValue : 0), 0),
          anyResisted: results.some(r => r.resisted),
          anyImmune: results.some(r => r.immune),
          anyVulnerable: results.some(r => r.vulnerable),
          message: `分级效果（多段×${totalHits} 命中 → ${expr}/段），${results.filter(r => r.effectApplied).length}个目标受影响`,
        },
      };
    }

    const rolled = await this.rollEffectValueWithSource(
      expr,
      { purpose: 'effect', expr },
      diceSource,
    );
    const diceDetail = rolled.diceDetail;
    const effectValue = castingModifier
      ? Math.max(0, rolled.effectValue + castingModifier.value)
      : rolled.effectValue;
    const results = this.applyValueToTargets(
      effectType,
      [{ type: normalizedType ?? undefined, amount: effectValue, expr: matchedTier.value }],
      context,
      this.resolveNodeDamageSource(config, context),
      config?.halfDamageOnSave === true,
      config?.noDamageOnSave === true,
    );

    return {
      status: 'success',
      output: {
        effectType,
        damageType: normalizeDamageType(damageType) ?? damageType,
        halfDamageOnSave: config?.halfDamageOnSave === true,
        noDamageOnSave: config?.noDamageOnSave === true,
        scaleBy,
        scaleValue,
        scaleSource,
        matchedTier,
        formula: formulaNote,
        tiers,
        dice: diceDetail,
        ...(castingModifier ? { castingModifier } : {}),
        results,
        totalFinal: results.reduce((sum, r) => sum + (typeof r.finalValue === 'number' ? r.finalValue : 0), 0),
        anyResisted: results.some(r => r.resisted),
        anyImmune: results.some(r => r.immune),
        anyVulnerable: results.some(r => r.vulnerable),
        message: `分级效果（${scaleBy === 'spell_level' ? '环位' : '角色等级'} ${scaleValue} → ${expr}${castingModifier ? ` + 施法属性 ${castingModifier.value >= 0 ? '+' : ''}${castingModifier.value}` : ''}${formulaNote ? `，${formulaNote}` : ''}），${results.filter(r => r.effectApplied).length}个目标受影响`
      }
    };
  }

  /**
   * 掷效果骰。配置了 damageComponents（且效果为伤害）时逐分量掷骰；
   * 否则沿用 value + damageType 的单分量路径。
   */
  private async rollEffectComponents(
    config: any,
    effectType: string,
    diceSource?: FlowDiceSource,
  ): Promise<{
    components: { type?: DamageType; amount: number; expr: string; dice: any }[];
    isMulti: boolean;
  }> {
    const configured = effectType === 'damage' && Array.isArray(config?.damageComponents)
      ? config.damageComponents
          .map((c: any) => ({ type: String(c?.type ?? ''), value: String(c?.value ?? '') }))
          .filter((c: { value: string }) => c.value.trim() !== '')
      : [];

    if (configured.length > 0) {
      const components: { type?: DamageType; amount: number; expr: string; dice: any }[] = [];
      for (const component of configured) {
        const { effectValue, diceDetail } = await this.rollEffectValueWithSource(
          component.value,
          { purpose: 'effect', expr: component.value },
          diceSource,
        );
        components.push({
          type: normalizeDamageType(component.type) ?? undefined,
          amount: effectValue,
          expr: component.value,
          dice: diceDetail,
        });
      }
      return { components, isMulti: true };
    }

    const expr = String(config?.value ?? '0');
    const { effectValue, diceDetail } = await this.rollEffectValueWithSource(
      expr,
      { purpose: 'effect' },
      diceSource,
    );
    return {
      components: [{
        type: normalizeDamageType(config?.damageType) ?? undefined,
        amount: effectValue,
        expr,
        dice: diceDetail,
      }],
      isMulti: false,
    };
  }

  /** 最近一次豁免节点对指定目标的结果；用于 halfDamageOnSave */
  private getLatestSaveSuccess(context: FlowExecutionContext, targetId: string): boolean | undefined {
    const outputs = Array.from(context.results.values());
    for (let i = outputs.length - 1; i >= 0; i--) {
      const output = outputs[i];
      if (!output || !Array.isArray(output.results)) continue;
      const hit = output.results.find(
        (r: any) => r?.targetId === targetId && typeof r?.success === 'boolean' && r?.dc !== undefined,
      );
      if (hit) return hit.success;
    }
    return undefined;
  }

  /** 解析并投掷骰式：一次掷骰，全目标共用（含纯加值回退） */
  private rollEffectValue(value: string): { effectValue: number; diceDetail: { expr: string; count: number; sides: number; bonus: number; values: number[] } | null } {
    try {
      const parsed = parseDice(value);
      if (parsed.count > 0 && parsed.sides > 0) {
        const result = rollDice({ sides: parsed.sides as 4 | 6 | 8 | 10 | 12 | 20, count: parsed.count, mode: 'independent' });
        return {
          effectValue: result.values.reduce((s, v) => s + v, 0) + parsed.bonus,
          diceDetail: { expr: value, count: parsed.count, sides: parsed.sides, bonus: parsed.bonus, values: result.values },
        };
      }
      return { effectValue: parsed.count === 0 ? parsed.bonus : 0, diceDetail: null };
    } catch {
      return { effectValue: 0, diceDetail: null };
    }
  }

  /** 节点配置可覆盖伤害来源；auto 时沿用施法上下文（默认法术=魔法） */
  private resolveNodeDamageSource(config: any, context: FlowExecutionContext): DamageSource {
    const override = config?.damageSource;
    if (override === 'magical') return { kind: 'spell', magical: true };
    if (override === 'nonmagical') return { kind: 'effect', magical: false };
    return context.damageSource ?? { kind: 'spell', magical: true };
  }

  /**
   * 将数值效果结算到全部目标（伤害/治疗），返回逐目标结果。
   * 纯计算不落库：HP 变化只写进 results（oldHp/newHp），由调用方（战斗弹窗确认后）
   * 经参战者 HP 路径回写——编译器保持无副作用，重复执行不叠加扣血。
   */
  private applyValueToTargets(
    effectType: string,
    components: { type?: DamageType; amount: number; expr: string }[],
    context: FlowExecutionContext,
    damageSourceOverride?: DamageSource,
    halfDamageOnSave = false,
    noDamageOnSave = false,
    amountByTarget?: Map<string, number>,
  ) {
    const results: any[] = [];
    const damageSource: DamageSource = damageSourceOverride ?? context.damageSource ?? { kind: 'spell', magical: true };

    for (const targetId of context.targets) {
      const targetCombatant = this.resolveCombatant(targetId, context);
      const targetCharacter = this.resolveCharacter(targetId, context);
      if (!targetCombatant && !targetCharacter) {
        results.push({
          targetId,
          success: false,
          error: '目标不存在'
        });
        continue;
      }

      // 多段射线：逐目标命中段数由上游计算好的合计值覆盖（单分量，不参与豁免半伤）
      const overrideAmount = amountByTarget?.get(targetId);

      // HP 来源：参战者优先（currentHp 缺省按 maxHp 满血），角色卡兜底
      const oldHp = targetCombatant
        ? (typeof targetCombatant.currentHp === 'number' ? targetCombatant.currentHp : (targetCombatant.maxHp ?? 0))
        : (targetCharacter?.currentHp ?? 0);
      const maxHp = targetCombatant ? (targetCombatant.maxHp ?? 0) : (targetCharacter?.maxHp ?? 0);
      const tempHpBefore = targetCombatant ? Math.max(0, targetCombatant.tempHp ?? 0) : 0;

      // 豁免结算：halfDamageOnSave 半伤；noDamageOnSave 成功免伤（多目标无半伤豁免，
      // 如酸液飞溅——逐目标读取最近豁免结果，避免混合结果下漏结算失败目标）。
      const saveSuccess = (halfDamageOnSave || noDamageOnSave)
        ? this.getLatestSaveSuccess(context, targetId)
        : undefined;
      const negatedOnSave = noDamageOnSave && saveSuccess === true;
      const halved = halfDamageOnSave && saveSuccess === true;
      if (negatedOnSave) {
        results.push({
          targetId,
          targetName: targetCombatant?.name ?? targetCharacter?.name ?? targetId,
          effectType,
          effectValue: 0,
          finalValue: 0,
          damageType: null,
          damageComponents: [],
          halved: false,
          negatedOnSave: true,
          oldHp,
          newHp: oldHp,
          tempHpBefore,
          tempAbsorbed: 0,
          tempHpAfter: tempHpBefore,
          effectApplied: false,
          isCombatant: !!targetCombatant,
          resisted: false,
          immune: false,
          vulnerable: false,
          notes: ['豁免成功，未受伤害'],
          affinitySummary: 'none',
          affinityBreakdown: [],
        });
        continue;
      }
      const targetParts = overrideAmount != null
        ? [{ type: components[0]?.type, amount: overrideAmount }]
        : components.map(c => ({
            type: c.type,
            amount: halved ? Math.floor(c.amount / 2) : c.amount,
          }));
      const effectValue = targetParts.reduce((sum, c) => sum + c.amount, 0);
      const hasTypedPart = targetParts.some(c => !!c.type);
      const untypedNote = '存在未声明伤害类型的伤害分量，仅通用抗性可能生效';

      let newHp = oldHp;
      let effectApplied = false;
      let finalValue = effectValue;
      let tempAbsorbed = 0;
      let tempHpAfter = tempHpBefore;
      let resolution = effectType === 'damage'
        ? (hasTypedPart
            ? resolveDamage(targetParts, getCombatantAffinities(targetCombatant), damageSource)
            : createUntypedResolution(effectValue))
        : null;

      if (effectType === 'damage') {
        finalValue = resolution?.final ?? effectValue;
        // 临时 HP 先于当前 HP 扣减（D&D 5e）；预览与实际落地保持同一算法
        tempAbsorbed = Math.min(tempHpBefore, finalValue);
        tempHpAfter = tempHpBefore - tempAbsorbed;
        newHp = Math.max(0, oldHp - (finalValue - tempAbsorbed));
        effectApplied = true;
        if (hasTypedPart && targetParts.some(c => !c.type) && !resolution?.notes.includes(untypedNote)) {
          resolution = {
            ...resolution!,
            notes: [...(resolution?.notes ?? []), untypedNote],
          };
        }
      } else if (effectType === 'healing') {
        const healingBlocked = listActiveDefinitionIds(targetId).includes('no_heal');
        if (healingBlocked) {
          newHp = oldHp;
          finalValue = 0;
          effectApplied = true;
        } else {
          newHp = Math.min(maxHp, oldHp + effectValue);
          effectApplied = true;
        }
      } else if (effectType === 'temp_hp') {
        // 临时生命不叠加，新值与原值取较高者；HP 本身不变（落库由宿主调 combatStore.addTempHp）
        if (targetCombatant) {
          const nextTemp = Math.max(tempHpBefore, Math.max(0, effectValue));
          tempHpAfter = nextTemp;
          finalValue = nextTemp;
        } else {
          finalValue = 0;
        }
        newHp = oldHp;
        effectApplied = true;
      }
      // 其他效果类型可以在这里扩展

      const damageTypes = Array.from(new Set(
        targetParts.map(c => c.type).filter((t): t is DamageType => !!t)
      ));

      results.push({
        targetId,
        targetName: targetCombatant?.name ?? targetCharacter?.name ?? targetId,
        effectType,
        effectValue,
        finalValue,
        damageType: damageTypes.length === 1 ? damageTypes[0] : null,
        damageComponents: targetParts.map((c, i) => ({
          type: c.type ?? null,
          expression: components[i]?.expr ?? '',
          base: c.amount,
          final: resolution?.components[i]?.final ?? c.amount,
          affinity: resolution?.components[i]?.affinity ?? 'none',
        })),
        halved,
        oldHp,
        newHp,
        tempHpBefore,
        tempAbsorbed,
        tempHpAfter,
        effectApplied,
        ...(effectType === 'healing' && finalValue === 0 && effectValue > 0 ? { healingBlocked: true, notes: ['目标处于无法恢复生命状态'] } : {}),
        isCombatant: !!targetCombatant,
        resisted: resolution?.anyResisted ?? false,
        immune: resolution?.anyImmune ?? false,
        vulnerable: resolution?.anyVulnerable ?? false,
        notes: resolution?.notes ?? [],
        affinitySummary: resolution
          ? (resolution.anyImmune
              ? 'immunity'
              : resolution.anyResisted && resolution.anyVulnerable
                ? 'both'
                : resolution.anyResisted
                  ? 'resistance'
                  : resolution.anyVulnerable
                    ? 'vulnerability'
                    : 'none')
          : 'none',
        affinityBreakdown: resolution?.components.map(c => ({
          type: c.type ?? null,
          base: c.base,
          final: c.final,
          affinity: c.affinity,
        })) ?? [],
      });
    }

    return results;
  }

  /**
   * 执行专注检定节点
   * Phase 2 修复：体质调整值从 AbilityScore.score 重算（旧代码 .score 链短路得 undefined）。
   */
  private async executeConcentrationCheckNode(
    node: FlowNodeDef,
    context: FlowExecutionContext,
    diceSource?: FlowDiceSource
  ): Promise<NodeExecutionResult> {
    // 专注检定：PC 经角色卡取体质调整值；纯 NPC 参战者直接读六维 constitution
    const casterCharacter = this.resolveCharacter(context.casterId, context);
    const casterCombatant = this.resolveCombatant(context.casterId, context);
    if (!casterCharacter && !casterCombatant) {
      return {
        status: 'failure',
        output: { error: '施法者不存在' }
      };
    }

    // 专注检定：体质属性 vs DC 10
    const ability = 'constitution';
    const dc = 10;
    const abilityScore = casterCharacter
      ? casterCharacter.abilities?.[ability]?.score ?? 10
      : typeof casterCombatant?.constitution === 'number' ? casterCombatant.constitution : 10;
    const abilityModifierValue = Math.floor((abilityScore - 10) / 2);
    const d20Roll = await this.rollCheckD20({ purpose: 'concentration', targetId: context.casterId, dc }, diceSource);
    const total = d20Roll + abilityModifierValue;
    const success = total >= dc;

    return {
      status: 'success',
      output: {
        ability,
        dc,
        abilityScore,
        abilityModifier: abilityModifierValue,
        d20Roll,
        total,
        success,
        message: `专注检定: ${ability}(${abilityScore}) ${abilityModifierValue >= 0 ? '+' : ''}${abilityModifierValue} + ${d20Roll} = ${total} vs DC ${dc} - ${success ? '成功' : '失败'}`
      }
    };
  }

  /**
   * 执行施法结束节点
   */
  private async executeCastEndNode(
    node: FlowNodeDef,
    context: FlowExecutionContext
  ): Promise<NodeExecutionResult> {
    // 施法结束：清理资源，记录日志
    return {
      status: 'success',
      output: {
        message: '法术施放完成，资源已清理'
      }
    };
  }

  /**
   * 执行自定义节点
   */
  private async executeCustomNode(
    node: FlowNodeDef,
    context: FlowExecutionContext
  ): Promise<NodeExecutionResult> {
    const config = node.config;
    const code = config?.code || '';

    if (!code) {
      return {
        status: 'failure',
        output: { error: '自定义节点没有代码' }
      };
    }

    try {
      // custom 节点保留 eval 逃逸舱（流程生成器 skill §2.1 明示「风险自负」）；
      // 常规条件分支请用 condition_branch（已接入安全求值器）。
      const result = eval(code);

      return {
        status: 'success',
        output: {
          code,
          result,
          message: '自定义代码执行完成'
        }
      };
    } catch (error) {
      return {
        status: 'failure',
        output: {
          error: `自定义代码执行错误: ${error}`
        }
      };
    }
  }
}

// 导出编译器实例
export const flowCompiler = new FlowCompiler();
