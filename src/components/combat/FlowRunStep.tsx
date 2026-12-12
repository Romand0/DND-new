// 按流程施放 —— 战斗施法弹窗的流程执行步骤
// 组装参战者身份映射的 FlowExecutionContext 调用 flowCompiler 执行绑定流程，
// 逐节点渲染执行日志（豁免判定/分档取值/骰值/HP 变化），确认后把逐目标 HP 结果交宿主回写。
// 编译器纯计算不落库：HP 变更只在确认时经 CombatSession 的参战者路径应用。
// 骰源钩子：默认手动模式（现场投骰后输入，编译器在每个检定/效果骰前暂停收数），
// 输入框旁挂自动掷按钮；关闭手动开关则全自动（旧行为）。
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, Play, Check, AlertTriangle, Workflow, Dices } from 'lucide-react';
import { flowCompiler } from '@/lib/flowCompiler';
import { detectCheckModifiers, resolveModifierValue, getAppliedModifierRefs } from '@/data/checkModifierRules';
import { getCombatRoundCtx } from '@/data/combatAffinities';
import combatStore from '@/data/combatStore';
import type { ForcedMovePlanDraft } from '@/data/battleGeometry';
import type { FlowDefinition, FlowExecutionContext, FlowLogEntry, FlowDiceRequest, FlowAreaInput } from '@/types/flow';
import type { Combatant, SummonPlan } from '@/types/combat';
import type { Spell } from '@/types/spell';
import type { Effect, StatusFlowSpec } from '@/types/status';
import SpellMaterialPanel from './SpellMaterialPanel';
import type { MaterialEvaluation, MaterialRequirement } from '@/data/spellMaterials';

/** 流程创建的待落地地形区域（编译器纯计算，位置与回合由宿主补全） */
export interface FlowCastZoneSpec {
  type: 'fire' | 'poison' | 'difficult' | 'custom';
  label: string;
  cells: string[];
  color: string;
  damage?: {
    amount: number;
    dice?: string;
    damageType: string;
    magical?: boolean;
    save?: { ability: string; dc: number; onSuccess: 'half' | 'none' };
  };
  /** 持续回合数；0 = 永久（需手动移除） */
  durationRounds: number;
  /** DM 可在区域清单四向移动 */
  movable?: boolean;
  source?: string;
}

/** 单目标结算结果（回传宿主回写参战者 HP） */
export interface FlowCastTargetResult {
  combatantId: string;
  name: string;
  effectType: 'damage' | 'healing' | 'temp_hp' | 'status' | 'check_modifier' | 'advantage' | 'weapon_buff' | 'zone' | 'forced_move' | 'summon';
  /** 抗性前原始值（保留用于日志/审计） */
  effectValue: number;
  /** 抗性结算后的最终值（HP 扣减依据；status 恒 0） */
  finalValue: number;
  oldHp?: number;
  maxHp?: number;
  /** effectType='healing' 且来自治疗池时：本次可分配的总量 */
  poolTotal?: number;
  damageType?: string | null;
  affinitySummary?: string;
  notes?: string[];
  newHp: number;
  /** 被临时生命值吸收的伤害量（0 表示未触发） */
  tempAbsorbed?: number;
  /** effectType='status' 时：待落地的状态库 ID（宿主确认后调 globalStatusManager.applyEffect） */
  statusId?: string;
  /** effectType='status' 且为移除时：需要结束的状态库 ID 列表 */
  removedStatusIds?: string[];
  statusName?: string;
  /** effectType='status' 时：实例级效果规格（通用伤害修饰引擎的参数载体） */
  statusEffects?: Effect[];
  /** effectType='status' 时：流程注入的持续伤害/重复豁免规格 */
  flowStatus?: StatusFlowSpec;
  /** effectType='status' 时：按回合自动消退的时长（0 = 直到手动解除） */
  durationRounds?: number;
  /** effectType='status' 时：持续到目标方（施法者）下一次回合开始（如剑刃防护「直到你的下一回合」） */
  untilNextTurn?: boolean;
  /** untilNextTurn 时轮到施法者的第 N 个回合结束（1=下一回合，2=下下回合…） */
  turnCount?: number;
  /** effectType='check_modifier' 时：使用次数（0 = 状态型随状态过期，>0 = 次数型） */
  modifierUses?: number;
  /** effectType='zone' 时：待落地到沙盘的地形区域规格 */
  zone?: FlowCastZoneSpec;
  /** effectType='forced_move' 时：待落地的位移计划（宿主调 useForcedMove.executeForcedMove） */
  forcedMove?: ForcedMovePlanDraft;
  /** effectType='summon' 时：待落地的召唤规格（宿主调 summonLifecycle.instantiateSummons） */
  summon?: SummonPlan;
}

/** 流程施放完成回传（契约：CombatSession.onFlowResolved 消费） */
export interface FlowCastPayload {
  /** 法术 ID（反应窗口按 id 识别施法事件） */
  spellId?: string;
  spellName: string;
  castingTime?: string;
  /** 主目标受影响（豁免失败/被命中）；豁免成功或无效果节点时 false */
  success: boolean;
  effectType: 'damage' | 'heal' | 'status' | 'check_modifier' | 'advantage' | 'zone' | 'forced_move' | 'summon';
  /** 主目标数值（无效果时 0） */
  amount: number;
  targetResults: FlowCastTargetResult[];
  /** 先攻表格摘要文本 */
  summary: string;
  /** 专注类法术标记（成功施展时宿主声明专注状态） */
  concentration?: boolean;
}

interface Props {
  flow: FlowDefinition;
  spell: Spell;
  caster: Combatant;
  target: Combatant;
  allCombatants: Combatant[];
  combatantPositions?: Record<string, { col: number; row: number } | null | undefined> | null;
  /** 战斗记录 ID：注入后流程内检定（豁免/法术攻击）接入检定奖惩引擎（如灾祸术 -1d4） */
  recordId?: string;
  /** 范围施法输入（AoE 拾取步骤采集）：select_target 区域模式 / zone 节点 zoneCellsFromArea 消费 */
  areaInput?: FlowAreaInput | null;
  /** 本次施放实际消耗的法术位环级（升环缩放用，如 5 环位施 3 环火球）；卷轴/戏法缺省回落法术登记环位 */
  castSlotLevel?: number;
  /** 摘要中的目标标签覆盖（群体效果传「锁定 N 人：名字」，区域效果传「区域 x 格」）；缺省用主目标名 */
  targetsLabel?: string;
  /** UI 皮肤：dm=开发者向（节点日志/骰式细节）；player=引导向（单步聚焦/大输入框/通俗文案） */
  variant?: 'dm' | 'player';
  /** 材料成分评估（流程施放页顶部展示 + 阻止未满足时执行） */
  materialEvaluation?: MaterialEvaluation;
  onCraftMaterial?: (req: MaterialRequirement) => void;
  onCraftScroll?: () => void;
  onBack: () => void;
  onApplied: (payload: FlowCastPayload) => void;
}

