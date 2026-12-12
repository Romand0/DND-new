import { useState, useRef } from 'react';
import combatStore from '@/data/combatStore';
import { getCombatantAffinities } from '@/data/combatAffinities';
import {
  resolveManualDamage,
  type ManualAttackSource,
  type ManualWeaponTraits,
} from '@/data/manualDamage';
import {
  formatManualRollSummary,
  normalizeManualAttackCount,
  resolveManualAttackRoll,
} from '@/data/manualAttack';
import { resolveManualSave } from '@/data/manualSave';
import { manualRecordDefaults } from '@/components/combat/manualRecordTemplates';
import manualMemoryStore, { type ManualMemory, type ManualMemoryFields, type ManualMemoryStep } from '@/data/manualMemoryStore';
import { computeSaveBonus } from '@/lib/saveBonus';
import { characterStore } from '@/data/characterStore';
import battlegroundStore from '@/data/battlegroundStore';
import { findTokenPos } from '@/data/zoneRules';
import { buildManualZone } from '@/data/manualZone';
import statusLibrary from '@/data/statusLibrary';
import { applyManualStatus, removeManualStatus } from '@/data/manualStatus';
import type { AoeShape } from '@/data/aoeShapes';
import type { Bearing } from '@/data/battleGeometry';
import type { ZoneType } from '@/types/battleground';
import type { CombatRecord, Combatant, ManualActionCost, ManualFeatureContext, ManualMode, ManualRecordType, ManualStatusMode, OperationLogEntry } from '@/types/combat';
import type { AbilityKey } from '@/types/character';
import type { DamageApplication, DamageApplyResult, HealApplyResult } from '@/types/damage';

// 手动攻击方式是自由文本，按关键词启发式判定远程（只影响观众端动画形态：飞矢 vs 冲刺）
const RANGED_HINT = /(弓|弩|射击|投掷|标枪|飞斧|飞锤|箭)/;

export interface UseManualRecordProps {
  selectedCell: { round: number; combatantId: string } | null;
  setSelectedCell: (v: { round: number; combatantId: string } | null) => void;
  canUseAction: (id: string) => boolean;
  canUseBonusAction: (id: string) => boolean;
  canUseReaction: (id: string) => boolean;
  consumeCombatantAction: (id: string) => void;
  consumeCombatantBonusAction: (id: string) => void;
  consumeCombatantReaction: (id: string) => void;
  getEffectiveAc: (c: any) => number;
  handleApplyDamage: (event: DamageApplication) => DamageApplyResult | null;
  handleApplyHealing: (targetId: string, amount: number) => HealApplyResult | null;
  /** 统一记录入口（放映写表格 / 模拟写日志） */
  recordOperation: (
    combatantId: string | null,
    text: string,
    kind: OperationLogEntry['kind'],
    detail?: string,
    writeCellOverride?: { round: number; combatantId: string } | null,
  ) => void;
}

