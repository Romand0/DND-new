import { X, Check } from 'lucide-react';
import type { AdvantageReason, Combatant, ManualActionCost, ManualFeatureContext, ManualMode, ManualRecordType, ManualStatusMode } from '@/types/combat';
import type { ManualMemory } from '@/data/manualMemoryStore';
import type { AbilityKey } from '@/types/character';
import AdvDisadvToggle from '@/components/AdvDisadvToggle';
import { DAMAGE_TYPE_OPTIONS } from '@/types/damage';
import { getCombatantAffinities } from '@/data/combatAffinities';
import { characterStore } from '@/data/characterStore';
import { computeSaveBonus, SAVE_ABILITY_KEYS, ABILITY_LABEL_MAP } from '@/lib/saveBonus';
import { resolveManualSave } from '@/data/manualSave';
import { MANUAL_RECORD_TEMPLATES, manualRecordTemplateTitle } from '@/components/combat/manualRecordTemplates';
import { AOE_SHAPE_LABELS, describeAoeSpec, type AoeShape } from '@/data/aoeShapes';
import type { Bearing } from '@/data/battleGeometry';
import { ZONE_PRESETS, type ZoneType } from '@/types/battleground';
import {
  inferManualWeaponTraits,
  resolveManualDamage,
  type ManualAttackSource,
  type ManualWeaponTraits,
} from '@/data/manualDamage';
import { MANUAL_ACTION_COST_LABELS, resolveManualAttackRoll } from '@/data/manualAttack';
import statusLibrary from '@/data/statusLibrary';

const NO_REASONS: AdvantageReason[] = [];

const DIRECTION_OPTIONS: { value: Bearing; label: string }[] = [
  { value: 'N', label: '北' },
  { value: 'NE', label: '东北' },
  { value: 'E', label: '东' },
  { value: 'SE', label: '东南' },
  { value: 'S', label: '南' },
  { value: 'SW', label: '西南' },
  { value: 'W', label: '西' },
  { value: 'NW', label: '西北' },
];

const ZONE_TYPE_OPTIONS: { value: ZoneType; label: string }[] = (Object.keys(ZONE_PRESETS) as ZoneType[]).map((k) => ({
  value: k,
  label: ZONE_PRESETS[k].label,
}));

const WEAPON_TRAIT_FIELDS = [
  { key: 'magical', label: '魔法武器' },
  { key: 'silvered', label: '镀银武器' },
  { key: 'adamantine', label: '精金武器' },
] as const;

