// 手动记录模板注册表（单一事实源）：新增模板只需在此登记一条 + 在 ManualRecordDialog 补对应表单 + 在
// useManualRecord.confirmManualRecord 补结算分支，其余（按钮行、标题、切模板时重置、关闭清空）全部由本表驱动。
import { Swords, Flame, Heart, Shield, Target, Cloud, Sparkles, type LucideIcon } from 'lucide-react';
import type { ManualActionCost, ManualMode, ManualRecordType, ManualStatusMode } from '@/types/combat';
import type { AbilityKey } from '@/types/character';
import type { ManualAttackSource, ManualWeaponTraits } from '@/data/manualDamage';
import type { AoeShape } from '@/data/aoeShapes';
import type { Bearing } from '@/data/battleGeometry';
import type { ZoneType } from '@/types/battleground';

/** 手动记录全部可编辑字段的默认值（关闭 / 清空时套用） */
export interface ManualRecordFormDefaults {
  targetId: string;
  attackMethod: string;
  damage: string;
  isKill: boolean;
  d20: string;
  d20Second: string;
  attackBonus: string;
  rollMode: ManualMode;
  crit: boolean;
  actionCost: ManualActionCost;
  attackCount: string;
  damageType: string;
  attackSource: ManualAttackSource;
  weaponTraits: ManualWeaponTraits;
  healMethod: string;
  healAmount: string;
  saveAbility: AbilityKey;
  saveDc: string;
  saveBonusOverride: string;
  halfOnSave: boolean;
  /** 范围施法：多选目标（combatantId）与逐目标 d20 骰值（id -> 骰值字符串） */
  rangeTargetIds: string[];
  rangeRolls: Record<string, string>;
  /** 区域施法：几何形状 / 尺寸（尺，量纲随形状）/ 朝向 / 区域类型 / 持续回合 / 可移动 / 魔法伤害 */
  zoneShape: AoeShape;
  zoneSizeFt: string;
  zoneDirection: Bearing;
  zoneType: ZoneType;
  zoneDurationRounds: string;
  zoneMovable: boolean;
  zoneMagical: boolean;
  /** 状态/条件：附加或解除 / 状态定义 ID / 持续回合（0=至手动解除） */
  statusMode: ManualStatusMode;
  statusKey: string;
  statusDurationRounds: string;
  /** 内联豁免门（伤害/状态模板）：先掷豁免再决定后果 */
  gateEnabled: boolean;
  gateD20: string;
  gateD20Second: string;
  gateRollMode: ManualMode;
}

/** 基础默认（关闭/无模板）：各模板在此之上按需覆盖 */
const BASE_DEFAULTS: ManualRecordFormDefaults = {
  targetId: '',
  attackMethod: '',
  damage: '',
  isKill: false,
  d20: '',
  d20Second: '',
  attackBonus: '0',
  rollMode: 'none',
  crit: false,
  actionCost: 'action',
  attackCount: '1',
  damageType: '',
  attackSource: 'weapon',
  weaponTraits: { magical: null, silvered: null, adamantine: null },
  healMethod: '',
  healAmount: '',
  saveAbility: 'dexterity',
  saveDc: '',
  saveBonusOverride: '',
  halfOnSave: true,
  rangeTargetIds: [],
  rangeRolls: {},
  zoneShape: 'sphere',
  zoneSizeFt: '20',
  zoneDirection: 'E',
  zoneType: 'custom',
  zoneDurationRounds: '0',
  zoneMovable: false,
  zoneMagical: true,
  statusMode: 'apply',
  statusKey: '',
  statusDurationRounds: '0',
  gateEnabled: false,
  gateD20: '',
  gateD20Second: '',
  gateRollMode: 'none',
};

export interface ManualRecordTemplateMeta {
  type: ManualRecordType;
  /** 模板切换按钮文案 */
  label: string;
  /** 弹窗标题 */
  title: string;
  icon: LucideIcon;
  /** 切到该模板时相对 BASE 的覆盖默认值 */
  defaults?: Partial<ManualRecordFormDefaults>;
}

export const MANUAL_RECORD_TEMPLATES: ManualRecordTemplateMeta[] = [
  { type: 'attack', label: '攻击模板', title: '攻击记录', icon: Swords, defaults: { actionCost: 'action', attackSource: 'weapon' } },
  { type: 'damage', label: '伤害模板', title: '伤害记录', icon: Flame, defaults: { actionCost: 'free', attackSource: 'effect', gateEnabled: false, gateRollMode: 'none', halfOnSave: true } },
  { type: 'save', label: '豁免模板', title: '豁免记录', icon: Shield, defaults: { actionCost: 'free', attackSource: 'effect', halfOnSave: true } },
  { type: 'range', label: '范围施法', title: '范围施法记录', icon: Target, defaults: { actionCost: 'action', attackSource: 'spell', halfOnSave: true } },
  { type: 'zone', label: '区域施法', title: '区域施法记录', icon: Cloud, defaults: { actionCost: 'action', attackSource: 'spell', halfOnSave: true, zoneType: 'custom', zoneShape: 'sphere', zoneSizeFt: '20', zoneDirection: 'E', zoneDurationRounds: '0', zoneMovable: false, zoneMagical: true } },
  { type: 'status', label: '状态模板', title: '状态/条件记录', icon: Sparkles, defaults: { actionCost: 'free', attackSource: 'effect', statusMode: 'apply', statusKey: '', statusDurationRounds: '0', gateEnabled: false, gateRollMode: 'none' } },
  { type: 'recovery', label: '恢复模板', title: '恢复记录', icon: Heart, defaults: { actionCost: 'free' } },
];

/** 取某模板（或 null=关闭）的完整默认表单；引用类型（weaponTraits / rangeTargetIds / rangeRolls）每次返回新对象避免共享引用 */
export function manualRecordDefaults(type: ManualRecordType | null): ManualRecordFormDefaults {
  const meta = type ? MANUAL_RECORD_TEMPLATES.find(t => t.type === type) : undefined;
  return {
    ...BASE_DEFAULTS,
    ...(meta?.defaults ?? {}),
    weaponTraits: { ...BASE_DEFAULTS.weaponTraits },
    rangeTargetIds: [...(meta?.defaults?.rangeTargetIds ?? BASE_DEFAULTS.rangeTargetIds)],
    rangeRolls: { ...(meta?.defaults?.rangeRolls ?? BASE_DEFAULTS.rangeRolls) },
  };
}

export function manualRecordTemplateTitle(type: ManualRecordType | null): string {
  return (type ? MANUAL_RECORD_TEMPLATES.find(t => t.type === type) : undefined)?.title ?? '手动记录';
}