export function useManualRecord(record: CombatRecord | null, props: UseManualRecordProps) {
  const {
    selectedCell, setSelectedCell,
    canUseAction, canUseBonusAction, canUseReaction,
    consumeCombatantAction, consumeCombatantBonusAction, consumeCombatantReaction,
    getEffectiveAc, handleApplyDamage, handleApplyHealing, recordOperation,
  } = props;

  const [manualRecordOpen, setManualRecordOpen] = useState(false);
  const [manualRecordType, setManualRecordTypeState] = useState<ManualRecordType | null>(null);
  const [manualTargetId, setManualTargetId] = useState('');
  const [manualAttackMethod, setManualAttackMethod] = useState('');
  const [manualDamage, setManualDamage] = useState('');
  const [manualIsKill, setManualIsKill] = useState(false);
  const [manualHealMethod, setManualHealMethod] = useState('');
  const [manualHealAmount, setManualHealAmount] = useState('');
  const [manualD20, setManualD20] = useState('');
  const [manualD20Second, setManualD20Second] = useState('');
  const [manualAttackBonus, setManualAttackBonus] = useState('0');
  const [manualRollMode, setManualRollMode] = useState<ManualMode>('none');
  const [manualCrit, setManualCrit] = useState(false);
  const [manualActionCost, setManualActionCost] = useState<ManualActionCost>('action');
  const [manualAttackCount, setManualAttackCount] = useState('1');
  const [manualDamageType, setManualDamageType] = useState('');
  const [manualAttackSource, setManualAttackSource] = useState<ManualAttackSource>('weapon');
  // 豁免模板：目标豁免属性 / DC / 加值覆盖（空 = 按目标角色卡或属性快照自动算）/ 成功减半
  const [manualSaveAbility, setManualSaveAbility] = useState<AbilityKey>('dexterity');
  const [manualSaveDc, setManualSaveDc] = useState('');
  const [manualSaveBonusOverride, setManualSaveBonusOverride] = useState('');
  const [manualHalfOnSave, setManualHalfOnSave] = useState(true);
  // 范围施法：多选目标 + 逐目标豁免骰值
  const [manualRangeTargetIds, setManualRangeTargetIds] = useState<string[]>([]);
  const [manualRangeRolls, setManualRangeRolls] = useState<Record<string, string>>({});
  // 区域施法：几何形状/尺寸/朝向 + 区域类型/持续/可移动/魔法
  const [manualZoneShape, setManualZoneShape] = useState<AoeShape>('sphere');
  const [manualZoneSizeFt, setManualZoneSizeFt] = useState('20');
  const [manualZoneDirection, setManualZoneDirection] = useState<Bearing>('E');
  const [manualZoneType, setManualZoneType] = useState<ZoneType>('custom');
  const [manualZoneDurationRounds, setManualZoneDurationRounds] = useState('0');
  const [manualZoneMovable, setManualZoneMovable] = useState(false);
  const [manualZoneMagical, setManualZoneMagical] = useState(true);
  // 状态/条件：附加或解除 / 状态定义 ID / 持续回合（0=至手动解除）
  const [manualStatusMode, setManualStatusMode] = useState<ManualStatusMode>('apply');
  const [manualStatusKey, setManualStatusKey] = useState('');
  const [manualStatusDurationRounds, setManualStatusDurationRounds] = useState('0');
  // 内联豁免门（伤害/状态模板）：先掷豁免，再按成功/失败决定后果
  const [manualGateEnabled, setManualGateEnabled] = useState(false);
  const [manualGateD20, setManualGateD20] = useState('');
  const [manualGateD20Second, setManualGateD20Second] = useState('');
  const [manualGateRollMode, setManualGateRollMode] = useState<ManualMode>('none');
  // 声明会话：同一技能可连续叠加多个模板步骤，立即生效并保持弹窗；仅「结束声明」时收尾。
  // 资源在首个落账步骤扣除，后续步骤强制不消耗，避免同一技能重复扣费。
  const [manualDeclarationSteps, setManualDeclarationSteps] = useState(0);
  // 高级选项：武器材质显式指定（null = 按攻击方式自动推断）
  const [manualWeaponTraits, setManualWeaponTraits] = useState<ManualWeaponTraits>({
    magical: null,
    silvered: null,
    adamantine: null,
  });
  // 来源技能上下文：从「未接入专用引擎的主动技能」跳转而来时，携带名称/描述/提示，
  // 供手动弹窗顶部展示技能描述；存在时动作已由技能入口扣减，手动记录不再重复消耗动作。
  const [manualFeatureContext, setManualFeatureContext] = useState<ManualFeatureContext | null>(null);
  // 声明会话期间累积的步骤快照（结束声明时整体存为一条记忆）
  const pendingStepsRef = useRef<ManualMemoryStep[]>([]);
  // 本声明的记忆名（首步确定，结束声明时用于落库）
  const declarationLabelRef = useRef<string>('');
  // 调用记忆后的剩余待预填步骤队列（逐步复用同一弹窗 UI）
  const replayQueueRef = useRef<ManualMemoryStep[]>([]);
  // 回放提示：显示「已调用记忆《X》· 第 i/n 步」
  const [manualMemoryReplay, setManualMemoryReplay] = useState<{ label: string; index: number; total: number } | null>(null);

  // 套用模板默认值（新增模板只需在 manualRecordTemplates 登记，即可被按钮行/切模板/关闭清空复用）
  const applyDefaults = (type: ManualRecordType | null) => {
    const d = manualRecordDefaults(type);
    setManualTargetId(d.targetId);
    setManualAttackMethod(d.attackMethod);
    setManualDamage(d.damage);
    setManualIsKill(d.isKill);
    setManualHealMethod(d.healMethod);
    setManualHealAmount(d.healAmount);
    setManualD20(d.d20);
    setManualD20Second(d.d20Second);
    setManualAttackBonus(d.attackBonus);
    setManualRollMode(d.rollMode);
    setManualCrit(d.crit);
    setManualActionCost(d.actionCost);
    setManualAttackCount(d.attackCount);
    setManualDamageType(d.damageType);
    setManualAttackSource(d.attackSource);
    setManualWeaponTraits({ ...d.weaponTraits });
    setManualSaveAbility(d.saveAbility);
    setManualSaveDc(d.saveDc);
    setManualSaveBonusOverride(d.saveBonusOverride);
    setManualHalfOnSave(d.halfOnSave);
    setManualRangeTargetIds([...d.rangeTargetIds]);
    setManualRangeRolls({ ...d.rangeRolls });
    setManualZoneShape(d.zoneShape);
    setManualZoneSizeFt(d.zoneSizeFt);
    setManualZoneDirection(d.zoneDirection);
    setManualZoneType(d.zoneType);
    setManualZoneDurationRounds(d.zoneDurationRounds);
    setManualZoneMovable(d.zoneMovable);
    setManualZoneMagical(d.zoneMagical);
    setManualStatusMode(d.statusMode);
    setManualStatusKey(d.statusKey);
    setManualStatusDurationRounds(d.statusDurationRounds);
    setManualGateEnabled(d.gateEnabled);
    setManualGateD20(d.gateD20);
    setManualGateD20Second(d.gateD20Second);
    setManualGateRollMode(d.gateRollMode);
  };

  // 切模板：写类型 + 套用该模板默认值（null=关闭，不清空字段，由 confirm/cancel 显式清）
  const setManualRecordType = (type: ManualRecordType | null) => {
    setManualRecordTypeState(type);
    if (type) {
      applyDefaults(type);
      // 来源技能已扣过动作/资源，或本声明已落账步骤：手动记录强制「不消耗动作」，避免重复扣费
      if (manualFeatureContext || manualDeclarationSteps > 0) setManualActionCost('free');
    }
  };

  // 抓取当前声明参数快照（含模板类型无关的公共字段；骰值/目标/优劣势不入库）
  const buildMemoryFields = (): ManualMemoryFields => ({
    attackMethod: manualAttackMethod,
    damage: manualDamage,
    isKill: manualIsKill,
    attackBonus: manualAttackBonus,
    actionCost: manualActionCost,
    attackCount: manualAttackCount,
    damageType: manualDamageType,
    attackSource: manualAttackSource,
    weaponTraits: { ...manualWeaponTraits },
    healMethod: manualHealMethod,
    healAmount: manualHealAmount,
    saveAbility: manualSaveAbility,
    saveDc: manualSaveDc,
    saveBonusOverride: manualSaveBonusOverride,
    halfOnSave: manualHalfOnSave,
    zoneShape: manualZoneShape,
    zoneSizeFt: manualZoneSizeFt,
    zoneDirection: manualZoneDirection,
    zoneType: manualZoneType,
    zoneDurationRounds: manualZoneDurationRounds,
    zoneMovable: manualZoneMovable,
    zoneMagical: manualZoneMagical,
    statusMode: manualStatusMode,
    statusKey: manualStatusKey,
    statusDurationRounds: manualStatusDurationRounds,
    gateEnabled: manualGateEnabled,
  });

  // 套用某一步记忆到表单（复用对应模板 UI），清空骰值/目标由现场填写。
  const applyMemoryStep = (step: ManualMemoryStep, forceFree: boolean) => {
    const f = step.fields;
    setManualRecordTypeState(step.templateType);
    setManualTargetId('');
    setManualAttackMethod(f.attackMethod);
    setManualDamage(f.damage);
    setManualIsKill(f.isKill);
    setManualHealMethod(f.healMethod);
    setManualHealAmount(f.healAmount);
    setManualD20('');
    setManualD20Second('');
    setManualAttackBonus(f.attackBonus);
    setManualRollMode('none');
    setManualCrit(false);
    setManualActionCost(forceFree ? 'free' : f.actionCost);
    setManualAttackCount(f.attackCount);
    setManualDamageType(f.damageType);
    setManualAttackSource(f.attackSource);
    setManualWeaponTraits({ ...f.weaponTraits });
    setManualSaveAbility(f.saveAbility);
    setManualSaveDc(f.saveDc);
    setManualSaveBonusOverride(f.saveBonusOverride);
    setManualHalfOnSave(f.halfOnSave);
    setManualRangeTargetIds([]);
    setManualRangeRolls({});
    setManualZoneShape(f.zoneShape);
    setManualZoneSizeFt(f.zoneSizeFt);
    setManualZoneDirection(f.zoneDirection);
    setManualZoneType(f.zoneType);
    setManualZoneDurationRounds(f.zoneDurationRounds);
    setManualZoneMovable(f.zoneMovable);
    setManualZoneMagical(f.zoneMagical);
    setManualStatusMode(f.statusMode);
    setManualStatusKey(f.statusKey);
    setManualStatusDurationRounds(f.statusDurationRounds);
    setManualGateEnabled(f.gateEnabled);
    setManualGateD20('');
    setManualGateD20Second('');
    setManualGateRollMode('none');
  };

  // 调用记忆：载入完整声明步骤，逐步复用同一弹窗 UI 预填；骰值/目标现场填。
  // forceFree：从技能入口跳转而来（动作/资源已扣），强制「不消耗动作」避免二次扣费。
  const applyManualMemory = (memory: ManualMemory, opts?: { forceFree?: boolean }) => {
    if (memory.steps.length === 0) return;
    const forceFree = opts?.forceFree ?? false;
    replayQueueRef.current = memory.steps.slice(1);
    applyMemoryStep(memory.steps[0], forceFree);
    setManualMemoryReplay({ label: memory.label, index: 1, total: memory.steps.length });
    setManualDeclarationSteps(0);
    setManualRecordOpen(true);
  };

  // 放弃记忆回放：清队列，按当前步骤模板套默认值（保留来源技能上下文）
  const dismissManualMemory = () => {
    replayQueueRef.current = [];
    setManualMemoryReplay(null);
    applyDefaults(manualRecordType);
    if (manualFeatureContext) setManualActionCost('free');
  };

  // 手动伤害统一落账：抗性/易伤/免疫（含再生否定来源）+ 致命击倒 + HP/临时 HP 文案。
  // 攻击模板与「直接伤害」模板共用，避免两处结算漂移。
  const applyManualDamageOutcome = (params: {
    target: Combatant;
    rawDmg: number;
    method: string;
    source: ManualAttackSource;
    isKill: boolean;
    sourceId?: string;
  }): { ok: true; preview: ReturnType<typeof resolveManualDamage>; dmg: number; hpFragment: string } | { ok: false; error: string } => {
    if (!record) return { ok: false, error: '战斗记录不存在' };
    const { target, rawDmg, method, source, isKill, sourceId } = params;
    const preview = resolveManualDamage({
      amount: rawDmg,
      damageType: manualDamageType,
      source,
      method,
      weaponTraits: manualWeaponTraits,
      affinities: getCombatantAffinities(target, record.id),
    });
    const dmg = preview.final;
    if (target.currentHp === undefined) {
      if (isKill) return { ok: false, error: '目标缺少当前 HP，无法判定击倒' };
      return { ok: true, preview, dmg, hpFragment: '' };
    }
    const oldHp = target.currentHp;
    const tempHp = Math.max(0, target.tempHp ?? 0);
    // 免疫/0 伤害不致死：击倒勾选仅在最终伤害 > 0 时生效
    const lethal = isKill && dmg > 0;
    const status: 'unconscious' | 'dead' | undefined = lethal
      ? (target.isPc ? 'unconscious' : 'dead')
      : undefined;
    // 手动击倒优先于临时 HP：补足穿透伤害确保 HP 归零
    const amount = lethal ? Math.max(dmg, oldHp + tempHp) : dmg;
    const result = handleApplyDamage({
      targetId: target.id,
      amount,
      status,
      sourceId,
      sourceName: method,
      sourceKind: 'manual',
      damageType: preview.damageType ?? undefined,
    });
    const newHp = result?.newHp ?? Math.max(0, oldHp - dmg);
    let hpFragment = `，HP【${oldHp}→${newHp}】`;
    if (result?.tempAbsorbed) hpFragment += `，临时HP吸收${result.tempAbsorbed}`;
    if (lethal) hpFragment += target.isPc ? '，击昏' : '，杀死';
    else if (isKill) hpFragment += '，免疫该伤害，击倒未生效';
    return { ok: true, preview, dmg, hpFragment };
  };

  // 内联豁免门：目标 d20（可优/劣）+ 豁免加值 vs DC → 成败与豁免后伤害。
  // 伤害模板用真实 rawDamage + 半伤策略；状态模板传 0（只取成败）。
  const resolveGate = (
    target: Combatant,
    rawDamage: number,
    halfOnSave: boolean,
  ): { ok: true; success: boolean; damage: number; fragment: string } | { ok: false; error: string } => {
    const dc = parseInt(manualSaveDc, 10);
    if (isNaN(dc) || dc <= 0) return { ok: false, error: '请输入有效的豁免 DC（正整数）' };
    const dice = [parseInt(manualGateD20, 10)];
    if (manualGateRollMode !== 'none') dice.push(parseInt(manualGateD20Second, 10));
    if (dice.some(n => isNaN(n) || n < 1 || n > 20)) {
      return { ok: false, error: manualGateRollMode === 'none' ? 'd20 骰值需为 1-20 的整数' : '请填写两颗 d20 骰值（均为 1-20）' };
    }
    const tChar = target.characterId ? characterStore.get(target.characterId) : null;
    const auto = computeSaveBonus(target, tChar, manualSaveAbility);
    let saveBonus = auto?.total ?? 0;
    if (manualSaveBonusOverride.trim() !== '') {
      const ov = parseInt(manualSaveBonusOverride, 10);
      if (isNaN(ov)) return { ok: false, error: '豁免加值必须是整数' };
      saveBonus = ov;
    }
    const res = resolveManualSave({ d20: dice, saveBonus, dc, mode: manualGateRollMode, rawDamage, halfOnSave });
    const rollDetail = formatManualRollSummary(
      { d20: dice, bonus: saveBonus, mode: manualGateRollMode },
      { d20: res.d20, total: res.total, isNatural1: false, isNatural20: false, hit: res.success, critical: false },
    );
    return {
      ok: true,
      success: res.success,
      damage: res.damage,
      fragment: `豁免 ${rollDetail} vs DC【${dc}】→ ${res.success ? '成功' : '失败'}`,
    };
  };

  const confirmManualRecord = () => {
    if (!selectedCell || !record) return;
    const { round, combatantId } = selectedCell;
    const target = record.combatants.find(c => c.id === manualTargetId);
    const attacker = record.combatants.find(c => c.id === combatantId);

    if (manualRecordType === 'attack') {
      // 入口只做输入校验；动作经济在记录落账时消费（DM 手动记录允许补录/裁定）
      if (!manualAttackMethod.trim()) { alert('请填写攻击方式'); return; }
      if (!target) { alert('请选择目标'); return; }
      const dice = [parseInt(manualD20, 10)];
      if (manualRollMode !== 'none') dice.push(parseInt(manualD20Second, 10));
      if (dice.some(n => isNaN(n) || n < 1 || n > 20)) {
        alert(manualRollMode === 'none' ? 'd20 骰值需为 1-20 的整数' : '请填写两颗 d20 骰值（均为 1-20）');
        return;
      }
      const bonus = manualAttackBonus.trim() === '' ? 0 : parseInt(manualAttackBonus, 10);
      if (isNaN(bonus)) { alert('攻击加值必须是整数'); return; }
      if (manualActionCost === 'action' && !canUseAction(combatantId)) { alert('该角色本回合已无可用动作'); return; }
      if (manualActionCost === 'bonus' && !canUseBonusAction(combatantId)) { alert('该角色本回合已无可用附赠动作'); return; }
      if (manualActionCost === 'reaction' && !canUseReaction(combatantId)) { alert('该角色本回合已无可用反应'); return; }
      const strikeCount = normalizeManualAttackCount(manualAttackCount);
      const tgtAc = getEffectiveAc(target);
      if (!tgtAc && tgtAc !== 0) { alert('目标缺少 AC，无法判定命中'); return; }
      const rollInfo = resolveManualAttackRoll({
        d20: dice,
        bonus,
        ac: tgtAc,
        mode: manualRollMode,
        forceCrit: manualCrit,
      });
      const rollDetail = formatManualRollSummary({ d20: dice, bonus, mode: manualRollMode }, rollInfo);
      const costTag = manualActionCost === 'bonus' ? '（附赠动作）' : manualActionCost === 'reaction' ? '（反应）' : '';
      const methodLabel = strikeCount > 1 ? `《${manualAttackMethod}》×${strikeCount}` : `《${manualAttackMethod}》`;
      const hit = rollInfo.hit;
      let text = '';
      let kind: OperationLogEntry['kind'] = 'attack';
      if (!hit) {
        text = `${methodLabel}→ ${target.name}：未命中（${rollDetail} vs AC【${tgtAc}】）${costTag}`;
        if (rollInfo.isNatural1) text += '（自然1 必失）';
      } else {
        const rawDmg = parseInt(manualDamage, 10);
        if (isNaN(rawDmg) || rawDmg === 0) { alert('请输入有效的伤害值（非0整数）'); return; }
        // 抗性/易伤/免疫与自动攻击链共用同一引擎；未声明类型时原样通过
        const outcome = applyManualDamageOutcome({
          target,
          rawDmg,
          method: manualAttackMethod,
          source: manualAttackSource,
          isKill: manualIsKill,
          sourceId: attacker?.id,
        });
        if ('error' in outcome) { alert(outcome.error); return; }
        const { preview, dmg } = outcome;
        const typeLabel = preview.damageType ?? '';
        kind = 'damage';
        text = `${methodLabel}→ ${target.name}：命中（${rollDetail} vs AC【${tgtAc}】）${costTag}`;
        if (rollInfo.critical) text += '（重击）';
        text += `，【${dmg}】${typeLabel}伤害`;
        if (strikeCount > 1) text += `（${strikeCount} 击合计）`;
        if (preview.breakdown) text += `（${preview.breakdown}）`;
        else if (!preview.damageType) text += '（未声明伤害类型，未应用抗性）';
        text += outcome.hpFragment;
      }
      // 攻击事件：伤害/治疗事件由 handleApplyDamage 自动推送，此处补攻击动画本体
      combatStore.pushCombatEvent(record.id, {
        kind: 'attack',
        round: round + 1,
        actorId: combatantId,
        targetId: target.id,
        ranged: RANGED_HINT.test(manualAttackMethod),
        hit,
        critical: rollInfo.critical,
        weaponName: manualAttackMethod,
        text,
      });
      recordOperation(combatantId, text, kind, undefined, selectedCell);
      if (manualActionCost === 'action') consumeCombatantAction(combatantId);
      else if (manualActionCost === 'bonus') consumeCombatantBonusAction(combatantId);
      else if (manualActionCost === 'reaction') consumeCombatantReaction(combatantId);
    } else if (manualRecordType === 'damage') {
      // 直接伤害/效果伤害：无攻击检定（环境、陷阱、持续伤害、法术已命中、反伤等）
      if (!target) { alert('请选择目标'); return; }
      const rawDmg = parseInt(manualDamage, 10);
      if (isNaN(rawDmg) || rawDmg <= 0) { alert('请输入有效的伤害值（正整数）'); return; }
      if (manualActionCost === 'action' && !canUseAction(combatantId)) { alert('该角色本回合已无可用动作'); return; }
      if (manualActionCost === 'bonus' && !canUseBonusAction(combatantId)) { alert('该角色本回合已无可用附赠动作'); return; }
      if (manualActionCost === 'reaction' && !canUseReaction(combatantId)) { alert('该角色本回合已无可用反应'); return; }
      const method = manualAttackMethod.trim() || '直接伤害';
      const costTag = manualActionCost === 'bonus' ? '（附赠动作）' : manualActionCost === 'reaction' ? '（反应）' : manualActionCost === 'action' ? '（动作）' : '';
      // 内联豁免门：成功按「减半/免伤」取伤，失败全额
      let effectiveRaw = rawDmg;
      let gateFragment = '';
      if (manualGateEnabled) {
        const gate = resolveGate(target, rawDmg, manualHalfOnSave);
        if ('error' in gate) { alert(gate.error); return; }
        effectiveRaw = gate.damage;
        gateFragment = `，${gate.fragment}`;
      }
      if (effectiveRaw <= 0) {
        const text = `《${method}》→ ${target.name}${gateFragment}，未受伤${costTag}`;
        recordOperation(combatantId, text, 'damage', undefined, selectedCell);
      } else {
        const outcome = applyManualDamageOutcome({
          target,
          rawDmg: effectiveRaw,
          method,
          source: manualAttackSource,
          isKill: manualIsKill,
          sourceId: attacker?.id,
        });
        if ('error' in outcome) { alert(outcome.error); return; }
        const { preview, dmg } = outcome;
        const typeLabel = preview.damageType ?? '';
        let text = `《${method}》→ ${target.name}${gateFragment}：受到【${dmg}】${typeLabel}伤害${costTag}`;
        if (preview.breakdown) text += `（${preview.breakdown}）`;
        else if (!preview.damageType) text += '（未声明伤害类型，未应用抗性）';
        text += outcome.hpFragment;
        recordOperation(combatantId, text, 'damage', undefined, selectedCell);
      }
      if (manualActionCost === 'action') consumeCombatantAction(combatantId);
      else if (manualActionCost === 'bonus') consumeCombatantBonusAction(combatantId);
      else if (manualActionCost === 'reaction') consumeCombatantReaction(combatantId);
    } else if (manualRecordType === 'recovery') {
      if (!manualHealMethod.trim()) { alert('请填写恢复方式'); return; }
      const amount = parseInt(manualHealAmount, 10);
      if (isNaN(amount) || amount <= 0) { alert('请输入有效的恢复量（正整数）'); return; }
      if (!attacker) return;
      if (manualActionCost === 'action' && !canUseAction(combatantId)) { alert('该角色本回合已无可用动作'); return; }
      if (manualActionCost === 'bonus' && !canUseBonusAction(combatantId)) { alert('该角色本回合已无可用附赠动作'); return; }
      if (manualActionCost === 'reaction' && !canUseReaction(combatantId)) { alert('该角色本回合已无可用反应'); return; }
      let targetHpId = manualTargetId;
      let targetName = target?.name || '';
      if (!target) {
        targetHpId = combatantId;
        targetName = attacker.name;
      }
      const tgt = record.combatants.find(c => c.id === targetHpId);
      if (!tgt) return;
      const oldHp = tgt.currentHp;
      const result = handleApplyHealing(tgt.id, amount);
      const newHp = result?.newHp ?? Math.min(tgt.maxHp ?? oldHp ?? 0, (oldHp ?? 0) + amount);
      const isSelf = targetHpId === combatantId;
      let text = isSelf
        ? `《${manualHealMethod}》→ 自己：【+${amount}】生命`
        : `《${manualHealMethod}》→ ${targetName}：【+${amount}】生命`;
      if (oldHp != null) text += `，HP【${oldHp}→${newHp}】`;
      if (manualActionCost === 'bonus') text += '（附赠动作）';
      else if (manualActionCost === 'reaction') text += '（反应）';
      else if (manualActionCost === 'action') text += '（动作）';
      recordOperation(combatantId, text, 'heal', undefined, selectedCell);
      if (manualActionCost === 'action') consumeCombatantAction(combatantId);
      else if (manualActionCost === 'bonus') consumeCombatantBonusAction(combatantId);
      else if (manualActionCost === 'reaction') consumeCombatantReaction(combatantId);
    } else if (manualRecordType === 'save') {
      // 豁免判定：目标掷 d20 + 豁免加值 vs DC；失败全额、成功减半或免伤（与 aoe_save 同语义）
      if (!target) { alert('请选择目标'); return; }
      const dc = parseInt(manualSaveDc, 10);
      if (isNaN(dc) || dc <= 0) { alert('请输入有效的豁免 DC（正整数）'); return; }
      const dice = [parseInt(manualD20, 10)];
      if (manualRollMode !== 'none') dice.push(parseInt(manualD20Second, 10));
      if (dice.some(n => isNaN(n) || n < 1 || n > 20)) {
        alert(manualRollMode === 'none' ? 'd20 骰值需为 1-20 的整数' : '请填写两颗 d20 骰值（均为 1-20）');
        return;
      }
      const targetChar = target.characterId ? characterStore.get(target.characterId) : null;
      const auto = computeSaveBonus(target, targetChar, manualSaveAbility);
      let saveBonus = auto?.total ?? 0;
      if (manualSaveBonusOverride.trim() !== '') {
        const ov = parseInt(manualSaveBonusOverride, 10);
        if (isNaN(ov)) { alert('豁免加值必须是整数'); return; }
        saveBonus = ov;
      }
      const rawDmg = parseInt(manualDamage, 10);
      if (isNaN(rawDmg) || rawDmg < 0) { alert('请输入有效的伤害值（非负整数）'); return; }
      if (manualActionCost === 'action' && !canUseAction(combatantId)) { alert('该角色本回合已无可用动作'); return; }
      if (manualActionCost === 'bonus' && !canUseBonusAction(combatantId)) { alert('该角色本回合已无可用附赠动作'); return; }
      if (manualActionCost === 'reaction' && !canUseReaction(combatantId)) { alert('该角色本回合已无可用反应'); return; }
      const method = manualAttackMethod.trim() || '效果';
      const res = resolveManualSave({ d20: dice, saveBonus, dc, mode: manualRollMode, rawDamage: rawDmg, halfOnSave: manualHalfOnSave });
      const rollDetail = formatManualRollSummary(
        { d20: dice, bonus: saveBonus, mode: manualRollMode },
        { d20: res.d20, total: res.total, isNatural1: false, isNatural20: false, hit: res.success, critical: false },
      );
      const costTag = manualActionCost === 'bonus' ? '（附赠动作）' : manualActionCost === 'reaction' ? '（反应）' : manualActionCost === 'action' ? '（动作）' : '';
      let text = `《${method}》→ ${target.name}：豁免 ${rollDetail} vs DC【${dc}】→ ${res.success ? '成功' : '失败'}`;
      if (res.damage > 0) {
        const outcome = applyManualDamageOutcome({
          target,
          rawDmg: res.damage,
          method,
          source: manualAttackSource,
          isKill: manualIsKill,
          sourceId: attacker?.id,
        });
        if ('error' in outcome) { alert(outcome.error); return; }
        const { preview, dmg } = outcome;
        const typeLabel = preview.damageType ?? '';
        text += `，受到【${dmg}】${typeLabel}伤害`;
        if (preview.breakdown) text += `（${preview.breakdown}）`;
        else if (!preview.damageType) text += '（未声明伤害类型，未应用抗性）';
        text += outcome.hpFragment;
      } else {
        text += res.success ? '，未受伤' : '，受到 0 点伤害';
      }
      text += costTag;
      recordOperation(combatantId, text, 'damage', undefined, selectedCell);
      if (manualActionCost === 'action') consumeCombatantAction(combatantId);
      else if (manualActionCost === 'bonus') consumeCombatantBonusAction(combatantId);
      else if (manualActionCost === 'reaction') consumeCombatantReaction(combatantId);
    } else if (manualRecordType === 'range') {
      // 范围施法：多目标各自豁免 vs DC，逐目标独立落账（火球式）；伤害抗性/致命击倒复用统一结算
      if (manualRangeTargetIds.length === 0) { alert('请至少选择一个目标'); return; }
      const dc = parseInt(manualSaveDc, 10);
      if (isNaN(dc) || dc <= 0) { alert('请输入有效的豁免 DC（正整数）'); return; }
      const rawDmg = parseInt(manualDamage, 10);
      if (isNaN(rawDmg) || rawDmg < 0) { alert('请输入有效的伤害值（非负整数）'); return; }
      if (manualActionCost === 'action' && !canUseAction(combatantId)) { alert('该角色本回合已无可用动作'); return; }
      if (manualActionCost === 'bonus' && !canUseBonusAction(combatantId)) { alert('该角色本回合已无可用附赠动作'); return; }
      if (manualActionCost === 'reaction' && !canUseReaction(combatantId)) { alert('该角色本回合已无可用反应'); return; }
      const rangeTargets = manualRangeTargetIds
        .map(id => record.combatants.find(c => c.id === id))
        .filter((c): c is Combatant => !!c);
      if (rangeTargets.length === 0) { alert('所选目标不存在'); return; }
      const singleRolls = new Map<string, number>();
      for (const t of rangeTargets) {
        const v = parseInt(manualRangeRolls[t.id] ?? '', 10);
        if (isNaN(v) || v < 1 || v > 20) { alert(`请为 ${t.name} 填写 1-20 的豁免骰值`); return; }
        singleRolls.set(t.id, v);
      }
      const method = manualAttackMethod.trim() || '范围效果';
      const costTag = manualActionCost === 'bonus' ? '（附赠动作）' : manualActionCost === 'reaction' ? '（反应）' : manualActionCost === 'action' ? '（动作）' : '';
      const segments: string[] = [];
      for (const t of rangeTargets) {
        const tChar = t.characterId ? characterStore.get(t.characterId) : null;
        const auto = computeSaveBonus(t, tChar, manualSaveAbility);
        let saveBonus = auto?.total ?? 0;
        if (manualSaveBonusOverride.trim() !== '') {
          const ov = parseInt(manualSaveBonusOverride, 10);
          if (!isNaN(ov)) saveBonus = ov;
        }
        const dice = [singleRolls.get(t.id)!];
        const res = resolveManualSave({ d20: dice, saveBonus, dc, mode: 'none', rawDamage: rawDmg, halfOnSave: manualHalfOnSave });
        const rollDetail = formatManualRollSummary(
          { d20: dice, bonus: saveBonus, mode: 'none' },
          { d20: res.d20, total: res.total, isNatural1: false, isNatural20: false, hit: res.success, critical: false },
        );
        let seg = `${t.name} 豁免 ${rollDetail} vs DC【${dc}】→ ${res.success ? '成功' : '失败'}`;
        if (res.damage > 0) {
          const outcome = applyManualDamageOutcome({
            target: t,
            rawDmg: res.damage,
            method,
            source: manualAttackSource,
            isKill: manualIsKill,
            sourceId: attacker?.id,
          });
          if ('error' in outcome) { segments.push(`${t.name}：${outcome.error}`); continue; }
          seg += `，受到【${outcome.dmg}】${outcome.preview.damageType ?? ''}伤害${outcome.hpFragment}`;
        } else {
          seg += res.success ? '，未受伤' : '，受到 0 点伤害';
        }
        segments.push(seg);
      }
      const text = `《${method}》范围（${rangeTargets.length}目标）${costTag}：${segments.join('；')}`;
      recordOperation(combatantId, text, 'damage', undefined, selectedCell);
      if (manualActionCost === 'action') consumeCombatantAction(combatantId);
      else if (manualActionCost === 'bonus') consumeCombatantBonusAction(combatantId);
      else if (manualActionCost === 'reaction') consumeCombatantReaction(combatantId);
    } else if (manualRecordType === 'zone') {
      // 区域施法：几何拾取（形状+尺寸+朝向）推出格子集，落一块持久区域，由 zoneRules 在进入/回合结束时施加效果
      if (manualActionCost === 'action' && !canUseAction(combatantId)) { alert('该角色本回合已无可用动作'); return; }
      if (manualActionCost === 'bonus' && !canUseBonusAction(combatantId)) { alert('该角色本回合已无可用附赠动作'); return; }
      if (manualActionCost === 'reaction' && !canUseReaction(combatantId)) { alert('该角色本回合已无可用反应'); return; }
      const bg = battlegroundStore.get(record.id);
      if (!bg) { alert('本场战斗没有沙盘，无法生成区域'); return; }
      const origin = findTokenPos(bg.tokens, combatantId);
      if (!origin) { alert('施法者未在沙盘上放置棋子，无法定位区域原点'); return; }
      const built = buildManualZone({
        shape: manualZoneShape,
        sizeFt: parseInt(manualZoneSizeFt, 10),
        direction: manualZoneDirection,
        origin,
        grid: bg.size,
        zoneType: manualZoneType,
        amount: parseInt(manualDamage, 10) || 0,
        damageType: manualDamageType,
        magical: manualZoneMagical,
        saveAbility: manualSaveAbility,
        saveDc: parseInt(manualSaveDc, 10),
        halfOnSave: manualHalfOnSave,
        durationRounds: parseInt(manualZoneDurationRounds, 10) || 0,
        movable: manualZoneMovable,
        source: manualAttackMethod.trim() || '手动区域',
        isPlayback: record.mode === 'playback',
        castRound: round,
      });
      if (built.ok === false) { alert(built.error); return; }
      const created = battlegroundStore.addZone(record.id, built.zone);
      if (!created) { alert('区域创建失败（未覆盖有效格子）'); return; }
      const text = `《${manualAttackMethod.trim() || '手动区域'}》${built.summary}`;
      recordOperation(combatantId, text, 'spell', undefined, selectedCell);
      if (manualActionCost === 'action') consumeCombatantAction(combatantId);
      else if (manualActionCost === 'bonus') consumeCombatantBonusAction(combatantId);
      else if (manualActionCost === 'reaction') consumeCombatantReaction(combatantId);
    } else if (manualRecordType === 'status') {
      // 状态/条件：附加到目标或解除已有实例，走 statusManager 生命周期（放映按回合过期，模拟至手动解除）
      if (!target) { alert('请选择目标'); return; }
      if (!manualStatusKey) { alert('请选择状态/条件'); return; }
      const def = statusLibrary.get(manualStatusKey);
      if (!def) { alert('状态定义不存在'); return; }
      if (manualActionCost === 'action' && !canUseAction(combatantId)) { alert('该角色本回合已无可用动作'); return; }
      if (manualActionCost === 'bonus' && !canUseBonusAction(combatantId)) { alert('该角色本回合已无可用附赠动作'); return; }
      if (manualActionCost === 'reaction' && !canUseReaction(combatantId)) { alert('该角色本回合已无可用反应'); return; }
      const source = manualAttackMethod.trim();
      const costTag = manualActionCost === 'bonus' ? '（附赠动作）' : manualActionCost === 'reaction' ? '（反应）' : manualActionCost === 'action' ? '（动作）' : '';
      if (manualStatusMode === 'remove') {
        const res = removeManualStatus(manualStatusKey, { recordId: record.id, targetId: target.id });
        if (!res.ok) { alert(res.error ?? '解除失败'); return; }
        const text = `《${source || '手动'}》→ 解除 ${target.name} 的「${def.name}」${costTag}`;
        recordOperation(combatantId, text, 'status', undefined, selectedCell);
      } else {
        // 内联豁免门：成功则不附加（状态通常豁免失败才生效）
        let gateFragment = '';
        let skipApply = false;
        if (manualGateEnabled) {
          const gate = resolveGate(target, 0, false);
          if ('error' in gate) { alert(gate.error); return; }
          gateFragment = `，${gate.fragment}`;
          skipApply = gate.success;
        }
        if (skipApply) {
          const text = `《${source || '手动'}》→ ${target.name}${gateFragment}，状态未附加${costTag}`;
          recordOperation(combatantId, text, 'status', undefined, selectedCell);
        } else {
          const rounds = Math.max(0, parseInt(manualStatusDurationRounds, 10) || 0);
          const res = applyManualStatus(manualStatusKey, rounds, {
            recordId: record.id,
            targetId: target.id,
            sourceId: combatantId,
            sourceName: attacker?.name,
            sourceLabel: source || undefined,
            isPlayback: record.mode === 'playback',
            startRound: round,
          });
          if (!res.ok) { alert(res.error ?? '附加失败'); return; }
          const levelTag = manualStatusKey === 'exhaustion'
            ? `（${typeof res.instance?.metadata?.level === 'number' ? res.instance.metadata.level : 1} 级）`
            : '';
          const durTag = rounds > 0 ? `，持续 ${rounds} 回合` : '，持续至手动解除';
          const text = `《${source || '手动'}》→ ${target.name}${gateFragment} 附加「${def.name}」${levelTag}${durTag}${costTag}`;
          recordOperation(combatantId, text, 'status', undefined, selectedCell);
        }
      }
      if (manualActionCost === 'action') consumeCombatantAction(combatantId);
      else if (manualActionCost === 'bonus') consumeCombatantBonusAction(combatantId);
      else if (manualActionCost === 'reaction') consumeCombatantReaction(combatantId);
    }

    // 累积本步声明快照（结束声明时整体落库为一条记忆）；骰值/目标/优劣势不入库。
    if (manualRecordType) {
      if (pendingStepsRef.current.length === 0) {
        declarationLabelRef.current = manualFeatureContext?.name
          || manualAttackMethod.trim()
          || manualHealMethod.trim()
          || (manualStatusKey ? (statusLibrary.get(manualStatusKey)?.name ?? '') : '')
          || '手动操作';
      }
      pendingStepsRef.current.push({ templateType: manualRecordType, fields: buildMemoryFields() });
    }

    // 同一技能可叠加多步：本步立即生效，保持弹窗等待 DM 继续叠加或点「结束声明」。
    // 资源已在首步按所选消耗扣除；后续步骤强制「不消耗动作」，切模板也保持。
    setManualDeclarationSteps(prev => prev + 1);
    const replayNext = replayQueueRef.current.shift();
    if (replayNext) {
      // 记忆回放：自动预填下一步（复用对应模板 UI），动作继续强制不消耗
      applyMemoryStep(replayNext, true);
      setManualMemoryReplay(prev => (prev ? { ...prev, index: prev.index + 1 } : prev));
    } else {
      applyDefaults(manualRecordType);
      setManualActionCost('free');
      setManualMemoryReplay(null);
    }
  };

  const finishManualDeclaration = () => {
    // 结束声明 = 记录时序：把本次会话累积的各步整体存为一条记忆（空声明不记）
    if (pendingStepsRef.current.length > 0) {
      const label = declarationLabelRef.current || '手动操作';
      manualMemoryStore.upsert({ featureKey: label, label, steps: pendingStepsRef.current });
    }
    pendingStepsRef.current = [];
    declarationLabelRef.current = '';
    replayQueueRef.current = [];
    setManualMemoryReplay(null);
    setManualRecordOpen(false);
    setManualRecordTypeState(null);
    applyDefaults(null);
    setManualFeatureContext(null);
    setManualDeclarationSteps(0);
    setSelectedCell(null);
  };

  const cancelManualRecord = () => {
    // 已有步骤落账后不可「取消」（无回滚）：关闭即等同结束声明，保留已生效效果
    if (manualDeclarationSteps > 0) { finishManualDeclaration(); return; }
    pendingStepsRef.current = [];
    declarationLabelRef.current = '';
    replayQueueRef.current = [];
    setManualMemoryReplay(null);
    setManualRecordOpen(false);
    setManualRecordTypeState(null);
    applyDefaults(null);
    setManualFeatureContext(null);
    setSelectedCell(null);
  };

  return {
    manualRecordOpen,
    setManualRecordOpen,
    manualRecordType,
    setManualRecordType,
    applyManualMemory,
    manualMemoryReplay,
    dismissManualMemory,
    manualTargetId,
    setManualTargetId,
    manualAttackMethod,
    setManualAttackMethod,
    manualDamage,
    setManualDamage,
    manualIsKill,
    setManualIsKill,
    manualHealMethod,
    setManualHealMethod,
    manualHealAmount,
    setManualHealAmount,
    manualD20,
    setManualD20,
    manualD20Second,
    setManualD20Second,
    manualAttackBonus,
    setManualAttackBonus,
    manualRollMode,
    setManualRollMode,
    manualCrit,
    setManualCrit,
    manualActionCost,
    setManualActionCost,
    manualAttackCount,
    setManualAttackCount,
    manualDamageType,
    setManualDamageType,
    manualAttackSource,
    setManualAttackSource,
    manualWeaponTraits,
    setManualWeaponTraits,
    manualSaveAbility,
    setManualSaveAbility,
    manualSaveDc,
    setManualSaveDc,
    manualSaveBonusOverride,
    setManualSaveBonusOverride,
    manualHalfOnSave,
    setManualHalfOnSave,
    manualRangeTargetIds,
    setManualRangeTargetIds,
    manualRangeRolls,
    setManualRangeRolls,
    manualZoneShape,
    setManualZoneShape,
    manualZoneSizeFt,
    setManualZoneSizeFt,
    manualZoneDirection,
    setManualZoneDirection,
    manualZoneType,
    setManualZoneType,
    manualZoneDurationRounds,
    setManualZoneDurationRounds,
    manualZoneMovable,
    setManualZoneMovable,
    manualZoneMagical,
    setManualZoneMagical,
    manualStatusMode,
    setManualStatusMode,
    manualStatusKey,
    setManualStatusKey,
    manualStatusDurationRounds,
    setManualStatusDurationRounds,
    manualGateEnabled,
    setManualGateEnabled,
    manualGateD20,
    setManualGateD20,
    manualGateD20Second,
    setManualGateD20Second,
    manualGateRollMode,
    setManualGateRollMode,
    manualDeclarationSteps,
    manualFeatureContext,
    setManualFeatureContext,
    confirmManualRecord,
    finishManualDeclaration,
    cancelManualRecord,
  };
}