interface Props {
  open: boolean;
  recordType: ManualRecordType | null;
  combatants: Combatant[];
  attackerId: string;
  /** 来源技能上下文：未接入专用引擎的主动技能跳转而来时展示其描述 */
  featureContext?: ManualFeatureContext | null;
  /** 检测到的操作记忆（存在时展示「是否调用」横幅，应用后逐步预填） */
  memoryOffer?: ManualMemory | null;
  onApplyMemory?: () => void;
  onDismissMemoryOffer?: () => void;
  /** 记忆回放进度（应用记忆后显示「第 i/n 步」） */
  memoryReplay?: { label: string; index: number; total: number } | null;
  onDismissReplay?: () => void;
  /** 本次声明已落账的步骤数（>0 时锁定消耗、隐藏取消、仅可结束声明） */
  declarationSteps: number;
  /** 结束本次声明（收尾关闭，不再消耗资源） */
  onFinish: () => void;
  onSetType: (t: ManualRecordType | null) => void;
  targetId: string;
  onTargetIdChange: (v: string) => void;
  attackMethod: string;
  onAttackMethodChange: (v: string) => void;
  attackD20: string;
  onAttackD20Change: (v: string) => void;
  attackD20Second: string;
  onAttackD20SecondChange: (v: string) => void;
  attackBonus: string;
  onAttackBonusChange: (v: string) => void;
  rollMode: ManualMode;
  onRollModeChange: (m: ManualMode) => void;
  crit: boolean;
  onCritChange: (v: boolean) => void;
  actionCost: ManualActionCost;
  onActionCostChange: (v: ManualActionCost) => void;
  attackCount: string;
  onAttackCountChange: (v: string) => void;
  /** 当前操作主体各资源是否可用（放映模式 0 时为 false） */
  actionAvailability: Record<ManualActionCost, boolean>;
  damage: string;
  onDamageChange: (v: string) => void;
  isKill: boolean;
  onIsKillChange: (v: boolean) => void;
  damageType: string;
  onDamageTypeChange: (v: string) => void;
  attackSource: ManualAttackSource;
  onAttackSourceChange: (v: ManualAttackSource) => void;
  weaponTraits: ManualWeaponTraits;
  onWeaponTraitsChange: (patch: Partial<ManualWeaponTraits>) => void;
  healMethod: string;
  onHealMethodChange: (v: string) => void;
  healAmount: string;
  onHealAmountChange: (v: string) => void;
  /** 豁免模板：目标豁免属性 / DC / 加值覆盖（空 = 按目标自动算）/ 成功减半 */
  saveAbility: AbilityKey;
  onSaveAbilityChange: (v: AbilityKey) => void;
  saveDc: string;
  onSaveDcChange: (v: string) => void;
  saveBonusOverride: string;
  onSaveBonusOverrideChange: (v: string) => void;
  halfOnSave: boolean;
  onHalfOnSaveChange: (v: boolean) => void;
  /** 范围施法：多选目标 + 逐目标豁免骰值 */
  rangeTargetIds: string[];
  onRangeTargetIdsChange: (ids: string[]) => void;
  rangeRolls: Record<string, string>;
  onRangeRollChange: (id: string, v: string) => void;
  /** 区域施法：几何形状/尺寸/朝向 + 区域类型/持续/可移动/魔法 */
  zoneShape: AoeShape;
  onZoneShapeChange: (v: AoeShape) => void;
  zoneSizeFt: string;
  onZoneSizeFtChange: (v: string) => void;
  zoneDirection: Bearing;
  onZoneDirectionChange: (v: Bearing) => void;
  zoneType: ZoneType;
  onZoneTypeChange: (v: ZoneType) => void;
  zoneDurationRounds: string;
  onZoneDurationRoundsChange: (v: string) => void;
  zoneMovable: boolean;
  onZoneMovableChange: (v: boolean) => void;
  zoneMagical: boolean;
  onZoneMagicalChange: (v: boolean) => void;
  /** 状态/条件：附加或解除 / 状态定义 ID / 持续回合（0=至手动解除） */
  statusMode: ManualStatusMode;
  onStatusModeChange: (v: ManualStatusMode) => void;
  statusKey: string;
  onStatusKeyChange: (v: string) => void;
  statusDurationRounds: string;
  onStatusDurationRoundsChange: (v: string) => void;
  /** 内联豁免门（伤害/状态模板）：先掷豁免再决定后果 */
  gateEnabled: boolean;
  onGateEnabledChange: (v: boolean) => void;
  gateD20: string;
  onGateD20Change: (v: string) => void;
  gateD20Second: string;
  onGateD20SecondChange: (v: string) => void;
  gateRollMode: ManualMode;
  onGateRollModeChange: (m: ManualMode) => void;
  getEffectiveAc: (c: Combatant) => number;
  getInitiativeCircle: (id: string) => string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ManualRecordDialog(props: Props) {
  const {
    open, recordType, combatants, attackerId,
    featureContext,
    memoryOffer, onApplyMemory, onDismissMemoryOffer,
    memoryReplay, onDismissReplay,
    declarationSteps, onFinish,
    onSetType,
    targetId, onTargetIdChange,
    attackMethod, onAttackMethodChange,
    attackD20, onAttackD20Change,
    attackD20Second, onAttackD20SecondChange,
    attackBonus, onAttackBonusChange,
    rollMode, onRollModeChange,
    crit, onCritChange,
    actionCost, onActionCostChange,
    attackCount, onAttackCountChange,
    actionAvailability,
    damage, onDamageChange, isKill, onIsKillChange,
    damageType, onDamageTypeChange, attackSource, onAttackSourceChange,
    weaponTraits, onWeaponTraitsChange,
    healMethod, onHealMethodChange, healAmount, onHealAmountChange,
    saveAbility, onSaveAbilityChange, saveDc, onSaveDcChange,
    saveBonusOverride, onSaveBonusOverrideChange, halfOnSave, onHalfOnSaveChange,
    rangeTargetIds, onRangeTargetIdsChange, rangeRolls, onRangeRollChange,
    zoneShape, onZoneShapeChange, zoneSizeFt, onZoneSizeFtChange,
    zoneDirection, onZoneDirectionChange, zoneType, onZoneTypeChange,
    zoneDurationRounds, onZoneDurationRoundsChange, zoneMovable, onZoneMovableChange,
    zoneMagical, onZoneMagicalChange,
    statusMode, onStatusModeChange, statusKey, onStatusKeyChange,
    statusDurationRounds, onStatusDurationRoundsChange,
    gateEnabled, onGateEnabledChange,
    gateD20, onGateD20Change, gateD20Second, onGateD20SecondChange,
    gateRollMode, onGateRollModeChange,
    getEffectiveAc, getInitiativeCircle,
    onConfirm, onCancel,
  } = props;

  if (!open || !recordType) return null;

  const costLocked = declarationSteps > 0;

  const attacker = combatants.find(x => x.id === attackerId) || null;
  const selectedTarget = combatants.find(x => x.id === targetId) || null;
  const autoTraits = inferManualWeaponTraits(attackMethod);
  const autoTraitLabel = [
    autoTraits.magical ? '魔法' : '',
    autoTraits.silvered ? '镀银' : '',
    autoTraits.adamantine ? '精金' : '',
  ].filter(Boolean).join(' / ');
  // 与确认落账共用同一结算函数：抗性/易伤/免疫实时预览
  const damagePreview = (() => {
    const amount = parseInt(damage, 10) || 0;
    if (!selectedTarget || amount <= 0) return null;
    return resolveManualDamage({
      amount,
      damageType,
      source: attackSource,
      method: attackMethod,
      weaponTraits,
      affinities: getCombatantAffinities(selectedTarget),
    });
  })();

  // 命中判定：与确认落账共用同一结算函数（d20 + 加值 / 优劣势 / 自然 1·20 / 重击）
  const targetAc = (() => {
    if (!selectedTarget) return null;
    const ac = getEffectiveAc(selectedTarget);
    return !ac && ac !== 0 ? null : ac;
  })();
  const d20Values = [parseInt(attackD20, 10)];
  if (rollMode !== 'none') d20Values.push(parseInt(attackD20Second, 10));
  const d20Valid = d20Values.every(n => !isNaN(n) && n >= 1 && n <= 20);
  const bonusValue = attackBonus.trim() === '' ? 0 : parseInt(attackBonus, 10);
  const rollInfo = d20Valid && !isNaN(bonusValue) && targetAc !== null
    ? resolveManualAttackRoll({ d20: d20Values, bonus: bonusValue, ac: targetAc, mode: rollMode, forceCrit: crit })
    : null;

  // 豁免判定预览：目标自动豁免加值（角色卡/属性快照）→ 可被覆盖 → 与确认落账共用 resolveManualSave
  const saveAutoBonus = (() => {
    if (!selectedTarget) return null;
    const char = selectedTarget.characterId ? characterStore.get(selectedTarget.characterId) : null;
    return computeSaveBonus(selectedTarget, char, saveAbility);
  })();
  const saveBonusValue = (() => {
    if (saveBonusOverride.trim() !== '') {
      const ov = parseInt(saveBonusOverride, 10);
      return isNaN(ov) ? null : ov;
    }
    return saveAutoBonus?.total ?? 0;
  })();
  const savePrePreview = (() => {
    if (!selectedTarget || saveBonusValue === null) return null;
    const dc = parseInt(saveDc, 10);
    if (isNaN(dc) || dc <= 0 || !d20Valid) return null;
    const rawDmg = parseInt(damage, 10);
    const raw = isNaN(rawDmg) ? 0 : rawDmg;
    const res = resolveManualSave({ d20: d20Values, saveBonus: saveBonusValue, dc, mode: rollMode, rawDamage: raw, halfOnSave });
    const dmgPreview = res.damage > 0
      ? resolveManualDamage({
        amount: res.damage,
        damageType,
        source: attackSource,
        method: attackMethod,
        weaponTraits,
        affinities: getCombatantAffinities(selectedTarget),
      })
      : null;
    return { res, dc, dmgPreview };
  })();

  // 内联豁免门预览：用门自己的 d20/优劣势，加值与 DC 复用豁免模板字段
  const gateDice = [parseInt(gateD20, 10)];
  if (gateRollMode !== 'none') gateDice.push(parseInt(gateD20Second, 10));
  const gateDiceValid = gateDice.every(n => !isNaN(n) && n >= 1 && n <= 20);
  const gatePrePreview = (() => {
    if (!selectedTarget || saveBonusValue === null) return null;
    const dc = parseInt(saveDc, 10);
    if (isNaN(dc) || dc <= 0 || !gateDiceValid) return null;
    const rawDmg = parseInt(damage, 10);
    const raw = isNaN(rawDmg) ? 0 : rawDmg;
    const res = resolveManualSave({ d20: gateDice, saveBonus: saveBonusValue, dc, mode: gateRollMode, rawDamage: raw, halfOnSave });
    return { res, dc };
  })();

  const gateSection = (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
      <label className="flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light cursor-pointer">
        <input
          type="checkbox"
          checked={gateEnabled}
          onChange={(e) => onGateEnabledChange(e.target.checked)}
          className="rounded"
        />
        先进行豁免（目标需通过豁免才能生效）
      </label>
      {gateEnabled && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                豁免属性
              </label>
              <select
                value={saveAbility}
                onChange={(e) => onSaveAbilityChange(e.target.value as AbilityKey)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
              >
                {SAVE_ABILITY_KEYS.map((k) => (
                  <option key={k} value={k}>{ABILITY_LABEL_MAP[k]}豁免</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                豁免 DC
              </label>
              <input
                type="number"
                min={1}
                value={saveDc}
                onChange={(e) => onSaveDcChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                placeholder="例如：15"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                自动加值
              </label>
              <div className="px-3 py-2 rounded-lg border border-dashed dark:border-border-dark light:border-border-light text-sm dark:text-text-dark light:text-text-light">
                {saveAutoBonus ? (
                  <span title={saveAutoBonus.formula}>
                    {saveAutoBonus.total >= 0 ? '+' : ''}{saveAutoBonus.total}
                    <span className="ml-1 text-xs opacity-60">{saveAutoBonus.fromCharacter ? '角色卡' : '属性快照'}</span>
                  </span>
                ) : (
                  <span className="opacity-60">属性未知（+0）</span>
                )}
              </div>
            </div>
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                覆盖加值（留空用自动）
              </label>
              <input
                type="number"
                value={saveBonusOverride}
                onChange={(e) => onSaveBonusOverrideChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                placeholder="自动"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
              豁免检定（d20）
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={20}
                value={gateD20}
                onChange={(e) => onGateD20Change(e.target.value)}
                className="w-20 px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                placeholder="d20"
              />
              {gateRollMode !== 'none' && (
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={gateD20Second}
                  onChange={(e) => onGateD20SecondChange(e.target.value)}
                  className="w-24 px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="第二颗 d20"
                />
              )}
              <AdvDisadvToggle
                manualMode={gateRollMode}
                onChange={onGateRollModeChange}
                mode={gateRollMode}
                reasons={NO_REASONS}
              />
            </div>
            {gatePrePreview && (
              <div className={`mt-1 text-xs font-medium ${gatePrePreview.res.success ? 'text-green-500' : 'text-red-500'}`}>
                豁免 {gatePrePreview.res.total} vs DC {gatePrePreview.dc} → {gatePrePreview.res.success ? '成功' : '失败'}
              </div>
            )}
          </div>
          {recordType === 'damage' && (
            <label className="flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light cursor-pointer">
              <input
                type="checkbox"
                checked={halfOnSave}
                onChange={(e) => onHalfOnSaveChange(e.target.checked)}
                className="rounded"
              />
              成功减半（取消则成功免伤）
            </label>
          )}
          <div className="text-[11px] opacity-60 dark:text-text-dark-muted light:text-text-light-muted">
            {recordType === 'damage' ? '成功：减半或免伤；失败：全额伤害' : '成功：不附加状态；失败：附加状态'}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 light:bg-black/35">
      <div className="w-full max-w-md rounded-xl p-4 dark:bg-card-dark light:bg-card-light border dark:border-border-dark light:border-border-light max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold dark:text-text-dark light:text-text-light">
            {manualRecordTemplateTitle(recordType)}
          </h3>
          <button
            onClick={onCancel}
            className="p-1 rounded hover:bg-white/10 light:hover:bg-bg-light-3"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {memoryOffer && (
          <div className="mb-3 rounded-lg border border-primary/50 bg-primary/10 px-3 py-2 text-xs dark:text-text-dark light:text-text-light">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-medium text-primary">
                检测到操作记忆《{memoryOffer.label}》（{memoryOffer.steps.length} 步），是否调用？
              </span>
              <div className="flex gap-1.5 shrink-0">
                <button
                  onClick={onApplyMemory}
                  className="px-2 py-1 rounded bg-primary text-white text-xs hover:bg-primary/90 transition-colors"
                >
                  应用记忆
                </button>
                <button
                  onClick={onDismissMemoryOffer}
                  className="px-2 py-1 rounded border dark:border-border-dark light:border-border-light text-xs hover:bg-white/5 transition-colors light:hover:bg-bg-light-3"
                >
                  忽略
                </button>
              </div>
            </div>
            <div className="mt-1 opacity-70">应用后按记忆预填声明参数，骰值与目标现场填写；结束时自动记住本次声明。</div>
          </div>
        )}

        {memoryReplay && (
          <div className="mb-3 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-xs flex items-center justify-between gap-2 flex-wrap dark:text-text-dark light:text-text-light">
            <span>已调用操作记忆《{memoryReplay.label}》· 第 {memoryReplay.index}/{memoryReplay.total} 步</span>
            <button
              onClick={onDismissReplay}
              className="px-2 py-1 rounded border dark:border-border-dark light:border-border-light text-xs hover:bg-white/5 transition-colors shrink-0 light:hover:bg-bg-light-3"
            >
              不使用记忆
            </button>
          </div>
        )}

        {featureContext && (
          <div className="mb-3 rounded-lg border border-primary/40 bg-primary/5">
            <div className="px-3 py-2 text-xs font-medium text-primary">
              来源技能：{featureContext.name}
              <span className="ml-2 font-normal opacity-70">（资源已按技能扣减，此处仅补记效果）</span>
            </div>
            <div className="px-3 pb-3 text-xs whitespace-pre-wrap max-h-40 overflow-y-auto dark:text-text-dark light:text-text-light">
              {featureContext.description || '（该技能无描述）'}
            </div>
            {featureContext.hint && (
              <div className="px-3 pb-3 text-xs opacity-70 dark:text-text-dark-muted light:text-text-light-muted">
                提示：{featureContext.hint}
              </div>
            )}
          </div>
        )}

        {declarationSteps > 0 && (
          <div className="mb-3 rounded-lg border border-emerald-500/40 bg-emerald-500/5 px-3 py-2 text-xs dark:text-text-dark light:text-text-light">
            本次声明已应用 {declarationSteps} 项操作；资源已在首步计入，后续步骤不再消耗。确认无误后点「结束声明」。
          </div>
        )}

        {recordType === 'attack' && (
          <div className="space-y-4">
            {/* 目标选择 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                被攻击者
              </label>
              <select
                value={targetId}
                onChange={(e) => {
                  onTargetIdChange(e.target.value);
                  onAttackD20Change('');
                  onAttackD20SecondChange('');
                  onCritChange(false);
              if (!costLocked) onActionCostChange('action');
              onAttackCountChange('1');
                }}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
              >
                <option value="">选择目标...</option>
                {combatants.map(c => {
                  // 禁止选择自己 + 禁止选择同队（PC 攻击 NPC / NPC 攻击 PC）
                  if (attacker && (c.id === attacker.id || (c.id !== attacker.id && c.isPc === attacker.isPc))) {
                    return null;
                  }
                  const circle = getInitiativeCircle(c.id);
                  return (
                    <option key={c.id} value={c.id}>
                      {circle} {c.name}（先攻 {c.initiative}）
                    </option>
                  );
                })}
              </select>
              {/* 显示目标 AC */}
              {targetId && (() => {
                const target = combatants.find(c => c.id === targetId);
                if (!target) return null;
                const effAc = getEffectiveAc(target);
                if (!effAc && effAc !== 0) return null;
                return (
                  <div className="mt-1 text-xs text-primary font-medium">
                    目标 AC：{effAc}
                  </div>
                );
              })()}
            </div>

            {/* 攻击检定：d20 + 加值，优/劣势两颗骰 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                攻击检定（d20 + 加值）
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={attackD20}
                  onChange={(e) => onAttackD20Change(e.target.value)}
                  className="w-20 px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="d20"
                />
                {rollMode !== 'none' && (
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={attackD20Second}
                    onChange={(e) => onAttackD20SecondChange(e.target.value)}
                    className="w-24 px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                    placeholder="第二颗 d20"
                  />
                )}
                <div className="flex items-center gap-1">
                  <span className="text-xs opacity-60">+</span>
                  <input
                    type="number"
                    value={attackBonus}
                    onChange={(e) => onAttackBonusChange(e.target.value)}
                    className="w-16 px-2 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                    placeholder="加值"
                  />
                </div>
                <AdvDisadvToggle
                  manualMode={rollMode}
                  onChange={onRollModeChange}
                  mode={rollMode}
                  reasons={NO_REASONS}
                />
              </div>
              {rollInfo && (
                <div className={`mt-1 text-xs font-medium ${rollInfo.hit ? 'text-green-500' : 'text-red-500'}`}>
                  {rollInfo.d20} {bonusValue >= 0 ? '+' : ''}{bonusValue} = {rollInfo.total}
                  {' '}{rollInfo.hit ? '≥' : '<'} AC {targetAc} → {rollInfo.hit ? '命中' : '未命中'}
                  {rollInfo.isNatural20 && '（自然20）'}
                  {rollInfo.isNatural1 && '（自然1 必失）'}
                  {rollInfo.critical && '（重击）'}
                </div>
              )}
            </div>

            {/* 资源消耗与攻击次数 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  消耗
                </label>
                <select
                  value={actionCost}
                  disabled={costLocked}
                  onChange={(e) => onActionCostChange(e.target.value as ManualActionCost)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {(['action', 'bonus', 'reaction', 'free'] as const).map((k) => (
                    <option key={k} value={k}>
                      {MANUAL_ACTION_COST_LABELS[k]}
                      {!actionAvailability[k] ? '（已用尽）' : ''}
                    </option>
                  ))}
                </select>
                {!actionAvailability[actionCost] && (
                  <div className="mt-1 text-xs text-red-500">本回合该资源已用尽，确认时会被拦截</div>
                )}
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  攻击次数（多重攻击只扣一次资源）
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={attackCount}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '' || (parseInt(v, 10) >= 1 && parseInt(v, 10) <= 10)) {
                      onAttackCountChange(v);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="1"
                />
              </div>
            </div>

            {/* 攻击方式 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                攻击方式
              </label>
              <input
                type="text"
                value={attackMethod}
                onChange={(e) => onAttackMethodChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                placeholder="例如：长剑挥砍"
              />
            </div>

            {/* 伤害来源与类型：决定抗性/易伤/免疫是否生效 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害来源
                </label>
                <select
                  value={attackSource}
                  onChange={(e) => onAttackSourceChange(e.target.value as ManualAttackSource)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="weapon">武器</option>
                  <option value="spell">法术</option>
                  <option value="effect">其他效果</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害类型
                </label>
                <select
                  value={damageType}
                  onChange={(e) => onDamageTypeChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="">未声明（不应用抗性）</option>
                  {DAMAGE_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 高级选项：武器材质宽松判定显式化（默认折叠） */}
            <details className="rounded-lg border dark:border-border-dark light:border-border-light">
              <summary className="px-3 py-2 text-xs font-medium cursor-pointer select-none dark:text-text-dark light:text-text-light">
                高级选项（武器材质判定）
                <span className="ml-1 font-normal opacity-60">
                  {attackSource === 'weapon' && autoTraitLabel ? `自动：${autoTraitLabel}` : '默认自动'}
                </span>
              </summary>
              <div className="px-3 pb-3 space-y-2">
                <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  仅武器来源生效；显式指定优先于攻击方式文本（如「魔法长剑」）。
                </div>
                {WEAPON_TRAIT_FIELDS.map((field) => (
                  <div key={field.key} className="flex items-center justify-between gap-2">
                    <span className="text-xs dark:text-text-dark light:text-text-light">{field.label}</span>
                    <select
                      value={weaponTraits[field.key] === true ? 'true' : weaponTraits[field.key] === false ? 'false' : ''}
                      disabled={attackSource !== 'weapon'}
                      onChange={(e) => {
                        const v = e.target.value;
                        onWeaponTraitsChange({ [field.key]: v === '' ? null : v === 'true' } as Partial<ManualWeaponTraits>);
                      }}
                      className="w-28 px-2 py-1.5 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-xs outline-none focus:border-primary disabled:opacity-40"
                    >
                      <option value="">自动</option>
                      <option value="true">是</option>
                      <option value="false">否</option>
                    </select>
                  </div>
                ))}
              </div>
            </details>

            {/* 伤害（命中后显示） */}
            {selectedTarget && rollInfo?.hit && (() => {
              const tgt = selectedTarget;
              return (
                <>
                  <div>
                    <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                      伤害值（整数，不为0）
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={damage}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '' || (parseInt(v, 10) >= 1)) {
                          onDamageChange(v);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                      placeholder="例如：15"
                    />
                    {damagePreview && (damagePreview.breakdown || !damagePreview.damageType) && (
                      <div className={`mt-1 text-xs font-medium ${damagePreview.resolution.anyImmune ? 'text-gray-500 dark:text-gray-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {damagePreview.breakdown || '未声明伤害类型，不应用抗性'}
                      </div>
                    )}
                  </div>

                  <label className="flex items-center gap-2 p-2 rounded-lg border border-amber-500/30 bg-amber-500/5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={crit || !!rollInfo?.isNatural20}
                      disabled={!!rollInfo?.isNatural20}
                      onChange={(e) => onCritChange(e.target.checked)}
                      className="rounded"
                    />
                    <span className="text-xs text-amber-600 dark:text-amber-400">
                      重击（伤害骰翻倍请自行结算）
                      {rollInfo?.isNatural20 ? '，自然20 已自动重击' : ''}
                    </span>
                  </label>

                  {/* 干掉目标 */}
                  {targetId && (() => {
                    const target = combatants.find(c => c.id === targetId);
                    if (!target || target.currentHp === undefined) return null;
                    const finalDmg = damagePreview?.final ?? (parseInt(damage, 10) || 0);
                    const willKill = finalDmg > 0 && finalDmg >= (target.currentHp ?? 0);
                    if (!willKill) return null;
                    return (
                      <label className="flex items-center gap-2 p-2 rounded-lg bg-red-500/10 border border-red-500/30 cursor-pointer mt-3">
                        <input
                          type="checkbox"
                          checked={isKill}
                          onChange={(e) => onIsKillChange(e.target.checked)}
                          className="rounded"
                        />
                        <span className="text-xs text-red-500 dark:text-red-400">
                          造成致命伤害，{target.isPc ? '使其昏迷' : '将其杀死'}
                        </span>
                      </label>
                    );
                  })()}
                </>
              );
            })()}

            {/* 预览文本 */}
            {selectedTarget && (() => {
              const target = selectedTarget;
              let preview = '';
              if (!rollInfo) {
                preview = rollMode === 'none' ? '请先填写 d20 骰值' : '请填写两颗 d20 骰值';
              } else if (!rollInfo.hit) {
                preview = `对 ${target.name} 的攻击未命中（d20 ${rollInfo.d20} + ${bonusValue} = ${rollInfo.total} vs AC ${targetAc}）`;
                if (rollInfo.isNatural1) preview += '，自然1 必失';
              } else {
                const rawDmg = parseInt(damage, 10) || 0;
                const dmg = damagePreview?.final ?? rawDmg;
                const typeLabel = damagePreview?.damageType ? `${damagePreview.damageType}` : '';
                preview = `对 ${target.name} 的攻击命中（d20 ${rollInfo.d20} + ${bonusValue} = ${rollInfo.total} vs AC ${targetAc}）`;
                if (rollInfo.critical) preview += '，重击';
                preview += `，用${attackMethod || '???'}造成${dmg}点${typeLabel}伤害`;
                if (damagePreview?.breakdown) preview += `（${damagePreview.breakdown}）`;
                if (isKill && dmg > 0) preview += target.isPc ? `，将其击昏` : `，将其杀死`;
              }
              return (
                <div className="p-2 rounded-lg bg-bg-dark/50 border border-border-dark text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  <span className="opacity-60">预览：</span>{preview}
                </div>
              );
            })()}
          </div>
        )}

        {recordType === 'damage' && (
          <div className="space-y-4">
            {/* 目标：直接伤害可命中任意参战者（含友方/自身/环境目标） */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                受伤目标
              </label>
              <select
                value={targetId}
                onChange={(e) => onTargetIdChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
              >
                <option value="">选择目标...</option>
                {combatants.map(c => {
                  const circle = getInitiativeCircle(c.id);
                  return (
                    <option key={c.id} value={c.id}>
                      {circle} {c.name}（先攻 {c.initiative}）
                    </option>
                  );
                })}
              </select>
            </div>

            {/* 效果/来源描述 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                效果/来源描述
              </label>
              <input
                type="text"
                value={attackMethod}
                onChange={(e) => onAttackMethodChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                placeholder="例如：陷阱、持续火焰、反伤"
              />
            </div>

            {gateSection}

            {/* 资源消耗 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                消耗
              </label>
              <select
                value={actionCost}
                disabled={costLocked}
                onChange={(e) => onActionCostChange(e.target.value as ManualActionCost)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
              >
                {(['free', 'action', 'bonus', 'reaction'] as const).map((k) => (
                  <option key={k} value={k}>
                    {MANUAL_ACTION_COST_LABELS[k]}
                    {!actionAvailability[k] ? '（已用尽）' : ''}
                  </option>
                ))}
              </select>
              {!actionAvailability[actionCost] && (
                <div className="mt-1 text-xs text-red-500">本回合该资源已用尽，确认时会被拦截</div>
              )}
            </div>

            {/* 伤害值 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                伤害值（正整数）
              </label>
              <input
                type="number"
                min={1}
                value={damage}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '' || parseInt(v, 10) >= 1) onDamageChange(v);
                }}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                placeholder="例如：8"
              />
            </div>

            {/* 伤害来源与类型 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害来源
                </label>
                <select
                  value={attackSource}
                  onChange={(e) => onAttackSourceChange(e.target.value as ManualAttackSource)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="effect">其他效果</option>
                  <option value="weapon">武器</option>
                  <option value="spell">法术</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害类型
                </label>
                <select
                  value={damageType}
                  onChange={(e) => onDamageTypeChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="">未声明（不应用抗性）</option>
                  {DAMAGE_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 若干伤：最终伤害 > 0 才会击倒 */}
            <label className="flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light">
              <input
                type="checkbox"
                checked={isKill}
                onChange={(e) => onIsKillChange(e.target.checked)}
              />
              致命伤害（击杀/击昏，仅最终伤害 &gt; 0 时生效）
            </label>

            {/* 预览 */}
            {selectedTarget && damagePreview && (
              <div className="p-2 rounded-lg bg-bg-dark/50 border border-border-dark text-xs dark:text-text-dark-muted light:text-text-light-muted space-y-1">
                <div>
                  <span className="opacity-60">预览：</span>
                  {selectedTarget.name} 受到 {damagePreview.final} 点{damagePreview.damageType ?? ''}伤害
                </div>
                {damagePreview.breakdown && <div className="text-primary">抗性结算：{damagePreview.breakdown}</div>}
                {!damagePreview.damageType && <div className="opacity-60">未声明伤害类型，不应用抗性</div>}
                {selectedTarget.currentHp !== undefined && damagePreview.final >= selectedTarget.currentHp && (
                  <div className="text-danger">伤害足以使目标 HP 归零</div>
                )}
              </div>
            )}
          </div>
        )}

        {recordType === 'recovery' && (
          <div className="space-y-4">
            {/* 恢复目标 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                恢复目标（可选，默认恢复自己）
              </label>
              <select
                value={targetId}
                onChange={(e) => onTargetIdChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
              >
                <option value="">恢复自己</option>
                {combatants.map(c => {
                  const circle = getInitiativeCircle(c.id);
                  return (
                    <option key={c.id} value={c.id}>
                      {circle} {c.name}（先攻 {c.initiative}）
                    </option>
                  );
                })}
              </select>
            </div>

            {/* 资源消耗 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                消耗
              </label>
              <select
                value={actionCost}
                disabled={costLocked}
                onChange={(e) => onActionCostChange(e.target.value as ManualActionCost)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
              >
                {(['action', 'bonus', 'reaction', 'free'] as const).map((k) => (
                  <option key={k} value={k}>
                    {MANUAL_ACTION_COST_LABELS[k]}
                    {!actionAvailability[k] ? '（已用尽）' : ''}
                  </option>
                ))}
              </select>
              {!actionAvailability[actionCost] && (
                <div className="mt-1 text-xs text-red-500">本回合该资源已用尽，确认时会被拦截</div>
              )}
            </div>

            {/* 恢复方式 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                恢复方式
              </label>
              <input
                type="text"
                value={healMethod}
                onChange={(e) => onHealMethodChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                placeholder="例如：治疗术、治疗药水"
              />
            </div>

            {/* 恢复量 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                恢复量（正整数）
              </label>
              <input
                type="number"
                min={1}
                value={healAmount}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '' || (parseInt(v, 10) >= 1)) {
                    onHealAmountChange(v);
                  }
                }}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                placeholder="例如：10"
              />
            </div>

            {/* 预览 */}
            {(() => {
              const target = targetId
                ? combatants.find(c => c.id === targetId)
                : attacker;
              const amount = parseInt(healAmount, 10) || 0;
              const method = healMethod || '???';
              const tName = target?.name || '自己';
              return (
                <div className="p-2 rounded-lg bg-bg-dark/50 border border-border-dark text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  <span className="opacity-60">预览：</span>
                  用{method}恢复了{tName} {amount}点生命值
                </div>
              );
            })()}
          </div>
        )}

        {recordType === 'save' && (
          <div className="space-y-4">
            {/* 目标：豁免者可为目标自身（如陷阱/持续伤害） */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                豁免目标
              </label>
              <select
                value={targetId}
                onChange={(e) => {
                  onTargetIdChange(e.target.value);
                  onAttackD20Change('');
                  onAttackD20SecondChange('');
                }}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
              >
                <option value="">选择目标...</option>
                {combatants.map(c => {
                  const circle = getInitiativeCircle(c.id);
                  return (
                    <option key={c.id} value={c.id}>
                      {circle} {c.name}（先攻 {c.initiative}）
                    </option>
                  );
                })}
              </select>
            </div>

            {/* 豁免属性 + DC */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  豁免属性
                </label>
                <select
                  value={saveAbility}
                  onChange={(e) => onSaveAbilityChange(e.target.value as AbilityKey)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {SAVE_ABILITY_KEYS.map((k) => (
                    <option key={k} value={k}>{ABILITY_LABEL_MAP[k]}豁免</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  豁免 DC
                </label>
                <input
                  type="number"
                  min={1}
                  value={saveDc}
                  onChange={(e) => onSaveDcChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：15"
                />
              </div>
            </div>

            {/* 豁免加值：自动 + 覆盖 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  自动加值
                </label>
                <div className="px-3 py-2 rounded-lg border border-dashed dark:border-border-dark light:border-border-light text-sm dark:text-text-dark light:text-text-light">
                  {saveAutoBonus ? (
                    <span title={saveAutoBonus.formula}>
                      {saveAutoBonus.total >= 0 ? '+' : ''}{saveAutoBonus.total}
                      <span className="ml-1 text-xs opacity-60">{saveAutoBonus.fromCharacter ? '角色卡' : '属性快照'}</span>
                    </span>
                  ) : (
                    <span className="opacity-60">属性未知（+0）</span>
                  )}
                </div>
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  覆盖加值（留空用自动）
                </label>
                <input
                  type="number"
                  value={saveBonusOverride}
                  onChange={(e) => onSaveBonusOverrideChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="自动"
                />
              </div>
            </div>

            {/* 豁免检定：d20 + 优/劣势两颗 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                豁免检定（d20）
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={attackD20}
                  onChange={(e) => onAttackD20Change(e.target.value)}
                  className="w-20 px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="d20"
                />
                {rollMode !== 'none' && (
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={attackD20Second}
                    onChange={(e) => onAttackD20SecondChange(e.target.value)}
                    className="w-24 px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                    placeholder="第二颗 d20"
                  />
                )}
                <AdvDisadvToggle
                  manualMode={rollMode}
                  onChange={onRollModeChange}
                  mode={rollMode}
                  reasons={NO_REASONS}
                />
              </div>
              {savePrePreview && (
                <div className={`mt-1 text-xs font-medium ${savePrePreview.res.success ? 'text-green-500' : 'text-red-500'}`}>
                  豁免 {savePrePreview.res.total} vs DC {savePrePreview.dc} → {savePrePreview.res.success ? '成功' : '失败'}
                </div>
              )}
            </div>

            {/* 伤害值（失败全额，成功按「减半」） */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害值（失败全额）
                </label>
                <input
                  type="number"
                  min={0}
                  value={damage}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '' || parseInt(v, 10) >= 0) onDamageChange(v);
                  }}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：10"
                />
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 p-2 rounded-lg border border-amber-500/30 bg-amber-500/5 cursor-pointer w-full">
                  <input
                    type="checkbox"
                    checked={halfOnSave}
                    onChange={(e) => onHalfOnSaveChange(e.target.checked)}
                    className="rounded"
                  />
                  <span className="text-xs text-amber-600 dark:text-amber-400">成功减半（取消则成功免伤）</span>
                </label>
              </div>
            </div>

            {/* 消耗与来源 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  消耗
                </label>
                <select
                  value={actionCost}
                  disabled={costLocked}
                  onChange={(e) => onActionCostChange(e.target.value as ManualActionCost)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {(['free', 'action', 'bonus', 'reaction'] as const).map((k) => (
                    <option key={k} value={k}>
                      {MANUAL_ACTION_COST_LABELS[k]}
                      {!actionAvailability[k] ? '（已用尽）' : ''}
                    </option>
                  ))}
                </select>
                {!actionAvailability[actionCost] && (
                  <div className="mt-1 text-xs text-red-500">本回合该资源已用尽，确认时会被拦截</div>
                )}
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害来源
                </label>
                <select
                  value={attackSource}
                  onChange={(e) => onAttackSourceChange(e.target.value as ManualAttackSource)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="effect">其他效果</option>
                  <option value="spell">法术</option>
                  <option value="weapon">武器</option>
                </select>
              </div>
            </div>

            {/* 效果/来源描述 + 伤害类型 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  效果/来源描述
                </label>
                <input
                  type="text"
                  value={attackMethod}
                  onChange={(e) => onAttackMethodChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：吐息、定身术"
                />
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害类型
                </label>
                <select
                  value={damageType}
                  onChange={(e) => onDamageTypeChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="">未声明（不应用抗性）</option>
                  {DAMAGE_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 致命伤害 */}
            <label className="flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light">
              <input
                type="checkbox"
                checked={isKill}
                onChange={(e) => onIsKillChange(e.target.checked)}
              />
              致命伤害（击杀/击昏，仅最终伤害 &gt; 0 时生效）
            </label>

            {/* 预览 */}
            {selectedTarget && savePrePreview && (
              <div className="p-2 rounded-lg bg-bg-dark/50 border border-border-dark text-xs dark:text-text-dark-muted light:text-text-light-muted space-y-1">
                <div>
                  <span className="opacity-60">预览：</span>
                  {selectedTarget.name} 豁免 {savePrePreview.res.total} vs DC {savePrePreview.dc} → {savePrePreview.res.success ? '成功' : '失败'}
                  {savePrePreview.res.damage > 0
                    ? `，受到 ${savePrePreview.dmgPreview?.final ?? savePrePreview.res.damage} 点${savePrePreview.dmgPreview?.damageType ?? ''}伤害`
                    : '，未受伤'}
                </div>
                {savePrePreview.dmgPreview?.breakdown && <div className="text-primary">抗性结算：{savePrePreview.dmgPreview.breakdown}</div>}
                {savePrePreview.res.damage > 0 && !savePrePreview.dmgPreview?.damageType && <div className="opacity-60">未声明伤害类型，不应用抗性</div>}
              </div>
            )}
          </div>
        )}

        {recordType === 'range' && (
          <div className="space-y-4">
            {/* 多选目标 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                受影响目标（可多选，逐个豁免）
              </label>
              <div className="max-h-44 overflow-y-auto rounded-lg border dark:border-border-dark light:border-border-light divide-y dark:divide-border-dark light:divide-border-light">
                {combatants.map(c => {
                  const checked = rangeTargetIds.includes(c.id);
                  return (
                    <label key={c.id} className="flex items-center gap-2 px-2 py-1.5 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          onRangeTargetIdsChange(
                            e.target.checked
                              ? [...rangeTargetIds, c.id]
                              : rangeTargetIds.filter((id) => id !== c.id),
                          );
                          if (!e.target.checked) onRangeRollChange(c.id, '');
                        }}
                        className="rounded"
                      />
                      <span className="dark:text-text-dark light:text-text-light">
                        {getInitiativeCircle(c.id)} {c.name}（先攻 {c.initiative}）
                      </span>
                    </label>
                  );
                })}
                {combatants.length === 0 && (
                  <div className="px-2 py-1.5 text-xs opacity-60">无可选目标</div>
                )}
              </div>
            </div>

            {/* 豁免属性 + DC + 加值覆盖 */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  豁免属性
                </label>
                <select
                  value={saveAbility}
                  onChange={(e) => onSaveAbilityChange(e.target.value as AbilityKey)}
                  className="w-full px-2 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {SAVE_ABILITY_KEYS.map((k) => (
                    <option key={k} value={k}>{ABILITY_LABEL_MAP[k]}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  豁免 DC
                </label>
                <input
                  type="number"
                  min={1}
                  value={saveDc}
                  onChange={(e) => onSaveDcChange(e.target.value)}
                  className="w-full px-2 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：15"
                />
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  覆盖加值（留空自动）
                </label>
                <input
                  type="number"
                  value={saveBonusOverride}
                  onChange={(e) => onSaveBonusOverrideChange(e.target.value)}
                  className="w-full px-2 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="自动"
                />
              </div>
            </div>

            {/* 逐目标骰值 */}
            {rangeTargetIds.length > 0 && (
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  逐目标豁免骰值（d20）
                </label>
                <div className="space-y-1">
                  {combatants.filter(c => rangeTargetIds.includes(c.id)).map(c => (
                    <div key={c.id} className="flex items-center gap-2">
                      <span className="flex-1 text-xs truncate dark:text-text-dark light:text-text-light">{c.name}</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={rangeRolls[c.id] ?? ''}
                        onChange={(e) => onRangeRollChange(c.id, e.target.value)}
                        className="w-20 px-2 py-1.5 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                        placeholder="d20"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 伤害 + 成功减半 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害值（失败全额）
                </label>
                <input
                  type="number"
                  min={0}
                  value={damage}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '' || parseInt(v, 10) >= 0) onDamageChange(v);
                  }}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：10"
                />
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 p-2 rounded-lg border border-amber-500/30 bg-amber-500/5 cursor-pointer w-full">
                  <input
                    type="checkbox"
                    checked={halfOnSave}
                    onChange={(e) => onHalfOnSaveChange(e.target.checked)}
                    className="rounded"
                  />
                  <span className="text-xs text-amber-600 dark:text-amber-400">成功减半（取消则成功免伤）</span>
                </label>
              </div>
            </div>

            {/* 消耗 + 来源 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  消耗
                </label>
                <select
                  value={actionCost}
                  disabled={costLocked}
                  onChange={(e) => onActionCostChange(e.target.value as ManualActionCost)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {(['free', 'action', 'bonus', 'reaction'] as const).map((k) => (
                    <option key={k} value={k}>
                      {MANUAL_ACTION_COST_LABELS[k]}
                      {!actionAvailability[k] ? '（已用尽）' : ''}
                    </option>
                  ))}
                </select>
                {!actionAvailability[actionCost] && (
                  <div className="mt-1 text-xs text-red-500">本回合该资源已用尽，确认时会被拦截</div>
                )}
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害来源
                </label>
                <select
                  value={attackSource}
                  onChange={(e) => onAttackSourceChange(e.target.value as ManualAttackSource)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="spell">法术</option>
                  <option value="effect">其他效果</option>
                  <option value="weapon">武器</option>
                </select>
              </div>
            </div>

            {/* 效果描述 + 伤害类型 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  效果/来源描述
                </label>
                <input
                  type="text"
                  value={attackMethod}
                  onChange={(e) => onAttackMethodChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：火球术"
                />
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害类型
                </label>
                <select
                  value={damageType}
                  onChange={(e) => onDamageTypeChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="">未声明（不应用抗性）</option>
                  {DAMAGE_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 致命伤害 */}
            <label className="flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light">
              <input
                type="checkbox"
                checked={isKill}
                onChange={(e) => onIsKillChange(e.target.checked)}
              />
              致命伤害（击杀/击昏，仅最终伤害 &gt; 0 时生效）
            </label>
          </div>
        )}

        {recordType === 'zone' && (
          <div className="space-y-4">
            {/* 几何：形状 + 尺寸 + 朝向 */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  形状
                </label>
                <select
                  value={zoneShape}
                  onChange={(e) => onZoneShapeChange(e.target.value as AoeShape)}
                  className="w-full px-2 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {(Object.keys(AOE_SHAPE_LABELS) as AoeShape[]).map((s) => (
                    <option key={s} value={s}>{AOE_SHAPE_LABELS[s]}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  {zoneShape === 'cube' ? '边长' : zoneShape === 'cone' || zoneShape === 'line' ? '长度' : '半径'}（尺）
                </label>
                <input
                  type="number"
                  min={5}
                  step={5}
                  value={zoneSizeFt}
                  onChange={(e) => onZoneSizeFtChange(e.target.value)}
                  className="w-full px-2 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="20"
                />
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  朝向
                </label>
                <select
                  value={zoneDirection}
                  onChange={(e) => onZoneDirectionChange(e.target.value as Bearing)}
                  className="w-full px-2 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {DIRECTION_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
              原点取施法者所在格；锥状/线状/立方使用朝向，球状/柱状忽略朝向。
            </div>

            {/* 区域类型 */}
            <div>
              <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                区域类型
              </label>
              <select
                value={zoneType}
                onChange={(e) => onZoneTypeChange(e.target.value as ZoneType)}
                className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
              >
                {ZONE_TYPE_OPTIONS.map((z) => (
                  <option key={z.value} value={z.value}>{z.label}</option>
                ))}
              </select>
              <div className="mt-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                {ZONE_PRESETS[zoneType].description}
              </div>
            </div>

            {/* 每次伤害 + 类型 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  每次伤害（0 = 无伤害）
                </label>
                <input
                  type="number"
                  min={0}
                  value={damage}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '' || parseInt(v, 10) >= 0) onDamageChange(v);
                  }}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：5"
                />
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  伤害类型
                </label>
                <select
                  value={damageType}
                  onChange={(e) => onDamageTypeChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="">默认（按区域类型）</option>
                  {DAMAGE_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light">
              <input
                type="checkbox"
                checked={zoneMagical}
                onChange={(e) => onZoneMagicalChange(e.target.checked)}
              />
              魔法伤害（法术创造的区域）
            </label>

            {/* 豁免 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  豁免属性
                </label>
                <select
                  value={saveAbility}
                  onChange={(e) => onSaveAbilityChange(e.target.value as AbilityKey)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {SAVE_ABILITY_KEYS.map((k) => (
                    <option key={k} value={k}>{ABILITY_LABEL_MAP[k]}豁免</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  豁免 DC（0 = 不豁免）
                </label>
                <input
                  type="number"
                  min={0}
                  value={saveDc}
                  onChange={(e) => onSaveDcChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：15"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 p-2 rounded-lg border border-amber-500/30 bg-amber-500/5 cursor-pointer">
              <input
                type="checkbox"
                checked={halfOnSave}
                onChange={(e) => onHalfOnSaveChange(e.target.checked)}
                className="rounded"
              />
              <span className="text-xs text-amber-600 dark:text-amber-400">豁免成功减半（取消则成功免伤）</span>
            </label>

            {/* 持续 + 可移动 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  持续回合（0 = 永久）
                </label>
                <input
                  type="number"
                  min={0}
                  value={zoneDurationRounds}
                  onChange={(e) => onZoneDurationRoundsChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="0"
                />
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light">
                  <input
                    type="checkbox"
                    checked={zoneMovable}
                    onChange={(e) => onZoneMovableChange(e.target.checked)}
                  />
                  可移动
                </label>
              </div>
            </div>

            {/* 消耗 + 来源描述 */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  消耗
                </label>
                <select
                  value={actionCost}
                  disabled={costLocked}
                  onChange={(e) => onActionCostChange(e.target.value as ManualActionCost)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {(['free', 'action', 'bonus', 'reaction'] as const).map((k) => (
                    <option key={k} value={k}>
                      {MANUAL_ACTION_COST_LABELS[k]}
                      {!actionAvailability[k] ? '（已用尽）' : ''}
                    </option>
                  ))}
                </select>
                {!actionAvailability[actionCost] && (
                  <div className="mt-1 text-xs text-red-500">本回合该资源已用尽，确认时会被拦截</div>
                )}
              </div>
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  效果/来源描述
                </label>
                <input
                  type="text"
                  value={attackMethod}
                  onChange={(e) => onAttackMethodChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：火墙术"
                />
              </div>
            </div>

            {/* 预览 */}
            <div className="p-2 rounded-lg bg-bg-dark/50 border border-border-dark text-xs dark:text-text-dark-muted light:text-text-light-muted">
              <span className="opacity-60">预览：</span>
              在施法者所在格生成
              {(() => {
                const size = parseInt(zoneSizeFt, 10) || 0;
                const spec = zoneShape === 'cube'
                  ? { shape: 'cube' as const, sideFt: size }
                  : zoneShape === 'line'
                    ? { shape: 'line' as const, lengthFt: size, widthFt: 5 }
                    : zoneShape === 'cone'
                      ? { shape: 'cone' as const, lengthFt: size }
                      : { shape: zoneShape, radiusFt: size };
                return describeAoeSpec(spec);
              })()}
              区域（{ZONE_PRESETS[zoneType].label}
              {(() => {
                const amt = parseInt(damage, 10) || 0;
                return amt > 0 ? `，每次 ${amt} 点伤害` : '，无伤害';
              })()}
              ）；落在格子上的参战者将在进入/回合结束时触发效果
            </div>
          </div>
        )}

        {recordType === 'status' && (() => {
          const conditions = statusLibrary.listConditions();
          const effects = statusLibrary.listEffects();
          const selectedDef = statusKey ? statusLibrary.get(statusKey) : undefined;
          const tgtName = selectedTarget?.name || '目标';
          return (
            <div className="space-y-4">
              {/* 目标 */}
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  状态目标
                </label>
                <select
                  value={targetId}
                  onChange={(e) => onTargetIdChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="">选择目标...</option>
                  {combatants.map(c => {
                    const circle = getInitiativeCircle(c.id);
                    return (
                      <option key={c.id} value={c.id}>
                        {circle} {c.name}（先攻 {c.initiative}）
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* 附加 / 解除 */}
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  操作方向
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['apply', 'remove'] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => onStatusModeChange(m)}
                      className={`px-3 py-2 rounded-lg border text-sm transition-colors ${
                        statusMode === m
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'dark:border-border-dark light:border-border-light'
                      }`}
                    >
                      {m === 'apply' ? '附加状态' : '解除状态'}
                    </button>
                  ))}
                </div>
              </div>

              {/* 状态定义 */}
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  状态 / 条件
                </label>
                <select
                  value={statusKey}
                  onChange={(e) => onStatusKeyChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  <option value="">选择状态...</option>
                  <optgroup label="标准条件">
                    {conditions.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </optgroup>
                  <optgroup label="效果">
                    {effects.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </optgroup>
                </select>
                {selectedDef && (
                  <div className="mt-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                    {selectedDef.shortDescription || selectedDef.description}
                  </div>
                )}
              </div>

              {/* 来源描述 */}
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  来源描述（可选）
                </label>
                <input
                  type="text"
                  value={attackMethod}
                  onChange={(e) => onAttackMethodChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  placeholder="例如：纠缠术、毒液、恐惧术"
                />
              </div>

              {statusMode === 'apply' && gateSection}

              {/* 持续回合：仅附加可设 */}
              {statusMode === 'apply' && (
                <div>
                  <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                    持续回合（0 = 至手动解除）
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={statusDurationRounds}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === '' || parseInt(v, 10) >= 0) onStatusDurationRoundsChange(v);
                    }}
                    className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                  />
                  <div className="mt-1 text-xs opacity-60 dark:text-text-dark-muted light:text-text-light-muted">
                    放映模式按当前回合累计到期；模拟模式恒为手动解除
                  </div>
                </div>
              )}

              {/* 资源消耗 */}
              <div>
                <label className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted mb-1 block">
                  消耗
                </label>
                <select
                  value={actionCost}
                  disabled={costLocked}
                  onChange={(e) => onActionCostChange(e.target.value as ManualActionCost)}
                  className="w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light text-sm outline-none focus:border-primary"
                >
                  {(['free', 'action', 'bonus', 'reaction'] as const).map((k) => (
                    <option key={k} value={k}>
                      {MANUAL_ACTION_COST_LABELS[k]}
                      {!actionAvailability[k] ? '（已用尽）' : ''}
                    </option>
                  ))}
                </select>
                {!actionAvailability[actionCost] && (
                  <div className="mt-1 text-xs text-red-500">本回合该资源已用尽，确认时会被拦截</div>
                )}
              </div>

              {/* 预览 */}
              <div className="p-2 rounded-lg bg-bg-dark/50 border border-border-dark text-xs dark:text-text-dark-muted light:text-text-light-muted">
                <span className="opacity-60">预览：</span>
                {selectedDef
                  ? statusMode === 'apply'
                    ? `${tgtName} 附加「${selectedDef.name}」（${(parseInt(statusDurationRounds, 10) || 0) > 0 ? `持续 ${parseInt(statusDurationRounds, 10)} 回合` : '至手动解除'}）`
                    : `解除 ${tgtName} 的「${selectedDef.name}」`
                  : '请选择状态/条件'}
              </div>
            </div>
          );
        })()}

        {/* 切换模板：由 manualRecordTemplates 注册表驱动，新增模板无需改此处 */}
        <div className="grid grid-cols-2 gap-2 mt-4">
          {MANUAL_RECORD_TEMPLATES.map(({ type, label, icon: Icon }) => (
            <button
              key={type}
              onClick={() => onSetType(type)}
              className={`flex-1 px-3 py-2 rounded-lg border text-sm transition-colors ${
                recordType === type
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'dark:border-border-dark light:border-border-light'
              }`}
            >
              <Icon className="w-4 h-4 inline mr-1" />{label}
            </button>
          ))}
        </div>

        {/* 操作按钮：首步可确认或取消；已有步骤则只能继续叠加或结束声明 */}
        <div className="flex gap-2 mt-4">
          {declarationSteps === 0 && (
            <button
              onClick={onCancel}
              className="flex-1 px-3 py-2 rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light text-sm hover:bg-white/5 transition-colors light:hover:bg-bg-light-3"
            >
              取消
            </button>
          )}
          <button
            onClick={onConfirm}
            className={`flex-1 px-3 py-2 rounded-lg text-sm transition-colors flex items-center justify-center gap-1 ${
              declarationSteps === 0
                ? 'bg-primary text-white hover:bg-primary/90'
                : 'border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-white/5 light:hover:bg-bg-light-3'
            }`}
          >
            <Check className="w-4 h-4" />{declarationSteps === 0 ? '应用此步' : '继续添加'}
          </button>
          {declarationSteps > 0 && (
            <button
              onClick={onFinish}
              className="flex-1 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors"
            >
              结束声明
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