/** 日志状态 → 展示色 */
const STATUS_STYLES: Record<FlowLogEntry['status'], string> = {
  success: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
  failure: 'text-red-400 bg-red-500/10 border-red-500/30',
  partial: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
  skipped: 'text-text-dark-muted light:text-text-light-muted bg-black/5 dark:bg-white/5 border-transparent',
};

export default function FlowRunStep({
  flow, spell, caster, target, allCombatants, combatantPositions, recordId, areaInput, targetsLabel, castSlotLevel,
  variant = 'dm',
  materialEvaluation, onCraftMaterial, onCraftScroll, onBack, onApplied,
}: Props) {
  const [log, setLog] = useState<FlowLogEntry[]>([]);
  const [ran, setRan] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 可选伤害类型（繁彩球等）：流程节点声明候选，执行前选择并覆写该节点配置
  const damageTypeChoice = useMemo(() => {
    for (const node of flow.nodes) {
      const opts = (node.config as Record<string, any> | undefined)?.damageTypeOptions;
      if (Array.isArray(opts) && opts.length > 0) {
        return {
          nodeId: node.id,
          options: opts.map((o: any) => ({
            value: String(o.value ?? ''),
            label: String(o.label ?? o.value ?? ''),
          })).filter((o: { value: string }) => o.value),
          defaultValue: String((node.config as Record<string, any>).damageType ?? opts[0]?.value ?? ''),
        };
      }
    }
    return null;
  }, [flow]);
  const [chosenDamageType, setChosenDamageType] = useState('');
  useEffect(() => {
    setChosenDamageType(damageTypeChoice?.defaultValue ?? '');
  }, [damageTypeChoice]);

  // 通用施法选项（变身术形态 / 降咒诅咒等）：节点声明 effectOptions，每项携带整段 config patch；
  // 支持两级——选项自身带 abilities 时再弹属性下拉，选中属性并入 patch（如降咒「该属性劣势」）。
  // 与 damageTypeOptions 互斥：effectOptions 优先。
  const effectChoice = useMemo(() => {
    for (const node of flow.nodes) {
      const opts = (node.config as Record<string, any> | undefined)?.effectOptions;
      if (Array.isArray(opts) && opts.length > 0) {
        return {
          nodeId: node.id,
          options: opts
            .map((o: any) => ({
              value: String(o?.value ?? ''),
              label: String(o?.label ?? o?.value ?? ''),
              patch: (o?.patch ?? {}) as Record<string, any>,
              abilities: Array.isArray(o?.abilities)
                ? o.abilities
                    .map((a: any) => ({ value: String(a?.value ?? ''), label: String(a?.label ?? a?.value ?? '') }))
                    .filter((a: { value: string }) => a.value)
                : [],
            }))
            .filter((o: { value: string }) => o.value),
        };
      }
    }
    return null;
  }, [flow]);
  const [chosenEffect, setChosenEffect] = useState('');
  const [chosenAbility, setChosenAbility] = useState('');
  const selectedEffect = useMemo(
    () => effectChoice?.options.find(o => o.value === chosenEffect) ?? null,
    [effectChoice, chosenEffect],
  );
  const effectAbilityOptions = selectedEffect?.abilities ?? [];
  useEffect(() => {
    setChosenEffect(effectChoice?.options[0]?.value ?? '');
  }, [effectChoice]);
  useEffect(() => {
    // 一级选项切换时，二级属性回到该项默认（无子选项则清空）
    setChosenAbility(effectAbilityOptions[0]?.value ?? '');
  }, [chosenEffect]);

  const effectiveFlow = useMemo<FlowDefinition>(() => {
    if (effectChoice && selectedEffect) {
      const patch: Record<string, any> = { ...selectedEffect.patch };
      if (selectedEffect.abilities.length > 0 && chosenAbility) {
        patch.advantageAbility = chosenAbility;
      }
      return {
        ...flow,
        nodes: flow.nodes.map(node => node.id === effectChoice.nodeId
          ? { ...node, config: { ...node.config, ...patch } }
          : node),
      };
    }
    if (!damageTypeChoice || !chosenDamageType) return flow;
    return {
      ...flow,
      nodes: flow.nodes.map(node => node.id === damageTypeChoice.nodeId
        ? { ...node, config: { ...node.config, damageType: chosenDamageType } }
        : node),
    };
  }, [flow, effectChoice, selectedEffect, chosenAbility, damageTypeChoice, chosenDamageType]);

  // 骰源：默认手动（现场投骰后输入）；关闭则全自动。ref 供 executeFlow 闭包读取最新值
  const [manualDice, setManualDice] = useState(true);
  const manualDiceRef = useRef(manualDice);
  useEffect(() => { manualDiceRef.current = manualDice; }, [manualDice]);

  // 悬停中的骰值请求：编译器暂停等输入，Promise resolve 后继续执行
  const [pendingReq, setPendingReq] = useState<FlowDiceRequest | null>(null);
  const pendingResolveRef = useRef<((v: number | number[] | null) => void) | null>(null);
  // 手动输入态（请求切换时重置）
  const [d20Input, setD20Input] = useState('');
  const [diceInputs, setDiceInputs] = useState<string[]>([]);
  useEffect(() => {
    setD20Input('');
    setDiceInputs(pendingReq?.count ? Array.from({ length: pendingReq.count }, () => '') : []);
  }, [pendingReq]);

  // 玩家视图的已完成骰值摘要（「豁免骰 14」「惩罚骰 3」），确认时记录
  const [rollHistory, setRollHistory] = useState<string[]>([]);
  const shortRollLabel = (req: FlowDiceRequest): string => {
    if (req.label) return req.label.replace(/骰$/, '');
    switch (req.purpose) {
      case 'save': return '豁免骰';
      case 'attack': return '攻击骰';
      case 'concentration': return '专注骰';
      default: return '效果骰';
    }
  };

  // 节点 ID → 标签（日志行标题）
  const nodeLabel = useMemo(() => {
    const m = new Map<string, string>();
    flow.nodes.forEach(n => m.set(n.id, n.label || n.id));
    return m;
  }, [flow]);

  // 主效果节点输出（apply_effect / scaled_effect，取最后执行的）
  const effectOutput = useMemo(() => {
    for (let i = log.length - 1; i >= 0; i--) {
      const t = log[i].nodeType;
      if (t === 'apply_effect' || t === 'scaled_effect') return log[i].data as Record<string, any> | undefined;
    }
    return undefined;
  }, [log]);

  // 全部效果节点输出：多 apply_effect 法术（如灾祸术「攻击-1d4 → 豁免-1d4」串联）
  // 每个节点的 results 都要独立落地，仅取最后一个会静默丢弃其余场景的奖惩实例
  const effectOutputs = useMemo(() => {
    return log
      .filter(l => l.nodeType === 'apply_effect' || l.nodeType === 'scaled_effect')
      .map(l => l.data as Record<string, any> | undefined)
      .filter((d): d is Record<string, any> => !!d);
  }, [log]);

  // 主数值效果：多节点法术（如「治疗 + 解除状态」）取最后一个伤害/治疗/临时生命/治疗池输出，
  // 避免摘要被后续的状态移除节点覆盖；无数值节点时回退到最后一个效果节点。
  const primaryOutput = useMemo(() => {
    const VALUE_TYPES = new Set(['damage', 'healing', 'temp_hp', 'healing_pool']);
    for (let i = effectOutputs.length - 1; i >= 0; i--) {
      if (VALUE_TYPES.has(effectOutputs[i].effectType)) return effectOutputs[i];
    }
    return effectOutput;
  }, [effectOutputs, effectOutput]);

  // 治疗池分配（群体医疗术）：编译器产出池上限与目标清单，分配量由 DM/玩家逐目标填写
  const [poolAlloc, setPoolAlloc] = useState<Record<string, string>>({});
  const poolResultRows = useMemo(() => {
    return effectOutputs
      .filter(o => o.effectType === 'healing_pool')
      .flatMap(o => (Array.isArray(o.results) ? o.results : []) as any[])
      .filter(r => !r.error);
  }, [effectOutputs]);
  const poolTotal = useMemo(() => {
    const out = effectOutputs.find(o => o.effectType === 'healing_pool');
    return typeof out?.poolTotal === 'number' ? out.poolTotal : 0;
  }, [effectOutputs]);
  const poolUsed = poolResultRows.reduce(
    (sum, r) => sum + Math.max(0, Math.floor(Number(poolAlloc[r.targetId] ?? 0) || 0)),
    0,
  );
  const poolRemaining = Math.max(0, poolTotal - poolUsed);
  const renderPoolPanel = () => {
    if (!ran || running || pendingReq || poolResultRows.length === 0) return null;
    return (
      <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium dark:text-text-dark light:text-text-light">治疗池分配</span>
          <span className={poolUsed > poolTotal ? 'text-red-400' : 'text-emerald-400'}>
            剩余 {poolRemaining} / {poolTotal}
          </span>
        </div>
        {poolResultRows.map((r: any) => (
          <div key={r.targetId} className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate dark:text-text-dark-muted light:text-text-light-muted">
              {r.targetName ?? r.targetId}（{r.oldHp}/{r.maxHp}）
            </span>
            <input
              type="number"
              min={0}
              value={poolAlloc[r.targetId] ?? ''}
              placeholder="0"
              onChange={(e) => setPoolAlloc(prev => ({ ...prev, [r.targetId]: e.target.value }))}
              className={inputCls}
            />
          </div>
        ))}
        {poolUsed > poolTotal && (
          <div className="text-[11px] text-red-400">分配总量超过治疗池上限</div>
        )}
      </div>
    );
  };


  const saveOutput = useMemo(() => {
    for (let i = log.length - 1; i >= 0; i--) {
      if (log[i].nodeType === 'saving_throw') return log[i].data as Record<string, any> | undefined;
    }
    return undefined;
  }, [log]);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    setPendingReq(null);
    pendingResolveRef.current = null;
    try {
      // 检定奖惩解析（灾祸术等 -1d4）：d20 输入后、结果宣布前，逐条弹奖惩骰输入框。
  // 惩罚恒强制计入；可选奖励（无开关 UI）在流程路径自动不启用。次数型在计入后立即消费。
  const resolveCheckModifierTotal = async (
    scene: 'spell_attack' | 'saving_throw',
    combatantId: string,
  ): Promise<number> => {
    if (!recordId) return 0;
    const rec = combatStore.get(recordId);
    const subject = rec?.combatants.find(c => c.id === combatantId) ?? null;
    if (!subject) return 0;
    const result = detectCheckModifiers({
      scene,
      combatant: subject,
      recordId,
      roundCtx: getCombatRoundCtx(recordId),
    });
    if (result.hits.length === 0) return 0;
    let total = 0;
    const appliedHits = [];
    for (const hit of result.hits) {
      if (!hit.enabled) continue;
      let values: number[] | undefined;
      if (hit.dice.count > 0 && hit.dice.sides > 0) {
        if (manualDiceRef.current) {
          const raw = await new Promise<number | number[] | null>(resolve => {
            pendingResolveRef.current = resolve;
            setPendingReq({
              purpose: 'effect',
              expr: `${hit.dice.count}d${hit.dice.sides}`,
              count: hit.dice.count,
              sides: hit.dice.sides,
              label: `${hit.label} ${hit.mode === 'penalty' ? '惩罚' : '奖励'}骰`,
            });
          });
          values = Array.isArray(raw) ? raw : undefined;
        }
        total += resolveModifierValue(hit, values);
      } else {
        total += resolveModifierValue(hit);
      }
      appliedHits.push(hit);
    }
    const refs = getAppliedModifierRefs({ hits: appliedHits, hasForced: false, hasOptional: false });
    if (refs.pendingIds.length > 0) {
      combatStore.consumePendingCheckModifiers(recordId, combatantId, refs.pendingIds);
    }
    return total;
  };

  const context: FlowExecutionContext = {
    casterId: caster.id,
    spellId: spell.id,
    targets: [target.id],
    results: new Map(),
    stateSnapshot: {},
    log: [],
    positions: combatantPositions,
    // 范围施法输入：区域模式在编译器内权威算格并写回 targets（单体流程此字段为空）
    area: areaInput ?? undefined,
    // 升环施法：实际消耗的法术位环级（scaled_effect spell_level 缩放）
    castSlotLevel: castSlotLevel,
    // 参战者身份映射：编译器按参战者解析豁免/AC/HP（NPC 免角色卡）
    combatants: Object.fromEntries(allCombatants.map(c => [c.id, c])),
    damageSource: { kind: 'spell', magical: true },
    modifierResolver: resolveCheckModifierTotal,
  };
      // 骰源：手动模式下每个检定/效果骰暂停等输入；自动模式直接回落编译器随机
      await flowCompiler.executeFlow(effectiveFlow, context, async (req) => {
        if (!manualDiceRef.current) return null;
        setLog([...context.log]);
        return new Promise<number | number[] | null>(resolve => {
          pendingResolveRef.current = resolve;
          setPendingReq(req);
        });
      });
      setPendingReq(null);
      pendingResolveRef.current = null;
      setLog([...context.log]);
      setRan(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  // ── 手动骰收数 ──
  const ABILITY_LABELS: Record<string, string> = {
    strength: '力量', dexterity: '敏捷', constitution: '体质', intelligence: '智力', wisdom: '感知', charisma: '魅力',
  };

  const resolvePending = (v: number | number[] | null) => {
    const resolve = pendingResolveRef.current;
    pendingResolveRef.current = null;
    setPendingReq(null);
    resolve?.(v);
  };

  const d20Valid = Number.isFinite(parseInt(d20Input, 10)) && parseInt(d20Input, 10) >= 1 && parseInt(d20Input, 10) <= 20;
  const diceValid = diceInputs.length > 0 && diceInputs.every(s => {
    const n = parseInt(s, 10);
    return Number.isFinite(n) && n >= 1 && n <= (pendingReq?.sides ?? 0);
  });

  const confirmD20 = () => {
    if (d20Valid) {
      if (variant === 'player' && pendingReq) setRollHistory(h => [...h, `${shortRollLabel(pendingReq)} ${d20Input}`]);
      resolvePending(parseInt(d20Input, 10));
    }
  };
  const confirmDice = () => {
    if (diceValid) {
      if (variant === 'player' && pendingReq) setRollHistory(h => [...h, `${shortRollLabel(pendingReq)} ${diceInputs.join(' + ')}`]);
      resolvePending(diceInputs.map(s => parseInt(s, 10)));
    }
  };
  // 「帮我掷/自动掷」：随机掷好并填入输入框，停在现场等用户按「确定」才继续。
  // 环节推进的确认权永远在用户手里，自动掷只代劳投骰本身。
  const autoFillPending = () => {
    if (!pendingReq) return;
    if (pendingReq.purpose === 'effect') {
      const count = pendingReq.count ?? 1;
      const sides = pendingReq.sides ?? 6;
      setDiceInputs(Array.from({ length: count }, () => String(1 + Math.floor(Math.random() * sides))));
    } else {
      setD20Input(String(1 + Math.floor(Math.random() * 20)));
    }
  };

  const pendingTitle = (() => {
    if (!pendingReq) return '';
    switch (pendingReq.purpose) {
      case 'save':
        return `${pendingReq.targetName ?? '目标'} ${ABILITY_LABELS[pendingReq.ability ?? ''] ?? pendingReq.ability ?? ''}豁免${pendingReq.dc != null ? ` vs DC ${pendingReq.dc}` : ''}`;
      case 'attack':
        return `法术攻击${pendingReq.targetName ? ` → ${pendingReq.targetName}` : ''}${pendingReq.ac != null ? ` vs AC ${pendingReq.ac}` : ''}`;
      case 'concentration':
        return `专注检定${pendingReq.dc != null ? ` vs DC ${pendingReq.dc}` : ''}`;
      case 'effect':
        return pendingReq.label
          ?? `效果骰 ${pendingReq.expr ?? ''}（${pendingReq.count ?? 0} 颗 d${pendingReq.sides ?? '?'}）`;
      default:
        return '';
    }
  })();

  const inputCls = 'w-20 rounded-lg px-2 py-1.5 text-sm text-center dark:bg-bg-dark light:bg-bg-light-2 dark:border-border-dark light:border-border-light border dark:text-text-dark light:text-text-light';

  const handleApply = () => {
    if (poolUsed > poolTotal && poolTotal > 0) {
      setError(`治疗池分配总量 ${poolUsed} 超过上限 ${poolTotal}`);
      return;
    }
    const saveResults: any[] = Array.isArray(saveOutput?.results) ? saveOutput.results : [];
    // 豁免成功且未配置半伤时，该目标不应用效果；半伤时仍应用减半后的结果。
    // 半伤开关跟随效果节点自身 config（apply_effect / scaled_effect output 均携带），
    // 豁免节点 output 不含此字段——此前误读 saveOutput 导致豁免成功者被整条过滤（HP 未扣）。
    const isNegated = (targetId: string, halfOnSave: boolean) => {
      const save = saveResults.find(r => r.targetId === targetId);
      return !!save?.success && !halfOnSave;
    };
    const targetResults: FlowCastTargetResult[] = effectOutputs.flatMap(output => {
      const effectResults: any[] = Array.isArray(output?.results) ? output.results : [];
      const halfOnSave = output?.halfDamageOnSave === true;
      return effectResults
        .filter(r => !r.error && r.effectApplied && !isNegated(r.targetId, halfOnSave))
        .map(r => {
          const isPool = typeof r.poolTotal === 'number';
          const rawOldHp = typeof r.oldHp === 'number' ? r.oldHp : 0;
          const rawMaxHp = typeof r.maxHp === 'number' ? r.maxHp : rawOldHp;
          const alloc = isPool
            ? Math.min(
                Math.max(0, Math.floor(Number(poolAlloc[r.targetId] ?? 0) || 0)),
                Math.max(0, rawMaxHp - rawOldHp),
              )
            : 0;
          return {
          combatantId: r.targetId,
          name: r.targetName,
          effectType: r.effectType as 'damage' | 'healing' | 'temp_hp' | 'status' | 'check_modifier' | 'advantage' | 'weapon_buff' | 'zone' | 'forced_move' | 'summon',
          effectValue: isPool ? alloc : r.effectValue as number,
          finalValue: isPool ? alloc : (r.finalValue ?? r.effectValue) as number,
          oldHp: typeof r.oldHp === 'number' ? r.oldHp : undefined,
          maxHp: typeof r.maxHp === 'number' ? r.maxHp : undefined,
          poolTotal: typeof r.poolTotal === 'number' ? r.poolTotal : undefined,
          damageType: r.damageType ?? null,
          affinitySummary: r.affinitySummary,
          notes: Array.isArray(r.notes) ? r.notes : [],
          newHp: isPool ? rawOldHp + alloc : r.newHp as number,
          tempAbsorbed: typeof r.tempAbsorbed === 'number' ? r.tempAbsorbed : 0,
          statusId: typeof r.statusId === 'string' ? r.statusId : undefined,
          statusName: typeof r.statusName === 'string' ? r.statusName : undefined,
          removedStatusIds: Array.isArray(r.removedStatusIds) ? (r.removedStatusIds as string[]) : undefined,
          statusEffects: Array.isArray(r.statusEffects) ? (r.statusEffects as Effect[]) : undefined,
          flowStatus: r.flowStatus && typeof r.flowStatus === 'object' ? (r.flowStatus as StatusFlowSpec) : undefined,
          durationRounds: typeof r.durationRounds === 'number' ? r.durationRounds : undefined,
          untilNextTurn: r.untilNextTurn === true,
          turnCount: typeof r.turnCount === 'number' ? r.turnCount : undefined,
          modifierUses: typeof r.modifierUses === 'number' ? r.modifierUses : undefined,
          zone: r.zone && typeof r.zone === 'object' ? (r.zone as FlowCastZoneSpec) : undefined,
          forcedMove: r.forcedMove && typeof r.forcedMove === 'object' ? (r.forcedMove as ForcedMovePlanDraft) : undefined,
          summon: r.summon && typeof r.summon === 'object' ? (r.summon as SummonPlan) : undefined,
          };
        })
        .filter(tr => !(typeof tr.poolTotal === 'number' && tr.finalValue <= 0));
    });

    const mainEffect = primaryOutput && Array.isArray(primaryOutput.results)
      ? (primaryOutput.results as any[]).find(r => r.targetId === target.id) ?? (primaryOutput.results as any[])[0]
      : undefined;
    const mainSave = saveResults.find((r: any) => r.targetId === target.id);
    const mainHalfOnSave = primaryOutput?.halfDamageOnSave === true;
    const mainNegated = !!mainSave?.success && !mainHalfOnSave;
    const success = saveOutput
      ? (mainSave ? (!mainSave.success || mainHalfOnSave) : true)
      : !!mainEffect?.effectApplied;
    const effectType: 'damage' | 'heal' | 'status' | 'check_modifier' | 'advantage' | 'zone' | 'forced_move' | 'summon' =
      primaryOutput?.effectType === 'healing' ? 'heal' as const
      : primaryOutput?.effectType === 'healing_pool' ? 'heal' as const
      : primaryOutput?.effectType === 'temp_hp' ? 'heal' as const
      : primaryOutput?.effectType === 'status' ? 'status' as const
      : primaryOutput?.effectType === 'check_modifier' ? 'check_modifier' as const
      : primaryOutput?.effectType === 'advantage' ? 'advantage' as const
      : primaryOutput?.effectType === 'weapon_buff' ? 'status' as const
      : primaryOutput?.effectType === 'zone' ? 'zone' as const
      : primaryOutput?.effectType === 'forced_move' ? 'forced_move' as const
      : primaryOutput?.effectType === 'summon' ? 'summon' as const
      : 'damage' as const;

    // 摘要（先攻表格单元格宽度有限，保持一行紧凑；《》【】为渲染器标记：法术名/数值高亮）
    const parts: string[] = [];
    if (mainSave) {
      parts.push(mainSave.success ? '豁免通过' : '豁免失败');
    }
    const poolMainResult = primaryOutput?.effectType === 'healing_pool'
      ? targetResults.find(t => t.combatantId === (mainEffect?.targetId ?? target.id)) ?? targetResults[0]
      : undefined;
    if (poolMainResult) {
      parts.push(`分配【${poolMainResult.finalValue}】生命，HP【${poolMainResult.oldHp}→${poolMainResult.newHp}】`);
    } else if (mainEffect?.effectType === 'temp_hp' && !mainEffect.error && !mainNegated) {
      parts.push(`获得临时生命【${mainEffect.finalValue ?? 0}】，现有 ${mainEffect.tempHpBefore ?? 0}→${mainEffect.tempHpAfter ?? mainEffect.finalValue ?? 0}`);
    } else if (mainEffect && !mainEffect.error && !mainNegated && effectType === 'status') {
      const desc = typeof mainEffect.message === 'string' && mainEffect.message
        ? mainEffect.message
        : `附加状态【${mainEffect.statusName ?? ''}】`;
      parts.push(desc);
    } else if (mainEffect && !mainEffect.error && !mainNegated && effectType === 'check_modifier') {
      // 奖惩摘要：次数型标注剩余次数来源，状态型只报附加
      const desc = typeof mainEffect.message === 'string' && mainEffect.message
        ? mainEffect.message
        : `附加检定奖惩【${mainEffect.statusName ?? ''}】`;
      const usesLabel = typeof mainEffect.modifierUses === 'number' && mainEffect.modifierUses > 0
        ? `（${mainEffect.modifierUses} 次）`
        : '';
      parts.push(`${desc}${usesLabel}`);
    } else if (mainEffect && !mainEffect.error && !mainNegated && effectType === 'advantage') {
      const desc = typeof mainEffect.message === 'string' && mainEffect.message
        ? mainEffect.message
        : `附加优劣势【${mainEffect.statusName ?? ''}】`;
      parts.push(desc);
    } else if (mainEffect && !mainEffect.error && !mainNegated && effectType === 'zone') {
      const desc = typeof mainEffect.message === 'string' && mainEffect.message
        ? mainEffect.message
        : '区域生成';
      parts.push(desc);
    } else if (mainEffect && !mainEffect.error && !mainNegated && effectType === 'forced_move') {
      const desc = typeof mainEffect.message === 'string' && mainEffect.message
        ? mainEffect.message
        : '强制位移裁决';
      parts.push(desc);
    } else if (mainEffect && !mainEffect.error && !mainNegated && effectType === 'summon') {
      const desc = typeof mainEffect.message === 'string' && mainEffect.message
        ? mainEffect.message
        : '召唤生物';
      parts.push(desc);
    } else if (mainEffect && !mainEffect.error && !mainNegated) {
      const finalValue = mainEffect.finalValue ?? mainEffect.effectValue;
      const affinityLabel = mainEffect.affinitySummary === 'immunity'
        ? '免疫'
        : mainEffect.affinitySummary === 'both'
          ? '抗性+易伤'
          : mainEffect.affinitySummary === 'resistance'
            ? '抗性'
            : mainEffect.affinitySummary === 'vulnerability'
              ? '易伤'
              : '';
      const valueText = finalValue !== mainEffect.effectValue
        ? `${mainEffect.effectValue}→${finalValue}`
        : `${finalValue}`;
      const halfLabel = mainEffect.halved ? '，豁免半伤' : '';
      const tempLabel = mainEffect.tempAbsorbed > 0 ? `，临时HP吸收${mainEffect.tempAbsorbed}` : '';
      parts.push(`【${valueText}】${effectType === 'damage' ? '伤害' : '生命'}，HP【${mainEffect.oldHp}→${mainEffect.newHp}】${affinityLabel ? `，${affinityLabel}` : ''}${halfLabel}${tempLabel}`);
    } else if (mainNegated) {
      parts.push('无效');
    }
    const summary = `《${spell.name}》→ ${targetsLabel ?? target.name}：${parts.join('，')}`;

    onApplied({
      spellId: spell.id,
      spellName: spell.name,
      castingTime: spell.castingTime,
      success,
      effectType,
      amount: success ? (poolMainResult?.finalValue ?? mainEffect?.finalValue ?? mainEffect?.effectValue ?? 0) : 0,
      targetResults,
      summary,
      concentration: spell.concentration === true,
    });
  };

  // ── 可选伤害类型选择器（繁彩球等）──
  const damageTypePicker = damageTypeChoice ? (
    <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light">
      <span className="dark:text-text-dark-muted light:text-text-light-muted shrink-0">伤害类型</span>
      <select
        value={chosenDamageType}
        onChange={e => setChosenDamageType(e.target.value)}
        disabled={running}
        className="flex-1 rounded-md border px-2 py-1 dark:bg-bg-dark light:bg-bg-light-2 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
      >
        {damageTypeChoice.options.map(o => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  ) : null;

  // ── 通用施法选项选择器（变身术形态 / 降咒诅咒等；两级：选项 + 属性）──
  const castOptionPicker = effectChoice ? (
    <div className="flex flex-col gap-2 rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light">
      <label className="flex items-center gap-2">
        <span className="dark:text-text-dark-muted light:text-text-light-muted shrink-0">效果选项</span>
        <select
          value={chosenEffect}
          onChange={e => setChosenEffect(e.target.value)}
          disabled={running}
          className="flex-1 rounded-md border px-2 py-1 dark:bg-bg-dark light:bg-bg-light-2 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
        >
          {effectChoice.options.map(o => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>
      {effectAbilityOptions.length > 0 && (
        <label className="flex items-center gap-2">
          <span className="dark:text-text-dark-muted light:text-text-light-muted shrink-0">属性</span>
          <select
            value={chosenAbility}
            onChange={e => setChosenAbility(e.target.value)}
            disabled={running}
            className="flex-1 rounded-md border px-2 py-1 dark:bg-bg-dark light:bg-bg-light-2 dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light"
          >
            {effectAbilityOptions.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  ) : damageTypePicker;

  // ── 玩家引导视图：单步聚焦 + 通俗文案 + 大输入框 ──
  // 文案规则：说「谁要做什么、难度多少、请投什么骰」，隐藏节点/骰式/编译器术语
  if (variant === 'player') {
    const ABILITY_NAMES: Record<string, string> = {
      strength: '力量', dexterity: '敏捷', constitution: '体质',
      intelligence: '智力', wisdom: '感知', charisma: '魅力',
    };
    // 当前请求的引导文案（主标题 + 副说明 + 骰种）
    const guide = (() => {
      if (!pendingReq) return null;
      switch (pendingReq.purpose) {
        case 'save':
          return {
            title: `${pendingReq.targetName ?? '目标'} 需要进行${ABILITY_NAMES[pendingReq.ability ?? ''] ?? ''}豁免`,
            sub: `难度等级 DC ${pendingReq.dc ?? '?'}`,
            die: 'd20',
            hint: `投掷一颗 d20，把点数填进输入框（{目标}的豁免加值会自动计入）`,
          };
        case 'attack':
          return {
            title: `${caster.name} 对 ${pendingReq.targetName ?? '目标'} 发起法术攻击`,
            sub: `目标防御 AC ${pendingReq.ac ?? '?'}`,
            die: 'd20',
            hint: '投掷一颗 d20，把点数填进输入框',
          };
        case 'concentration':
          return {
            title: `${caster.name} 需要进行专注检定`,
            sub: `难度 DC ${pendingReq.dc ?? '?'}`,
            die: 'd20',
            hint: '投掷一颗 d20，把点数填进输入框',
          };
        default:
          return {
            title: pendingReq.label ?? '投掷法术效果骰',
            sub: `骰组 ${pendingReq.expr ?? ''}${(pendingReq.count ?? 0) > 1 ? `（共 ${pendingReq.count} 颗，逐颗输入）` : ''}`,
            die: `d${pendingReq.sides ?? '?'}`,
            hint: (pendingReq.count ?? 0) > 1 ? `投掷 ${pendingReq.count} 颗 d${pendingReq.sides}，逐颗填入` : `投掷一颗 d${pendingReq.sides}，把点数填进输入框`,
          };
      }
    })();
    // 施法结果摘要（玩家可懂结论，替代节点日志）
    const outcomeLines: string[] = [];
    for (const entry of log) {
      const data = entry.data as Record<string, any> | undefined;
      if (Array.isArray(data?.results) && data.results.some((r: any) => r.dc !== undefined)) {
        for (const r of data.results) {
          if (r.error) continue;
          outcomeLines.push(`${r.targetName} 豁免${r.success ? '通过' : '失败'}（${r.d20Roll} + ${r.saveBonus}${r.modifierTotal ? ` − ${Math.abs(r.modifierTotal)}` : ''} = ${r.total} vs DC ${r.dc}）`);
        }
      }
      if (data?.attackTotal !== undefined) {
        outcomeLines.push(`${caster.name} 的攻击${data.hit ? '命中' : '未命中'}（d20 ${data.d20Roll} = ${data.attackTotal} vs AC ${data.targetAC}）`);
      }
    }
    const bigInputCls = 'w-28 rounded-xl border-2 border-primary px-3 py-3 text-2xl text-center font-semibold text-text-dark light:text-text-light dark:bg-bg-dark light:bg-bg-light-2 focus:outline-none focus:ring-2 focus:ring-primary/40';

    return (
      <div className="space-y-4">
        {/* 施法标题 */}
        <div className="text-center space-y-1 pt-1">
          <div className="text-lg font-semibold dark:text-text-dark light:text-text-light">{spell.name}</div>
          <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">{caster.name} 正在施展</div>
        </div>

        {materialEvaluation && !materialEvaluation.satisfied && (
          <SpellMaterialPanel evaluation={materialEvaluation} spellName={spell.name} onCraftMaterial={onCraftMaterial} compact />
        )}

        {castOptionPicker}

        {/* 未开始：大按钮 */}
        {!ran && !running && (
          <div className="space-y-2">
            <button
              onClick={handleRun}
              disabled={materialEvaluation ? !materialEvaluation.satisfied : false}
              className="w-full rounded-xl px-4 py-4 text-lg font-semibold bg-primary text-white hover:bg-primary/90 disabled:opacity-50"
            >
              开始施法
            </button>
            <button onClick={onBack} className="w-full rounded-lg px-3 py-2 text-sm border dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:bg-black/5 dark:hover:bg-white/5">
              返回
            </button>
          </div>
        )}

        {running && !pendingReq && (
          <div className="text-center py-6 text-sm dark:text-text-dark-muted light:text-text-light-muted">施法进行中…</div>
        )}

        {/* 当前步骤大卡片 */}
        {pendingReq && guide && (
          <div className="rounded-2xl border-2 border-primary/50 bg-primary/5 p-5 space-y-4 text-center">
            <div className="text-xl font-semibold dark:text-text-dark light:text-text-light">{guide.title}</div>
            <div className="text-sm text-primary font-medium">{guide.sub}</div>
            <div className="text-sm dark:text-text-dark light:text-text-light pt-1">
              请投掷 <span className="font-bold">{guide.die}</span> 并输入结果
            </div>
            {pendingReq.purpose === 'effect' ? (
              <div className="flex items-center justify-center gap-3 flex-wrap">
                {diceInputs.map((v, i) => (
                  <input
                    key={i}
                    type="number"
                    min={1}
                    max={pendingReq.sides}
                    value={v}
                    onChange={e => setDiceInputs(arr => arr.map((x, j) => (j === i ? e.target.value : x)))}
                    onKeyDown={e => { if (e.key === 'Enter') confirmDice(); }}
                    placeholder={`d${pendingReq.sides}`}
                    autoFocus={i === 0}
                    className={bigInputCls}
                  />
                ))}
              </div>
            ) : (
              <div className="flex justify-center">
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={d20Input}
                  onChange={e => setD20Input(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') confirmD20(); }}
                  placeholder={guide.die}
                  autoFocus
                  className={bigInputCls}
                />
              </div>
            )}
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">{guide.hint}</div>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={pendingReq.purpose === 'effect' ? confirmDice : confirmD20}
                disabled={pendingReq.purpose === 'effect' ? !diceValid : !d20Valid}
                className="rounded-xl px-8 py-2.5 text-base font-semibold bg-primary text-white hover:bg-primary/90 disabled:opacity-40"
              >
                确定
              </button>
              <button
                onClick={autoFillPending}
                className="rounded-lg px-4 py-2 text-sm border dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:bg-black/5 dark:hover:bg-white/5"
              >
                帮我掷
              </button>
            </div>
          </div>
        )}

        {/* 已完成骰值摘要 */}
        {rollHistory.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap justify-center">
            {rollHistory.map((h, i) => (
              <span key={i} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs bg-emerald-500/10 text-emerald-500 border border-emerald-500/30">
                <Check className="w-3 h-3" />{h}
              </span>
            ))}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg p-2.5 text-xs text-red-400 bg-red-500/10 border border-red-500/30">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-all">{error}</span>
          </div>
        )}

        {/* 施法结果 + 完成按钮 */}
        {ran && !running && !pendingReq && (
          <div className="space-y-3">
            <div className="rounded-xl border border-primary/40 bg-primary/5 p-4 space-y-1.5 text-center">
              <div className="text-sm font-semibold dark:text-text-dark light:text-text-light">施法完成</div>
              {outcomeLines.length > 0 ? (
                outcomeLines.map((l, i) => (
                  <div key={i} className="text-xs dark:text-text-dark-muted light:text-text-light-muted">{l}</div>
                ))
              ) : (
                <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">效果已结算</div>
              )}
            </div>
            {renderPoolPanel()}
            <button
              onClick={handleApply}
              className="w-full rounded-xl px-4 py-3.5 text-base font-semibold bg-primary text-white hover:bg-primary/90"
            >
              完成施法
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* 流程卡片头 */}
      <div className="flex items-center gap-2 rounded-lg p-2.5 border dark:bg-bg-dark light:bg-bg-light-2 dark:border-border-dark/50 light:border-border-light/50">
        <Workflow className="w-4 h-4 text-primary shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium dark:text-text-dark light:text-text-light truncate">{flow.name}</div>
          <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
            {flow.nodes.length} 节点 · {flow.edges.length} 边{flow.publishedVersion ? ` · v${flow.publishedVersion}` : ''}
          </div>
        </div>
      </div>

      {spell.components?.material && materialEvaluation && (
        <SpellMaterialPanel
          evaluation={materialEvaluation}
          spellName={spell.name}
          onCraftMaterial={onCraftMaterial}
          onCraftScroll={onCraftScroll}
          compact
        />
      )}

      {castOptionPicker}

      {/* 手动掷骰开关（默认开：现场投骰后输入；关 = 全自动随机） */}
      <label className="flex items-center gap-1.5 text-xs dark:text-text-dark-muted light:text-text-light-muted cursor-pointer select-none">
        <input
          type="checkbox"
          checked={manualDice}
          onChange={e => setManualDice(e.target.checked)}
          disabled={running}
        />
        手动掷骰（现场投骰后输入，每个检定/效果骰暂停确认）
      </label>

      {/* 执行 / 重跑 */}
      <div className="flex items-center gap-2">
        <button
          onClick={handleRun}
          disabled={running || (materialEvaluation ? !materialEvaluation.satisfied : false)}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium bg-primary text-white hover:bg-primary/90 disabled:opacity-50"
        >
          <Play className="w-4 h-4" />
          {running ? '执行中…' : ran ? '重新执行' : '执行流程'}
        </button>
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm border dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:bg-black/5 dark:hover:bg-white/5"
        >
          <ChevronLeft className="w-4 h-4" />
          返回
        </button>
      </div>

      {/* 悬停骰值请求：现场投骰后输入，或点自动掷交给编译器随机 */}
      {pendingReq && (
        <div className="rounded-lg p-3 border border-primary/40 bg-primary/5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium dark:text-text-dark light:text-text-light">
            <Dices className="w-4 h-4 text-primary shrink-0" />
            <span>{pendingTitle}</span>
            <span className="dark:text-text-dark-muted light:text-text-light-muted font-normal">—— 现场投骰后输入</span>
          </div>
          {pendingReq.purpose === 'effect' ? (
            <div className="flex items-center gap-2 flex-wrap">
              {diceInputs.map((v, i) => (
                <input
                  key={i}
                  type="number"
                  min={1}
                  max={pendingReq.sides}
                  value={v}
                  onChange={e => setDiceInputs(arr => arr.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder={`d${pendingReq.sides}`}
                  autoFocus={i === 0}
                  className={inputCls}
                />
              ))}
              <button
                onClick={confirmDice}
                disabled={!diceValid}
                className="rounded-lg px-3 py-1.5 text-xs font-medium bg-primary text-white hover:bg-primary/90 disabled:opacity-50"
              >
                确认
              </button>
              <button
                onClick={autoFillPending}
                className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:bg-black/5 dark:hover:bg-white/5"
              >
                <Dices className="w-3.5 h-3.5" />
                自动掷
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={20}
                value={d20Input}
                onChange={e => setD20Input(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') confirmD20(); }}
                placeholder="d20"
                autoFocus
                className={inputCls}
              />
              <button
                onClick={confirmD20}
                disabled={!d20Valid}
                className="rounded-lg px-3 py-1.5 text-xs font-medium bg-primary text-white hover:bg-primary/90 disabled:opacity-50"
              >
                确认
              </button>
              <button
                onClick={autoFillPending}
                className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:bg-black/5 dark:hover:bg-white/5"
              >
                <Dices className="w-3.5 h-3.5" />
                自动掷
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg p-2.5 text-xs text-red-400 bg-red-500/10 border border-red-500/30">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="break-all">{error}</span>
        </div>
      )}

      {/* 执行日志（逐节点） */}
      {ran && log.length === 0 && !error && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted p-2.5 rounded-lg border border-dashed dark:border-border-dark light:border-border-light">
          流程无可执行节点（检查 cast_start 入口与边连接）
        </div>
      )}
      {log.map((entry, i) => {
        const data = entry.data as Record<string, any> | undefined;
        return (
          <div key={`${entry.nodeId}-${i}`} className={`rounded-lg p-2.5 border text-xs space-y-1.5 ${STATUS_STYLES[entry.status]}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{nodeLabel.get(entry.nodeId) ?? entry.nodeId}</span>
              <span className="text-[10px] opacity-70">{entry.status}</span>
            </div>
            {entry.message && <div className="opacity-80">{entry.message}</div>}
            {/* 豁免逐目标明细 */}
            {Array.isArray(data?.results) && data.results.some((r: any) => r.dc !== undefined) && (
              <div className="space-y-1 opacity-90">
                {data.results.map((r: any, j: number) => (
                  <div key={j} className="flex items-center justify-between gap-2">
                    <span>{r.error ? `${r.targetId}: ${r.error}` : `${r.targetName} d20 ${r.d20Roll}+${r.saveBonus}=${r.total} vs DC ${r.dc}`}</span>
                    <span className="font-medium">{r.success ? '通过' : '失败'}</span>
                  </div>
                ))}
              </div>
            )}
            {/* 分级取值明细 */}
            {data?.scaleSource && (
              <div className="opacity-90">
                缩放：{data.scaleSource} → 档位 {data.matchedTier?.value}
                {(data.dice?.values?.length ?? 0) > 0 && ` · 骰值 [${data.dice.values.join(', ')}]${data.dice.bonus ? `+${data.dice.bonus}` : ''}${data.dice.manual ? '（手动）' : ''}`}
              </div>
            )}
            {/* 骰值明细（apply_effect 无缩放时） */}
            {!data?.scaleSource && (data?.dice?.values?.length ?? 0) > 0 && (
              <div className="opacity-90">骰值 [{data.dice.values.join(', ')}]{data.dice.bonus ? `+${data.dice.bonus}` : ''}{data.dice.manual ? '（手动）' : ''}</div>
            )}
            {/* 多类型伤害分量骰值 */}
            {Array.isArray(data?.diceList) && data.diceList.length > 0 && (
              <div className="space-y-1 opacity-90">
                {data.diceList.map((d: any, j: number) => (
                  <div key={j}>
                    {d.type ?? '未声明类型'} {d.expression ?? ''}
                    {Array.isArray(d.values) && d.values.length > 0 ? ` · 骰值 [${d.values.join(', ')}]` : ''}
                    {d.bonus ? `+${d.bonus}` : ''}
                  </div>
                ))}
              </div>
            )}
            {/* HP 变更明细 */}
            {Array.isArray(data?.results) && data.results.some((r: any) => r.newHp !== undefined) && (
              <div className="space-y-1 opacity-90">
                {data.results.filter((r: any) => !r.error).map((r: any, j: number) => (
                  <div key={j} className="flex items-center justify-between gap-2">
                    <span>{r.targetName}</span>
                    <span className="font-medium">{r.oldHp} → {r.newHp}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {renderPoolPanel()}
      {/* 确认应用：HP 回写交宿主 */}
      <button
        onClick={handleApply}
        disabled={!ran || running}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
      >
        <Check className="w-4 h-4" />
        确认应用{primaryOutput
          ? `（${
              primaryOutput.effectType === 'healing' || primaryOutput.effectType === 'temp_hp'
                ? '治疗'
                : primaryOutput.effectType === 'healing_pool' ? '治疗池' : '伤害'
            } ${primaryOutput.matchedTier?.value ?? primaryOutput.value ?? ''}）`
          : '（无效果节点，仅记录）'}
      </button>
    </div>
  );
}
