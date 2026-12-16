// 战斗攻击检定弹窗 —— 从沙盘战斗按钮触发
import { useState, useMemo } from 'react';
import { X, Swords, Dices, ChevronLeft } from 'lucide-react';
import { rollDice } from '@/data/diceService';
import { characterStore } from '@/data/characterStore';
import npcTemplateStore from '@/data/npcTemplateStore';
import { computeCombatantAc } from '@/data/combatStore';
import combatStore from '@/data/combatStore';
import { detectAdvantage, resolveRollMode, getMatchedPendingSourceIds, type AdvantageContext } from '@/data/advantageRules';
import { buildOffhandAttackCandidates } from '@/lib/twoWeaponFighting';
import { detectCheckModifiers, computeModifierTotal, collectDiceRequests, getAppliedModifierRefs, resolveModifierValue, type CheckModifierContext } from '@/data/checkModifierRules';
import { getCombatRoundCtx } from '@/data/combatAffinities';
import { globalStatusManager } from '@/data/statusManager';
import { deriveAttackFlags } from '@/data/conditionRules';
import { suggestCoverHint, COVER_LABELS } from '@/data/visionRules';
import { getAmmoNames, matchesAmmoName, isTwoHandedGripOk, hasAmmoProperty } from '@/data/ammo';
import { superiorityDie } from '@/data/battleMaster';
import { getWeaponAttackBonus, resolveWeaponBuffAttackType } from '@/data/weaponBuffRules';
import CheckModifierPanel from './combat/CheckModifierPanel';
import AdvDisadvToggle from './AdvDisadvToggle';
import type { Combatant, NpcAttack, CheckScene, CoverTier } from '@/types/combat';
import type { AdvantageReason, AdvantageResult } from '@/types/combat';
import type { Character, Attack, Equipment } from '@/types/character';
import type { BattlegroundZone } from '@/types/battleground';

interface Props {
  attacker: Combatant;
  target: Combatant;
  onClose: () => void;
  // 攻击者与目标在沙盘上的格子坐标（从 tokenMap 获取）
  attackerPos?: { col: number; row: number };
  targetPos?: { col: number; row: number };
  /** 命中确认：交由 main 切换至伤害弹窗，附带 d20 过程信息用于先攻表格记录 */
  onConfirmHit?: (attack: Attack | NpcAttack, info: {
    d20Rolled: number[];      // 实际投掷的骰子序列（普通模式 1 个，优/劣势 2 个）
    d20Final: number;         // 最终取用的 d20
    bonus: number;            // 攻击加值
    total: number;            // d20Final + bonus
    disadvantage: boolean;    // 检定是否处于劣势
    isNatural1: boolean;      // 自然 1
    isNatural20: boolean;     // 自然 20（重击）
    usageMode?: 'melee' | 'thrown';
    isTwoHandedWield?: boolean; // 多用武器是否双手握持
    /** 弹药消耗信息（弹药属性武器攻击时自动计算） */
    ammoConsumed?: { ammoChildId: string; ammoName: string };
    /** 目标条件触发的致命一击（如 5 尺内攻击麻痹/昏迷目标） */
    isAutoCrit?: boolean;
  }) => void;
  /** 攻击未命中：回传主，写入先攻表格 */
  onAttackMiss?: (info: {
    attackName: string;
    attack: Attack | NpcAttack;
    d20Rolled: number[];
    d20Final: number;
    bonus: number;
    total: number;
    isNatural1: boolean;
    usageMode?: 'melee' | 'thrown';
    /** 弹药消耗信息（弹药属性武器攻击时自动计算） */
    ammoConsumed?: { ammoChildId: string; ammoName: string };
  }) => void;
  /** 可选：攻击者战斗背包（传入后，手持显示/可用性判定读它；否则回退角色卡） */
  combatInventory?: Equipment[];
  /** 可选：目标角色（PC 时传入，用于基于目标战斗背包重算 AC） */
  targetCharacter?: Character | null;
  /** 可选：目标战斗背包（基于目标的 equipmentChanges 派生，用于重算目标 AC） */
  targetCombatInventory?: Equipment[];
  /** 装填武器状态：key 为 "{combatantId}:{attackName}", value=true 已装填 */
  loadedWeapons?: Record<string, boolean>;
  /** 装填状态变更回调（在装填/射击后更新） */
  onLoadedChange?: (key: string, loaded: boolean) => void;
  /** 放映模式：本回合已用过装填武器攻击的参战者（key=combatantId） */
  loadingAttackedThisRound?: Record<string, boolean>;
  /** 战斗模式：playback=放映（装填武器每回合只能攻击一次），simulation=模拟（无限制） */
  combatMode?: 'simulation' | 'playback';
  /**
   * 是否处于"有效放映回合中"（放映+已开始+未暂停+有当前回合）。
   * 暂停放映或非放映模式下为 false，此时不应用回合动作限制（不消耗动作、不检查装填武器每回合一次）。
   * 不填则默认回退为 combatMode === 'playback'（保持向后兼容）。
   */
  playbackTurnActive?: boolean;
  /** 战斗记录 ID（用于消费 pending 标记） */
  recordId?: string;
  /** 当前回合数（用于 pending 过期判定） */
  currentRound?: number;
  /** 所有参战者沙盘位置字典（跨参战者距离判定，如协助动作 5 尺内约束） */
  combatantPositions?: Record<string, { col: number; row: number } | null | undefined> | null;
  /** 借机攻击模式：标题/文案切换为反应语义，动作消耗由调用方按反应处理 */
  reactionMode?: boolean;
  /** 借机攻击模式下：攻击者反应是否已用尽（弹窗内禁用攻击，仅可放弃） */
  reactionSpent?: boolean;
  /**
   * 覆盖攻击者角色卡来源（玩家端复用：角色卡不在本地 characterStore 里，由宿主传入云端拉取的卡）。
   * undefined = 沿用 characterStore 读取（DM 端行为不变）；null = 显式视为无角色卡。
   */
  characterOverride?: Character | null;
  /** 沙盘墙体格（"col,row" 列表）：视线遮挡几何提示（掩护裁定辅助） */
  paintedCells?: string[];
  /** 沙盘环境光照档位（视野系统：黑暗攻防优劣势判定） */
  ambientLight?: 'bright' | 'dim' | 'darkness';
  /** 沙盘光照格桶（视野系统：光照区域覆盖） */
  lightCells?: { bright: string[]; dim: string[]; darkness: string[] };
  /** 沙盘地形区域（着火区域提供照明：自身及周围 20 尺明亮、再 20 尺微光） */
  zones?: BattlegroundZone[];
  /** 多重攻击序列锁定：本步只展示该攻击（宿主已按配方解析为精确攻击名）；未匹配步不传 = 自选攻击 */
  lockedAttackName?: string;
  /** 多重攻击序列步骤徽标（弹窗标题旁）：「多重攻击 第2/3击 · 爪击」 */
  multiattackStepLabel?: string;
  /** 攻击者当前可用附赠动作数（双武器战斗副手攻击条目需要；缺省按 1 兜底） */
  bonusActionsAvailable?: number;
  /** 攻击者当前可用主动作数（仅用于非阻断提示：0 时常规攻击需 DM 裁定，副手攻击仍可用） */
  actionsAvailable?: number;
  /**
   * 精准攻击（P2）：提供时启用「消耗卓越骰加攻击检定」控件。
   * available 为当前剩余池量（宿主按战斗投影/角色卡推导）；onUse 在攻击结果确认时调用，
   * 返回 false 表示资源不足或扣减失败（弹窗中止提交）。sides 由弹窗按角色等级派生。
   */
  precision?: {
    poolKey: string;
    cost: number;
    available: number;
    onUse: (dieValue: number) => boolean;
  };
  /**
   * 突刺攻击（P4）：近战武器攻击时提供「触及 +N 尺」开关（声明效果，卓越骰在命中 rider 时消耗）。
   */
  reachBonus?: number;
}

// 射程等级：用于判断投掷武器的标签
type RangeTier = 'melee' | 'normal' | 'max' | 'outOfRange';

type Stage = 'attacks' | 'roll';

export default function CombatAttackModal({ attacker, target, onClose, attackerPos, targetPos, onConfirmHit, onAttackMiss, combatInventory, targetCharacter, targetCombatInventory, loadedWeapons, onLoadedChange, loadingAttackedThisRound, combatMode, playbackTurnActive, recordId, currentRound, combatantPositions, reactionMode, reactionSpent, characterOverride, paintedCells, ambientLight, lightCells, zones, lockedAttackName, multiattackStepLabel, bonusActionsAvailable, actionsAvailable, precision, reachBonus }: Props) {
  // 掩护单次覆盖：'' = 跟随参战者标注；'none' = 本弹窗覆盖为无掩护；其余为临时等级（写回在参战者面板）
  const [coverOverride, setCoverOverride] = useState<'' | 'none' | CoverTier>('');
  const effectiveCover: CoverTier | null = coverOverride === '' ? (target?.coverTier ?? null) : coverOverride === 'none' ? null : coverOverride;
  const coverForCalc = coverOverride === '' ? undefined : effectiveCover;
  // 目标 AC：PC 角色传入战斗背包时重算（被移除的护甲/盾牌不加值）；掩护等级并入（弹窗可单次覆盖）
  const effectiveTargetAc = computeCombatantAc(target, targetCharacter ?? null, targetCombatInventory ?? null, coverForCalc);
  // 几何提示：攻击线被沙盘墙体遮挡时建议 DM 考虑掩护等级
  const coverHint = suggestCoverHint({ paintedCells }, attackerPos, targetPos);
  const [stage, setStage] = useState<Stage>('attacks');
  const [selectedAttack, setSelectedAttack] = useState<Attack | NpcAttack | null>(null);
  // d20 投掷值：普通模式长度 1，优/劣势模式长度 2
  const [d20Values, setD20Values] = useState<string[]>(['']);
  const [rollResult, setRollResult] = useState<{ d20: number; bonus: number; modifierTotal?: number; total: number; isNatural1: boolean; isNatural20: boolean; hit: boolean; disadvantage: boolean } | null>(null);
  // 手动决定的检定模式（与自动检测的优劣势合并；优势/劣势互斥）
  const [manualMode, setManualMode] = useState<'none' | 'advantage' | 'disadvantage'>('none');
  // 投掷武器的使用方式：近战 / 投掷（选择攻击方式后确定）
  const [usageMode, setUsageMode] = useState<UsageMode | null>(null);
  // 当前展开使用方式选择的攻击索引（投掷武器专用）
  const [expandedThrownIdx, setExpandedThrownIdx] = useState<number | null>(null);
  // 自然 20 触发时被锁定的骰子索引（另一个空未填则锁定只读）
  const [lockedDice, setLockedDice] = useState<Set<number>>(new Set());
  // 精准攻击：是否消耗卓越骰 + 线下骰值（sides 由角色等级派生）
  const [precisionOn, setPrecisionOn] = useState(false);
  const [precisionDie, setPrecisionDie] = useState('');
  // 突刺攻击：本次攻击触及 +N 尺（仅近战武器攻击有意义）
  const [reachOn, setReachOn] = useState(false);
  // 多用武器：是否双手握持（影响伤害骰）
  const [isTwoHandedWield, setIsTwoHandedWield] = useState(false);
  // 检定奖惩：玩家启用的可选条目（sourceKey 集合）+ 各条目已掷骰值
  const [enabledModifierKeys, setEnabledModifierKeys] = useState<Set<string>>(new Set());
  const [modifierRolledValues, setModifierRolledValues] = useState<Record<string, string[]>>({});
  // 手部装备区改动后强刷（character memo 只依赖 characterId，store 写入新引用不会自动重算）
  const [handRefreshKey, setHandRefreshKey] = useState(0);
  // 「装备」选择器：正在为哪只手挑选物品（null = 关闭）
  const [pickingHand, setPickingHand] = useState<'left' | 'right' | null>(null);

  // 获取 PC 的角色卡数据（NPC 无 character）；玩家端由宿主传入 characterOverride 覆盖本地 store 读取
  const character = useMemo(() => {
    if (characterOverride !== undefined) return characterOverride;
    if (attacker.characterId) return characterStore.get(attacker.characterId);
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attacker.characterId, handRefreshKey, characterOverride]);

  // 攻击者体型（重型武器劣势判定）：PC 读角色卡，NPC 读模板
  const attackerSize = useMemo(() => {
    if (character?.size) return character.size;
    if (attacker.templateId) {
      const tpl = npcTemplateStore.getAll().find(t => t.templateId === attacker.templateId);
      if (tpl?.size) return tpl.size;
    }
    return undefined;
  }, [character, attacker.templateId]);

  // PC 手持装备：战斗层手持（参战者上，进战时从角色卡备战槽初始化）；仅从战斗背包查找，物品被消耗后自然为 null
  const heldLeftId = combatStore.getCombatantHandSlot(attacker, 'left').equipmentId;
  const heldRightId = combatStore.getCombatantHandSlot(attacker, 'right').equipmentId;
  const heldLeftItem = heldLeftId
    ? (combatInventory
      ? combatInventory.find(e => (e.childId || e.id) === heldLeftId) ?? null
      : character?.equipment.find(e => (e.childId || e.id) === heldLeftId) ?? null)
    : null;
  const heldRightItem = heldRightId
    ? (combatInventory
      ? combatInventory.find(e => (e.childId || e.id) === heldRightId) ?? null
      : character?.equipment.find(e => (e.childId || e.id) === heldRightId) ?? null)
    : null;
  // 可用性：物品不存在于战斗背包时视为不可用（state/双手检查在参战者手持槽上）
  const leftUsable = heldLeftItem ? combatStore.isCombatantWeaponUsable(attacker, 'left', combatInventory) : false;
  const rightUsable = heldRightItem ? combatStore.isCombatantWeaponUsable(attacker, 'right', combatInventory) : false;

  // 手部装备操作：战斗层手持读写（与 CombatantInfoPanel 手部区同源 API）
  const handleHandUnhold = (hand: 'left' | 'right') => {
    if (!recordId) return;
    combatStore.unsetCombatantHand(recordId, attacker.id, hand);
  };
  const handleHandSwap = () => {
    if (!recordId) return;
    const left = combatStore.getCombatantHandSlot(attacker, 'left');
    const right = combatStore.getCombatantHandSlot(attacker, 'right');
    combatStore.setCombatantHandSlot(recordId, attacker.id, 'left', right);
    combatStore.setCombatantHandSlot(recordId, attacker.id, 'right', left);
  };
  const handleHandEquip = (item: Equipment, hand: 'left' | 'right') => {
    if (!recordId) return;
    // 悬空引用清理：目标手引用的物品已不在战斗背包时先清空，避免换手报「手不可用」
    const rawSlot = combatStore.getCombatantHandSlot(attacker, hand);
    const rawId = rawSlot?.equipmentId ?? null;
    const stillExists = rawId
      ? (combatInventory
        ? combatInventory.some(e => (e.childId || e.id) === rawId)
        : (character?.equipment.some(e => (e.childId || e.id) === rawId) ?? false))
      : false;
    if (rawId && !stillExists) combatStore.unsetCombatantHand(recordId, attacker.id, hand);
    const result = combatStore.setCombatantHand(recordId, attacker.id, (item.childId || item.id)!, hand, combatInventory);
    if (!result.success) { alert(result.message); return; }
    setPickingHand(null);
    setHandRefreshKey(k => k + 1);
  };

  // 双击不可用攻击 → 自动调整手持为该攻击的适用状态（相关物品存在于背包时）
  const autoAdjustHandsForAttack = (attack: Attack | NpcAttack) => {
    if (!character || !recordId) return;
    const inv = combatInventory ?? character.equipment;
    const match = inv.find(e => e.name === attack.name && (e.childId || e.id));
    if (!match) {
      alert(`背包中没有「${attack.name}」`);
      return;
    }
    const slotId = (match.childId || match.id)!;
    const twoHanded = attack.properties?.includes('双手') ?? false;
    const leftSlot = combatStore.getCombatantHandSlot(attacker, 'left');
    const rightSlot = combatStore.getCombatantHandSlot(attacker, 'right');
    if (twoHanded) {
      // 双手武器：清空两手后同一物品握双手
      combatStore.unsetCombatantHand(recordId, attacker.id, 'both');
      combatStore.setCombatantHand(recordId, attacker.id, slotId, 'left', combatInventory);
      combatStore.setCombatantHand(recordId, attacker.id, slotId, 'right', combatInventory);
    } else {
      // 单手武器：优先空手（右 → 左），两手全满替换右手（主手习惯）
      const rightEmpty = !rightSlot.equipmentId;
      const leftEmpty = !leftSlot.equipmentId;
      const hand: 'left' | 'right' = rightEmpty ? 'right' : leftEmpty ? 'left' : 'right';
      if (hand === 'right' && !rightEmpty) combatStore.unsetCombatantHand(recordId, attacker.id, 'right');
      combatStore.setCombatantHand(recordId, attacker.id, slotId, hand, combatInventory);
      // 弹药武器：另一手无对应弹药（且非空手）时，放弹药或腾空以满足装填前置
      if (isAmmoWeapon(attack)) {
        const other: 'left' | 'right' = hand === 'left' ? 'right' : 'left';
        const otherSlot = combatStore.getCombatantHandSlot(attacker, other);
        const ammoNames = getAmmoNames(attack);
        const otherIsAmmo = otherSlot.equipmentId
          ? inv.some(e => (e.childId || e.id) === otherSlot.equipmentId && ammoNames.includes(e.name))
          : true;
        if (!otherIsAmmo) {
          const ammo = inv.find(e => ammoNames.includes(e.name) && (e.childId || e.id));
          if (ammo) combatStore.setCombatantHand(recordId, attacker.id, (ammo.childId || ammo.id)!, other, combatInventory);
          else combatStore.unsetCombatantHand(recordId, attacker.id, other);
        }
      }
    }
    setHandRefreshKey(k => k + 1);
  };

  // 攻击列表：角色卡有条目用角色卡，否则回落参战者自带攻击（试验场影子卡 attacks 为空数组，武器条目在参战者上）
  // 双武器战斗：两手各持合格近战武器且有附赠动作时，追加副手攻击候选条目（左右各一，临时合成不入卡）
  const attacks: (Attack | NpcAttack)[] = useMemo(() => {
    const base = character?.attacks && character.attacks.length > 0 ? character.attacks : attacker.attacks || [];
    if (reactionMode) return base;
    const offhand = buildOffhandAttackCandidates(heldLeftItem, heldRightItem, character, {
      bonusActionsAvailable: typeof bonusActionsAvailable === 'number' ? bonusActionsAvailable : 1,
    });
    return offhand.length > 0 ? [...base, ...offhand] : base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character, attacker.attacks, reactionMode, heldLeftId, heldRightId, bonusActionsAvailable, combatInventory]);

  // ========= 射程判定辅助函数（复用 CombatantInfoPanel 的逻辑） =========
  // usageMode: 投掷武器的使用方式（近战/投掷）；纯远程或纯近战武器忽略此参数
  type UsageMode = 'melee' | 'thrown';
  const isRangedWeapon = (attack: Attack | NpcAttack): boolean => {
    // 怪物图鉴口径：提取器对近战也恒填 normalRange/maxRange，「normalRange>0 即远程」失效；
    // range 前缀「触及/射程」是解析链权威近远程标记（与 advantageRules/reactionRules 副本同步维护）
    if (attack.range?.startsWith('触及')) return false;
    if (attack.subtype) {
      if (attack.subtype.includes('远程') || attack.subtype.includes('弹药')) return true;
    }
    if (attack.normalRange !== undefined && attack.normalRange > 0) return true;
    if (attack.maxRange !== undefined && attack.maxRange > 0) return true;
    return false;
  };

  const isThrownWeapon = (attack: Attack | NpcAttack): boolean => {
    // 弹药属性与投掷属性互斥：有弹药属性的武器不显示投掷使用方式
    if (attack.properties && attack.properties.some(p => p.includes('弹药'))) return false;
    if (attack.subtype && attack.subtype.includes('弹药')) return false;
    if (attack.subtype && attack.subtype.includes('投掷')) return true;
    if (attack.properties) {
      return attack.properties.some(p => p.includes('投掷'));
    }
    return false;
  };

  // 多用武器：有"多用"属性且有 twoHandedDamage 字段
  const isVersatileWeapon = (attack: Attack | NpcAttack): boolean => {
    if (!attack.properties) return false;
    return attack.properties.some(p => p.includes('多用')) && !!attack.twoHandedDamage;
  };

  // 检测 PC 当前是否双手握持多用武器
  const isWieldingTwoHanded = (attack: Attack | NpcAttack): boolean => {
    if (!character) return false;
    if (!isVersatileWeapon(attack)) return false;
    const leftMatch = heldLeftItem && heldLeftItem.name === attack.name;
    const rightMatch = heldRightItem && heldRightItem.name === attack.name;
    return !!(leftMatch && rightMatch);
  };

  // ========= 弹药属性武器 =========
  /** 攻击是否为弹药属性武器 */
  const isAmmoWeapon = (attack: Attack | NpcAttack): boolean => {
    if (!hasAmmoProperty(attack)) return false;
    // 弹药属性与投掷属性互斥
    if (attack.properties?.some(p => p.includes('投掷'))) return false;
    if (attack.subtype && attack.subtype.includes('投掷')) return false;
    return true;
  };

  /** 在战斗背包中查找弹药装备及其当前数量（优先返回还有存量的那一叠） */
  const findAmmoInInventory = (attack: Attack | NpcAttack): { equipment: Equipment; childId: string; currentQty: number } | null => {
    if (!combatInventory || combatInventory.length === 0) return null;
    const ammoNames = getAmmoNames(attack);
    if (ammoNames.length === 0) return null;
    let emptied: { equipment: Equipment; childId: string; currentQty: number } | null = null;
    for (const eq of combatInventory) {
      if (!matchesAmmoName(eq.name, ammoNames)) continue;
      const cid = eq.childId || eq.id || '';
      if (!cid) continue;
      const found = { equipment: eq, childId: cid, currentQty: eq.quantity || 1 };
      if (found.currentQty > 0) return found;
      emptied ??= found;
    }
    return emptied;
  };

  // ========= 装填属性武器 =========
  /** 攻击是否为装填属性武器（必须有"装填"属性且同时为弹药属性） */
  const isLoadingWeapon = (attack: Attack | NpcAttack): boolean => {
    if (!attack.properties) return false;
    // 装填必须与弹药属性搭配
    if (!attack.properties.some(p => p.includes('装填'))) return false;
    if (!attack.properties.some(p => p.includes('弹药'))) return false;
    return true;
  };

  /** 获取装填武器的装填状态 key */
  const getLoadedKey = (attack: Attack | NpcAttack): string => `${attacker.id}:${attack.name}`;

  /** 获取装填武器的当前装填状态 */
  const getWeaponLoaded = (attack: Attack | NpcAttack): boolean => {
    if (!isLoadingWeapon(attack)) return false;
    const key = getLoadedKey(attack);
    // attack.loaded 为 true 表示已装填（持久化值）
    // loadedWeapons 覆盖（战斗期间动态变更）
    if (loadedWeapons && key in loadedWeapons) return loadedWeapons[key]!;
    return attack.loaded ?? false;
  };

  /** 检测另一只手是否满足未装填装填武器的装填条件：
   *  1) 另一手空；2) 另一手是对应弹药；3) 另一手是武器自身（与双手规则兼容） */
  const isOtherHandReady = (attack: Attack | NpcAttack): boolean => {
    if (!character) return false;
    const leftMatch = heldLeftItem && heldLeftItem.name === attack.name;
    const rightMatch = heldRightItem && heldRightItem.name === attack.name;
    let otherItem: Equipment | null = null;
    if (leftMatch) {
      otherItem = heldRightItem ?? null;
    } else if (rightMatch) {
      otherItem = heldLeftItem ?? null;
    } else {
      return false;
    }
    if (!otherItem || !otherItem.name) return true; // 另一只手为空
    // 另一只手持有同一把武器（双手+装填兼容）
    if (otherItem.name === attack.name) return true;
    // 另一只手持有对应弹药
    const ammoNames = getAmmoNames(attack);
    return ammoNames.length > 0 && ammoNames.includes(otherItem.name);
  };

  // 投掷武器在选定使用方式下的射程段列表
  const getRangeInfo = (attack: Attack | NpcAttack, usageMode?: UsageMode): { label: string; value: string; feet: number }[] => {
    const ranges: { label: string; value: string; feet: number }[] = [];
    const meleeRange = attack.range;
    const hasNormal = attack.normalRange !== undefined && attack.normalRange > 0;
    const hasMax = attack.maxRange !== undefined && attack.maxRange > 0;
    const isRanged = isRangedWeapon(attack);
    const isThrown = isThrownWeapon(attack);

    // 近战射程段：纯近战 / 投掷武器选近战模式 / 投掷武器未指定模式（卡片预览用）
    if (meleeRange && !meleeRange.startsWith('-') && (!isRanged || isThrown)) {
      const meleeMatch = meleeRange.match(/(\d+)/);
      const meleeFeet = meleeMatch ? parseInt(meleeMatch[1], 10) : 5;
      ranges.push({ label: '近战', value: meleeRange, feet: meleeFeet });
    }
    // 投掷射程段：纯远程 / 投掷武器选投掷模式 / 投掷武器未指定模式
    if (hasNormal && (isRanged && !isThrown || (isThrown && (usageMode === undefined || usageMode === 'thrown')))) {
      ranges.push({ label: '常规', value: `${attack.normalRange}尺`, feet: attack.normalRange });
    }
    if (hasMax && (isRanged && !isThrown || (isThrown && (usageMode === undefined || usageMode === 'thrown')))) {
      ranges.push({ label: '最大', value: `${attack.maxRange}尺`, feet: attack.maxRange });
    }
    return ranges;
  };

  // 攻击者到目标的切比雪夫距离（格数）；未放置则视为零距离
  const distanceCells = useMemo(() => {
    if (!attackerPos || !targetPos) return 0;
    return Math.max(Math.abs(attackerPos.col - targetPos.col), Math.abs(attackerPos.row - targetPos.row));
  }, [attackerPos, targetPos]);

  // 目标处于 5 尺内且带「受击自动暴击」条件（麻痹/昏迷）时，命中即视为致命一击
  const autoCrit = useMemo(() => {
    if (!attackerPos || !targetPos || distanceCells > 1) return false;
    const closure = globalStatusManager.getActiveConditionClosure(target.id, 'combat');
    return deriveAttackFlags(closure).autoCritWithin5ft;
  }, [attackerPos, targetPos, distanceCells, target.id]);

  // 获取某攻击下目标所处的射程等级
  const getRangeTier = (attack: Attack | NpcAttack, usageMode?: UsageMode): RangeTier => {
    const ranges = getRangeInfo(attack, usageMode);
    if (ranges.length === 0) return 'outOfRange';
    const distanceFeet = distanceCells * 5;

    // 检查是否在近战射程（突刺攻击开关可延长触及）
    const melee = ranges.find(r => r.label === '近战');
    const reachFeet = reachOn && reachBonus ? reachBonus : 0;
    if (melee && distanceFeet <= melee.feet + reachFeet) return 'melee';

    // 若在常规射程内（近战范围外）
    const normal = ranges.find(r => r.label === '常规');
    if (normal && distanceFeet <= normal.feet) return 'normal';

    // 若在最大射程内（常规射程外）
    const max = ranges.find(r => r.label === '最大');
    if (max && distanceFeet <= max.feet) return 'max';

    return 'outOfRange';
  };

  // 判断攻击是否可用 + 不可用原因
  const getAttackStatus = (attack: Attack | NpcAttack, usageMode?: UsageMode): { usable: boolean; reason?: string } => {
    // 全身掩护：目标无法被直接瞄准（含法术攻击外的所有武器攻击），阻断在可用性层
    if (effectiveCover === 'total') return { usable: false, reason: '目标处于全身掩护，无法直接瞄准' };
    if (character) {
      // 副手攻击条目名带「副手攻击（…）」前缀，手持匹配用内层武器名
      const matchName = (attack as Attack).offhand
        ? attack.name.replace(/^副手攻击（(.+)）$/, '$1')
        : attack.name;
      const leftMatch = heldLeftItem && heldLeftItem.name === matchName;
      const rightMatch = heldRightItem && heldRightItem.name === matchName;
      // 徒手打击无需武器（任何生物默认可用）
      const isHeld = leftMatch || rightMatch || attack.name === '徒手击打';

      if (!isHeld) return { usable: false, reason: '未手持' };

      const ammoWeapon = isAmmoWeapon(attack);

      // 弹药属性武器：先检查战斗背包中弹药数量（资源缺失比握持问题更值得优先提示）
      if (ammoWeapon) {
        const ammoNames = getAmmoNames(attack);
        const ammo = findAmmoInInventory(attack);
        if (!ammo) {
          const hint = ammoNames[0] ? `（背包中需要「${ammoNames[0]}」）` : '';
          return { usable: false, reason: `无弹药${hint}` };
        }
        if (ammo.currentQty <= 0) return { usable: false, reason: `弹药已耗尽（「${ammo.equipment.name}」）` };
      }

      // 双手武器检查（双手+装填并存时，双手优先于装填：另一手必须为同一把武器）
      // 弹药武器另允许「一手持弓 + 另一手持对应弹药」的常见摆法
      const isTwoHanded = attack.properties?.includes('双手');
      if (isTwoHanded) {
        const bothHands = leftMatch && rightMatch;
        const otherItem = leftMatch ? heldRightItem : rightMatch ? heldLeftItem : null;
        if (!isTwoHandedGripOk(attack, bothHands, otherItem?.name ?? null)) {
          const hint = ammoWeapon ? '或对应弹药' : '';
          return { usable: false, reason: `未双手握持（另一手需持同一把武器${hint}）` };
        }
      }

      const handUsable = (leftMatch && leftUsable) || (rightMatch && rightUsable);
      // 装填武器跳过 handUsable 检查（装备层面的双手判定会被 isWeaponUsable 拦截）；徒手无装备同样跳过
      if (!handUsable && !isLoadingWeapon(attack) && attack.name !== '徒手击打') {
        return { usable: false, reason: '手部不可用' };
      }

      // 装填属性武器：检查装填状态和另一只手
      if (isLoadingWeapon(attack)) {
        // 有效放映回合中：每回合只能用装填武器攻击一次，优先级高于额外动作
        // 暂停放映下 playbackTurnActive=false，不应用本回合限制
        const turnActive = playbackTurnActive ?? (combatMode === 'playback');
        if (turnActive && loadingAttackedThisRound?.[attacker.id]) {
          return { usable: false, reason: '本回合已用过装填武器攻击' };
        }
        const loaded = getWeaponLoaded(attack);
        if (!loaded) {
          // 未装填：需要另一只手为空或持有对应弹药，且弹药 > 0
          if (!isOtherHandReady(attack)) {
            return { usable: false, reason: '需空出一只手装填' };
          }
          const ammo = findAmmoInInventory(attack);
          if (!ammo || ammo.currentQty <= 0) {
            return { usable: false, reason: '弹药已耗尽' };
          }
        }
      }
    }

    // 射程检查：仅当攻击者与目标都已放置在沙盘上时才判定
    if (attackerPos && targetPos) {
      const tier = getRangeTier(attack, usageMode);
      if (tier === 'outOfRange') return { usable: false, reason: '不在射程内' };
    }

    return { usable: true };
  };

  // 解析攻击加值：attackBonus 字符串只存基础值（不含魔法加值），
  // PC 的魔法加值从战斗背包按武器名匹配叠加（NPC 武器录入时魔法加值直接写进字符串）
  const getAttackBonus = (attack: Attack | NpcAttack): number => {
    const base = parseInt(attack.attackBonus || '0', 10);
    const magic = combatInventory?.find(e => e.name === attack.name)?.magicBonus ?? 0;
    // 武器增益状态（魔化武器/元素武器等）：攻击检定加值
    const buff = getWeaponAttackBonus(
      attacker.id,
      resolveWeaponBuffAttackType(attack, isRangedWeapon(attack)),
      getCombatRoundCtx(recordId),
    );
    const bonus = (isNaN(base) ? 0 : base) + magic + buff;
    return bonus;
  };

  // 精准攻击面数（按角色等级派生）；无角色卡返回 null = 控件不显示
  const precisionSides = character ? superiorityDie(character).sides : null;
  // 已启用的卓越骰加值（线性输入校验：1..sides）；未启用或非法返回 0
  const precisionBonus = (() => {
    if (!precision || !precisionOn || precisionSides == null) return 0;
    const n = parseInt(precisionDie, 10);
    return !isNaN(n) && n >= 1 && n <= precisionSides ? n : 0;
  })();
  const precisionReady = !!precision && precision.available >= precision.cost && precisionSides != null;

  // ========= 优势 / 劣势 检测（接入 advantageRules 引擎） =========
  // 构造优劣势上下文（供引擎检测）
  const buildAdvantageContext = (attack: Attack | NpcAttack, usageMode?: UsageMode): AdvantageContext => {
    const thrown = isThrownWeapon(attack);
    const rangedOnly = isRangedWeapon(attack) && !thrown;
    const treatAsRanged = rangedOnly || (thrown && usageMode === 'thrown');
    const scene: CheckScene = thrown && usageMode === 'thrown'
      ? 'attack_thrown'
      : treatAsRanged ? 'attack_ranged' : 'attack_melee';
    return {
      scene,
      currentRound,
      attacker,
      target,
      attackerCharacter: character,
      attackerSize,
      attack,
      usageMode,
      attackerPos: attackerPos ?? null,
      targetPos: targetPos ?? null,
      distanceCells,
      combatantPositions,
      roster: combatStore.get(recordId)?.combatants ?? null,
      battleground: { ambientLight, lightCells, zones },
      recordId,
      roundCtx: getCombatRoundCtx(recordId),
    };
  };

  // 计算最终检定模式（手动优先 > 自动检测，优劣势互斥抵消）
  const computeRollMode = (attack: Attack | NpcAttack, usageMode?: UsageMode): 'none' | 'advantage' | 'disadvantage' => {
    const ctx = buildAdvantageContext(attack, usageMode);
    const auto = detectAdvantage(ctx);
    return resolveRollMode(manualMode, auto).mode;
  };

  // 获取当前模式下的原因列表
  const getRollModeReasons = (attack: Attack | NpcAttack, mode: 'none' | 'advantage' | 'disadvantage', usageMode?: UsageMode): AdvantageReason[] => {
    if (mode === 'none') return [];
    const ctx = buildAdvantageContext(attack, usageMode);
    const auto = detectAdvantage(ctx);
    return resolveRollMode(manualMode, auto).reasons;
  };

  // 获取待消费的 pending 标记 ID（检定确认后消费）
  const getPendingIds = (attack: Attack | NpcAttack, usageMode?: UsageMode): string[] => {
    const ctx = buildAdvantageContext(attack, usageMode);
    const auto = detectAdvantage(ctx);
    return getMatchedPendingSourceIds(auto);
  };

  // ========= 检定奖惩检测（接入 checkModifierRules 引擎） =========
  // 与优劣势并行：优劣势决定掷几个 d20，奖惩在最终 d20 上加减骰值。
  const buildModifierContext = (attack: Attack | NpcAttack, usageMode?: UsageMode): CheckModifierContext => {
    const advCtx = buildAdvantageContext(attack, usageMode);
    return {
      scene: advCtx.scene,
      combatant: attacker,
      currentRound,
      recordId,
      roundCtx: getCombatRoundCtx(recordId),
      enabledSourceKeys: enabledModifierKeys,
    };
  };

  const getModifierResult = (attack: Attack | NpcAttack, usageMode?: UsageMode) => {
    return detectCheckModifiers(buildModifierContext(attack, usageMode));
  };

  // 本次奖惩合计（仅启用项；未填骰值的用期望值近似，用于预览）
  const getModifierPreviewTotal = (attack: Attack | NpcAttack, usageMode?: UsageMode): number => {
    const result = getModifierResult(attack, usageMode);
    return computeModifierTotal(result).total;
  };

  // 为投掷武器选择默认使用方式：
  // 优先无劣势 > 优势 > 劣势最少；打平则近战在上
  const pickDefaultUsageMode = (attack: Attack | NpcAttack): UsageMode => {
    const meleeMode = computeRollMode(attack, 'melee');
    const thrownMode = computeRollMode(attack, 'thrown');
    const meleeBad = meleeMode === 'disadvantage';
    const thrownBad = thrownMode === 'disadvantage';
    const meleeGood = meleeMode === 'advantage';
    const thrownGood = thrownMode === 'advantage';
    // 任一可用性为不可用也参与比较（不在射程内的模式劣后）
    const meleeUsable = getAttackStatus(attack, 'melee').usable;
    const thrownUsable = getAttackStatus(attack, 'thrown').usable;
    if (meleeUsable && !thrownUsable) return 'melee';
    if (thrownUsable && !meleeUsable) return 'thrown';
    if (!meleeUsable && !thrownUsable) return 'melee'; // 都不可用，默认近战展示
    // 两者都可用，比较优劣势
    if (!meleeBad && thrownBad) return 'melee';
    if (meleeBad && !thrownBad) return 'thrown';
    if (meleeGood && !thrownGood) return 'melee';
    if (thrownGood && !meleeGood) return 'thrown';
    return 'melee'; // 打平：近战在上
  };

  // 可用攻击置顶
  const sortedAttacks = useMemo(() => {
    const list = lockedAttackName ? attacks.filter(a => a.name === lockedAttackName) : attacks;
    return [...list].sort((a, b) => {
      const sa = getAttackStatus(a).usable ? 0 : 1;
      const sb = getAttackStatus(b).usable ? 0 : 1;
      return sa - sb;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attacks, character, heldLeftItem, heldRightItem, attackerPos, targetPos]);

  // 应用骰子值变化：优势/劣势下任一骰为自然 20 时直接命中，另一个空锁定只读
  // 适用于手动输入与摇骰两条路径
  const applyDiceValues = (newValues: string[]) => {
    setD20Values(newValues);
    if (!selectedAttack) {
      setRollResult(null);
      setLockedDice(new Set());
      return;
    }
    const mode = computeRollMode(selectedAttack, usageMode ?? undefined);
    if (mode !== 'none') {
      // 任一骰为自然 20：无论另一骰是否填完或是否为自然 1，均直接命中
      const idx20 = newValues.findIndex(v => {
        const n = parseInt(v, 10);
        return !isNaN(n) && n === 20;
      });
      if (idx20 !== -1) {
        const otherIdx = idx20 === 0 ? 1 : 0;
        const otherVal = newValues[otherIdx];
        const otherEmpty = otherVal === '' || otherVal === undefined;
        // 另一个空未填则锁定只读
        setLockedDice(otherEmpty ? new Set([otherIdx]) : new Set());
        const bonus = getAttackBonus(selectedAttack);
        setRollResult({
          d20: 20,
          bonus,
          total: 20 + bonus,
          isNatural1: false,
          isNatural20: true,
          hit: true,
          disadvantage: mode === 'disadvantage',
        });
        return;
      }
    }
    setLockedDice(new Set());
    setRollResult(null);
  };

  // 骰子摇数：普通模式摇 1 个，优/劣势模式摇 2 个
  const handleRollDice = (mode: 'none' | 'advantage' | 'disadvantage') => {
    const count = mode === 'none' ? 1 : 2;
    const result = rollDice({ sides: 20, count, mode: 'independent' });
    applyDiceValues(result.values.map(String));
  };

  // 确定检定 —— 不切换阶段，结果在下方原位弹出
  const handleConfirmRoll = () => {
    if (!selectedAttack) return;
    const mode = computeRollMode(selectedAttack, usageMode ?? undefined);
    // 普通模式需要 1 个值，优/劣势需要 2 个值都填充
    const parsed = d20Values.map(v => parseInt(v, 10));
    const allValid = parsed.every(n => !isNaN(n) && n >= 1 && n <= 20);
    if (!allValid) return;
    if (mode !== 'none' && parsed.length < 2) return;

    const bonus = getAttackBonus(selectedAttack);
    // 检定奖惩：取已启用条目 + 本面板骰值输入结算（自然 20/1 仍优先判定命中语义）
    const modResult = getModifierResult(selectedAttack, usageMode ?? undefined);
    const rolledByKey: Record<string, number[]> = {};
    for (const hit of modResult.hits) {
      if (!hit.enabled) continue;
      const raw = modifierRolledValues[hit.sourceKey];
      if (Array.isArray(raw) && raw.length === hit.dice.count) {
        rolledByKey[hit.sourceKey] = raw.map(v => parseInt(v, 10)).filter(n => !isNaN(n));
      }
    }
    const modifierTotal = computeModifierTotal(modResult, rolledByKey).total;
    // 优势/劣势下任一骰为自然 20：直接命中（优先于自然 1 与取高/低规则）
    const hasNatural20 = mode !== 'none' && parsed.some(n => n === 20);
    let d20: number;
    let isNatural1: boolean;
    let isNatural20: boolean;
    let hit: boolean;
    if (hasNatural20) {
      d20 = 20;
      isNatural1 = false;
      isNatural20 = true;
      hit = true;
    } else {
      // 取较高（优势）/ 较低（劣势）/ 唯一（普通）
      d20 = mode === 'advantage' ? Math.max(...parsed) : mode === 'disadvantage' ? Math.min(...parsed) : parsed[0];
      isNatural1 = d20 === 1;
      isNatural20 = d20 === 20;
      hit = isNatural20 ? true : isNatural1 ? false : d20 + bonus + modifierTotal >= effectiveTargetAc;
    }
    const total = d20 + bonus + modifierTotal;
    setRollResult({ d20, bonus, modifierTotal, total, isNatural1, isNatural20, hit, disadvantage: mode === 'disadvantage' });
  };

  // 确认结果
  const handleConfirmResult = () => {
    if (!rollResult || !selectedAttack) return;
    // 精准攻击：确认时即时结算（支持掷骰后开启），把卓越骰骰值并入攻击总值
    const precisionUsed = precisionOn ? precisionBonus : 0;
    if (precisionOn) {
      if (precisionBonus <= 0) {
        alert(`请输入有效的卓越骰骰值（1-${precisionSides ?? 8}）`);
        return;
      }
      if (!precision) return;
      const ok = precision.onUse(precisionBonus);
      if (!ok) {
        alert('卓越骰不足，无法使用精准攻击');
        return;
      }
    }
    // 以 d20 + 攻击加值 + 奖惩 + 精准 重算最终值与命中（自然 1/20 优先）
    const effBonus = rollResult.bonus + (rollResult.modifierTotal ?? 0) + precisionUsed;
    const effTotal = rollResult.d20 + effBonus;
    const effHit = rollResult.isNatural20 ? true : rollResult.isNatural1 ? false : effTotal >= effectiveTargetAc;
    const d20RolledNums = d20Values.map(v => parseInt(v, 10)).filter(n => !isNaN(n));
    // 弹药属性武器：计算弹药消耗信息（无论命中/未命中都消耗）
    const ammoInfo = isAmmoWeapon(selectedAttack)
      ? (() => {
          const ammo = findAmmoInInventory(selectedAttack);
          return ammo ? { ammoChildId: ammo.childId, ammoName: ammo.equipment.name } : undefined;
        })()
      : undefined;
    const infoBase = {
      d20Rolled: d20RolledNums.length > 0 ? d20RolledNums : [rollResult.d20],
      d20Final: rollResult.d20,
      bonus: effBonus,
      total: effTotal,
      modifierTotal: rollResult.modifierTotal,
      isNatural1: rollResult.isNatural1,
      usageMode: usageMode ?? undefined,
      isTwoHandedWield: isVersatileWeapon(selectedAttack) ? isTwoHandedWield : undefined,
      ammoConsumed: ammoInfo,
      isAutoCrit: autoCrit,
    };

    // 装填属性武器：射击后变为未装填（已装填/未装填都执行此操作）
    if (isLoadingWeapon(selectedAttack) && onLoadedChange) {
      const key = getLoadedKey(selectedAttack);
      onLoadedChange(key, false);
    }

    // 消费本次检定命中的 pending 标记（无论命中/未命中，检定已完成）
    if (recordId) {
      const pendingIds = getPendingIds(selectedAttack, usageMode ?? undefined);
      if (pendingIds.length > 0) {
        combatStore.consumePendingAdvantage(recordId, attacker.id, pendingIds);
      }
      // 消费次数型检定奖惩（状态型随状态自身过期，不在此消费）
      const modResult = getModifierResult(selectedAttack, usageMode ?? undefined);
      const { pendingIds: modPendingIds } = getAppliedModifierRefs(modResult);
      if (modPendingIds.length > 0) {
        combatStore.consumePendingCheckModifiers(recordId, attacker.id, modPendingIds);
      }
    }

    if (effHit) {
      if (onConfirmHit) {
        onConfirmHit(selectedAttack, {
          ...infoBase,
          disadvantage: rollResult.disadvantage,
          isNatural20: rollResult.isNatural20,
        });
      } else {
        onClose();
      }
    } else {
      // 未命中：调用 onAttackMiss 回传主以写入先攻表格
      if (onAttackMiss) {
        onAttackMiss({
          attackName: selectedAttack.name,
          attack: selectedAttack,
          ...infoBase,
        });
      }
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 light:bg-black/35" onClick={onClose}>
      <div
        className="dark:bg-card-dark light:bg-card-light rounded-xl shadow-2xl w-[90vw] max-w-md max-h-[80vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题栏 */}
        <div className="flex items-center justify-between px-4 py-3 border-b dark:border-border-dark light:border-border-light shrink-0">
          <div className="flex items-center gap-2">
            {stage !== 'attacks' && (
              <button
                onClick={() => {
                  setStage('attacks');
                  setRollResult(null);
                  setLockedDice(new Set());
                }}
                className="p-1 rounded hover:bg-white/10 light:hover:bg-bg-light-3"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <Swords className="w-5 h-5 text-danger" />
            <span className="font-bold dark:text-text-dark light:text-text-light">
              {stage === 'attacks' ? (reactionMode ? '借机攻击（反应）' : '攻击方式') : '攻击检定'}
            </span>
            {multiattackStepLabel && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-400">
                {multiattackStepLabel}
              </span>
            )}
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-white/10 light:hover:bg-bg-light-3">
            <X className="w-5 h-5" />
          </button>
        </div>

        {reactionMode && (
          <div className={`mb-3 px-3 py-2 rounded-lg text-xs border ${reactionSpent
            ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
            : 'bg-primary/10 text-primary border-primary/30'}`}>
            {reactionSpent
              ? `${attacker.name} 的反应已用尽（每回合 1 次），只能放弃本次机会`
              : `借机攻击：${target.name} 离开了 ${attacker.name} 的触及范围。行使将消耗 ${attacker.name} 的本回合反应，放弃则保留反应`}
          </div>
        )}

        {/* 内容区 */}
        <div className="flex-1 overflow-y-auto p-4">
          {/* 攻击者/目标信息 */}
          <div className="flex items-center justify-between mb-1 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="dark:text-text-dark-muted light:text-text-light-muted">攻击者</span>
              <span className="font-medium dark:text-text-dark light:text-text-light">{attacker.name}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="dark:text-text-dark-muted light:text-text-light-muted">目标</span>
              <span className="font-medium dark:text-text-dark light:text-text-light">{target.name}</span>
              <span className="px-1.5 py-0.5 rounded bg-danger/10 text-danger">AC {effectiveTargetAc || 0}</span>
            </div>
          </div>
          {/* 掩护：参战者标注预填，弹窗内单次覆盖（写回在参战者面板）；total 时所有攻击被阻断 */}
          <div className="flex items-center justify-between mb-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <span className="dark:text-text-dark-muted light:text-text-light-muted">掩护</span>
              <select
                value={coverOverride}
                onChange={e => setCoverOverride(e.target.value as '' | 'none' | CoverTier)}
                className="px-1 py-0.5 rounded border dark:border-border-dark light:border-border-light dark:bg-bg-dark-2 light:bg-bg-light text-[11px] dark:text-text-dark light:text-text-light"
              >
                <option value="">跟随标注{target.coverTier ? `（${COVER_LABELS[target.coverTier]}）` : '（无）'}</option>
                <option value="none">覆盖为无掩护</option>
                <option value="half">半身掩护（AC/Dex豁免 +2）</option>
                <option value="three_quarters">四分之三掩护（AC/Dex豁免 +5）</option>
                <option value="total">全身掩护（无法直接瞄准）</option>
              </select>
            </div>
            <span className={`text-[10px] ${effectiveCover ? 'text-amber-500' : 'dark:text-text-dark-muted light:text-text-light-muted'}`}>
              {effectiveCover ? COVER_LABELS[effectiveCover] : '无掩护'}
            </span>
          </div>
          {coverHint && (
            <div className="text-[10px] text-amber-500 mb-2">{coverHint}</div>
          )}

          {/* 阶段1：攻击方式列表 */}
          {stage === 'attacks' && (
            <div className="space-y-2">
              {/* 动作经济提示：入口不锁（放映模式 DM 裁定），仅提示主动作已用完；附赠动作副手攻击不受影响 */}
              {!reactionMode && typeof actionsAvailable === 'number' && actionsAvailable <= 0 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-2.5 py-1.5 text-xs text-amber-400">
                  本回合主动作已用完：常规攻击需 DM 裁定；有附赠动作时仍可选择副手攻击。
                </div>
              )}
              {/* 序列提示：锁定步（怪物配方）只能用该攻击；PC 额外攻击不锁武器（5e 每击可换武器） */}
              {multiattackStepLabel && (
                <div className="rounded-lg bg-violet-500/10 px-2.5 py-1.5 text-xs text-violet-400">
                  {lockedAttackName
                    ? `${multiattackStepLabel}——本步只能使用该攻击；结束本次攻击后可随时在面板放弃剩余击数`
                    : `${multiattackStepLabel}——本击可用任意已持有的武器攻击；可随时在面板放弃剩余击数`}
                </div>
              )}
              {/* 手部装备区：攻击流程内直接调整手持（仅 PC；换手后攻击可用性实时重算） */}
              {character && (
                <div className="rounded-lg border dark:border-border-dark light:border-border-light p-2.5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted">手部装备</span>
                    {(heldLeftItem || heldRightItem) && (
                      <button
                        onClick={handleHandSwap}
                        className="text-xs px-2 py-0.5 rounded dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10 transition-colors"
                      >
                        左右互换
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['left', 'right'] as const).map(hand => {
                      const item = hand === 'left' ? heldLeftItem : heldRightItem;
                      const usable = hand === 'left' ? leftUsable : rightUsable;
                      return (
                        <div key={hand} className={`rounded-lg border p-2 ${item && !usable ? 'border-amber-500/40' : 'dark:border-border-dark light:border-border-light'}`}>
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] dark:text-text-dark-muted light:text-text-light-muted shrink-0">
                              {hand === 'left' ? '左手' : '右手'}
                            </span>
                            {item && (
                              <span className={`text-[10px] shrink-0 ${usable ? 'text-green-500' : 'text-amber-500'}`}>
                                {usable ? '可用' : '不可用'}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-medium dark:text-text-dark light:text-text-light truncate mt-0.5" title={item?.name}>
                            {item ? item.name : '空手'}
                          </div>
                          <div className="flex items-center gap-1 mt-1.5">
                            <button
                              onClick={() => setPickingHand(pickingHand === hand ? null : hand)}
                              className={`text-[10px] px-1.5 py-0.5 rounded transition-colors ${
                                pickingHand === hand
                                  ? 'bg-primary text-white'
                                  : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10'
                              }`}
                            >
                              {pickingHand === hand ? '收起' : '装备'}
                            </button>
                            {item && (
                              <button
                                onClick={() => handleHandUnhold(hand)}
                                className="text-[10px] px-1.5 py-0.5 rounded dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-red-500/10 transition-colors"
                              >
                                卸下
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {/* 物品选择列表：战斗背包（同一物品可再选入另一手实现双手握持；
                      已穿戴的盔甲/服装由 holdItem 拦截并提示） */}
                  {pickingHand && (() => {
                    const list = combatInventory ?? character.equipment;
                    // 仅排除已在目标手的物品（点了也只会返回「已在手」）；另一手的物品保留以支持双手同持
                    const targetHeldId = pickingHand === 'left' ? heldLeftId : heldRightId;
                    const candidates = list.filter(e => (e.childId || e.id) && (e.childId || e.id) !== targetHeldId);
                    return (
                      <div className="mt-2 rounded-lg border dark:border-border-dark light:border-border-light max-h-40 overflow-y-auto">
                        {candidates.length === 0 && (
                          <div className="text-xs text-center py-2 dark:text-text-dark-muted light:text-text-light-muted">
                            {pickingHand === 'left' ? '左手' : '右手'}装备：无可选物品
                          </div>
                        )}
                        {candidates.map(e => (
                          <button
                            key={(e.childId || e.id)!}
                            onClick={() => handleHandEquip(e, pickingHand)}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs dark:text-text-dark light:text-text-light hover:bg-primary/10 transition-colors text-left"
                          >
                            <span className="truncate">{e.name}</span>
                            <span className="text-[10px] dark:text-text-dark-muted light:text-text-light-muted shrink-0 ml-2">
                              ×{e.quantity ?? 1}
                            </span>
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}
              {sortedAttacks.length === 0 && (
                <div className="text-center text-sm dark:text-text-dark-muted light:text-text-light-muted py-8">
                  暂无攻击方式
                </div>
              )}
              {sortedAttacks.map((attack, i) => {
                const thrown = isThrownWeapon(attack);
                // 投掷武器：展开后用已选模式判定；未展开用默认模式预览
                const isExpanded = expandedThrownIdx === i;
                const previewMode: UsageMode | undefined = thrown
                  ? (isExpanded && usageMode ? usageMode : pickDefaultUsageMode(attack))
                  : undefined;
                const status = getAttackStatus(attack, previewMode);
                // 投掷模式标签：仅在投掷模式下且非常规近战时显示
                const tier = attackerPos && targetPos ? getRangeTier(attack, previewMode) : 'melee';
                const showThrownTag = thrown && previewMode === 'thrown';
                // 优势/劣势标签（基于预览模式，走引擎自动检测）
                const previewAuto = detectAdvantage(buildAdvantageContext(attack, previewMode));
                const hasAdv = previewAuto.advantage.length > 0;
                const hasDisadv = previewAuto.disadvantage.length > 0;
                const handleEnterRoll = (mode?: UsageMode) => {
                  if (!status.usable) return;
                  if (reactionMode && reactionSpent) return;
                  setSelectedAttack(attack);
                  setUsageMode(mode ?? null);
                  // 多用武器：自动检测当前是否双手握持
                  setIsTwoHandedWield(isWieldingTwoHanded(attack));
                  // 仅按自动检测决定初始骰数（手动模式刚重置为 none）
                  const autoMode = resolveRollMode('none', detectAdvantage(buildAdvantageContext(attack, mode ?? undefined))).mode;
                  setD20Values(autoMode === 'none' ? [''] : ['', '']);
                  setRollResult(null);
                  setLockedDice(new Set());
                  setManualMode('none');
                  setStage('roll');
                };
                return (
                  <div
                    key={i}
                    className={`rounded-lg border p-3 transition-colors ${
                      status.usable
                        ? 'border-danger/30 bg-danger/5 cursor-pointer hover:bg-danger/10'
                        : 'dark:border-border-dark light:border-border-light opacity-60'
                    }`}
                    onClick={() => {
                      if (!status.usable) return;
                      // 投掷武器：展开使用方式选择，不直接跳转
                      if (thrown && expandedThrownIdx !== i) {
                        setExpandedThrownIdx(i);
                        setUsageMode(pickDefaultUsageMode(attack));
                        return;
                      }
                      // 非投掷武器或已展开的投掷武器：直接进入（投掷武器用当前 usageMode）
                      handleEnterRoll(thrown ? (usageMode ?? previewMode) : undefined);
                    }}
                    onDoubleClick={(e) => {
                      // 不可用项双击：自动调整手持为适用状态（可用项单击已进入检定，无需双击）
                      if (status.usable) return;
                      e.stopPropagation();
                      autoAdjustHandsForAttack(attack);
                    }}
                    title={status.usable ? undefined : '双击自动调整手持状态'}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm dark:text-text-dark light:text-text-light">{attack.name}</span>
                          {status.usable ? (
                            <span className="text-xs px-1.5 py-0.5 rounded bg-green-500/10 text-green-500">可用</span>
                          ) : (
                            <span className="text-xs px-1.5 py-0.5 rounded bg-gray-500/10 text-gray-500">不可用</span>
                          )}
                          {showThrownTag && (
                            <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400">投掷</span>
                          )}
                          {thrown && previewMode === 'melee' && (
                            <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400">近战</span>
                          )}
                          {hasAdv && (
                            <span className="text-xs px-1.5 py-0.5 rounded bg-green-500/10 text-green-400">检定优势</span>
                          )}
                          {hasDisadv && (
                            <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400">检定劣势</span>
                          )}
                          {isLoadingWeapon(attack) && (() => {
                            const loaded = getWeaponLoaded(attack);
                            return loaded ? (
                              <span className="text-xs px-1.5 py-0.5 rounded bg-green-500/10 text-green-400">已装填</span>
                            ) : (
                              <span className="text-xs px-1.5 py-0.5 rounded bg-orange-500/10 text-orange-400">未装填</span>
                            );
                          })()}
                        </div>
                        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted mt-1 flex flex-wrap gap-x-3">
                          <span>加值 {attack.attackBonus || '+0'}</span>
                          <span>伤害 {attack.damage || '-'}</span>
                          {attack.damageType && <span>{attack.damageType}</span>}
                          {attackerPos && targetPos && (
                            <span>距离 {distanceCells} 格（{distanceCells * 5}尺）</span>
                          )}
                        </div>
                      </div>
                      {!status.usable && status.reason && (
                        <span className="text-xs text-red-400 ml-2 shrink-0">
                          {status.reason}
                          <span className="dark:text-text-dark-muted light:text-text-light-muted ml-1">· 双击自动换持</span>
                        </span>
                      )}
                    </div>

                    {/* 投掷武器：展开的使用方式选择 */}
                    {thrown && isExpanded && (() => {
                      const meleeStatus = getAttackStatus(attack, 'melee');
                      const thrownStatus = getAttackStatus(attack, 'thrown');
                      const meleeMode = computeRollMode(attack, 'melee');
                      const thrownMode = computeRollMode(attack, 'thrown');
                      const cur = usageMode ?? previewMode ?? 'melee';
                      return (
                        <div className="mt-3 pt-3 border-t dark:border-border-dark/50 light:border-border-light/50" onClick={(e) => e.stopPropagation()}>
                          <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-2">选择使用方式</div>
                          <div className="flex gap-2">
                            <button
                              onClick={() => setUsageMode('melee')}
                              className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
                                cur === 'melee'
                                  ? 'bg-primary text-white ring-2 ring-primary'
                                  : meleeStatus.usable
                                  ? 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10'
                                  : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark-muted light:text-text-light-muted opacity-50'
                              }`}
                            >
                              <div>近战</div>
                              <div className="text-[10px] font-normal mt-0.5 opacity-80">
                                {meleeStatus.usable
                                  ? (meleeMode === 'advantage' ? '检定优势' : meleeMode === 'disadvantage' ? '检定劣势' : '正常')
                                  : (meleeStatus.reason || '不可用')}
                              </div>
                            </button>
                            <button
                              onClick={() => setUsageMode('thrown')}
                              className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
                                cur === 'thrown'
                                  ? 'bg-primary text-white ring-2 ring-primary'
                                  : thrownStatus.usable
                                  ? 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10'
                                  : 'dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark-muted light:text-text-light-muted opacity-50'
                              }`}
                            >
                              <div>投掷</div>
                              <div className="text-[10px] font-normal mt-0.5 opacity-80">
                                {thrownStatus.usable
                                  ? (thrownMode === 'advantage' ? '检定优势' : thrownMode === 'disadvantage' ? '检定劣势' : '正常')
                                  : (thrownStatus.reason || '不可用')}
                              </div>
                            </button>
                          </div>
                          {/* 当前模式下的效果来源 */}
                          {(() => {
                            const m = cur === 'melee' ? meleeMode : thrownMode;
                            if (m === 'none') return null;
                            const reasons = getRollModeReasons(attack, m, cur);
                            if (reasons.length === 0) return null;
                            return (
                              <div className={`mt-2 text-xs ${m === 'advantage' ? 'text-green-400' : 'text-amber-400'}`}>
                                {m === 'advantage' ? '优势' : '劣势'}来源：{reasons.map(r => r.label).join('；')}
                              </div>
                            );
                          })()}
                          {/* 确认进入检定按钮：仅当选定模式可用时启用 */}
                          <button
                            onClick={() => handleEnterRoll(cur)}
                            disabled={!(cur === 'melee' ? meleeStatus.usable : thrownStatus.usable)}
                            className="w-full mt-3 py-2 rounded-lg bg-danger text-white text-sm font-medium hover:bg-danger/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            确认使用{(cur === 'melee' ? '近战' : '投掷')}方式攻击
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}

          {/* 阶段2：攻击检定（含下方检定结果） */}
          {stage === 'roll' && selectedAttack && (() => {
            const thrown = isThrownWeapon(selectedAttack);
            const tier = attackerPos && targetPos ? getRangeTier(selectedAttack, usageMode ?? undefined) : 'melee';
            const showThrownTag = thrown && usageMode === 'thrown';
            const showMeleeTag = thrown && usageMode === 'melee';
            const rollMode = computeRollMode(selectedAttack, usageMode ?? undefined);
            const modeReasons = getRollModeReasons(selectedAttack, rollMode, usageMode ?? undefined);
            const isDual = rollMode !== 'none';
            // 校验所有 d20 输入是否有效
            const parsedDice = d20Values.map(v => parseInt(v, 10));
            const allFilled = isDual ? parsedDice.length === 2 && parsedDice.every(n => !isNaN(n) && n >= 1 && n <= 20)
              : parsedDice.length === 1 && !isNaN(parsedDice[0]) && parsedDice[0] >= 1 && parsedDice[0] <= 20;
            // 用于预览的最终 d20（优势取高、劣势取低、普通取唯一）
            const previewD20 = isDual && parsedDice.length === 2 && parsedDice.every(n => !isNaN(n))
              ? (rollMode === 'advantage' ? Math.max(...parsedDice) : Math.min(...parsedDice))
              : (!isDual && parsedDice.length === 1 && !isNaN(parsedDice[0]) ? parsedDice[0] : null);
            // 精准攻击并入后重算（确认前所见即最终命中判定）
            const effTotal = rollResult ? rollResult.d20 + rollResult.bonus + (rollResult.modifierTotal ?? 0) + precisionBonus : 0;
            const effHit = rollResult
              ? (rollResult.isNatural20 ? true : rollResult.isNatural1 ? false : effTotal >= effectiveTargetAc)
              : false;
            return (
            <div className="space-y-4">
              {/* 选择的攻击方式 + 手动优劣势覆盖 */}
              <div className="relative rounded-lg border border-danger/30 bg-danger/5 p-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-sm dark:text-text-dark light:text-text-light">{selectedAttack.name}</span>
                  {showMeleeTag && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400">近战</span>
                  )}
                  {showThrownTag && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400">投掷</span>
                  )}
                  {rollMode === 'advantage' && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-green-500/10 text-green-400">检定优势</span>
                  )}
                  {rollMode === 'disadvantage' && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400">检定劣势</span>
                  )}
                </div>
                <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted mt-1">
                  攻击加值 {selectedAttack.attackBonus || '+0'}
                  {attackerPos && targetPos && (
                    <span className="ml-2">距离 {distanceCells} 格（{distanceCells * 5}尺）</span>
                  )}
                </div>
                {/* 手动优劣势覆盖（公共组件，菜单状态内部管理） */}
                <div className="absolute bottom-2 right-2">
                  <AdvDisadvToggle
                    manualMode={manualMode}
                    onChange={(m) => {
                      setManualMode(m);
                      setD20Values(m === 'none' ? [''] : ['', '']);
                      setRollResult(null);
                      setLockedDice(new Set());
                    }}
                    mode={rollMode}
                    reasons={modeReasons}
                  />
                </div>
              </div>

              {/* 优劣势效果来源说明（标签后陈述原因） */}
              {isDual && modeReasons.length > 0 && (
                <div className={`rounded-lg p-2.5 text-xs flex items-start gap-2 ${
                  rollMode === 'advantage' ? 'bg-green-500/10 text-green-400' : 'bg-amber-500/10 text-amber-400'
                }`}>
                  <span className="font-medium shrink-0">{rollMode === 'advantage' ? '优势来源' : '劣势来源'}</span>
                  <span>{modeReasons.map(r => r.label).join('；')}</span>
                </div>
              )}

              {/* 检定奖惩（祝福术/灾厄术等）：强制项自动计入，可选奖励由玩家开关 */}
              {(() => {
                const modResult = getModifierResult(selectedAttack, usageMode ?? undefined);
                if (modResult.hits.length === 0) return null;
                return (
                  <CheckModifierPanel
                    result={modResult}
                    enabledKeys={enabledModifierKeys}
                    onToggle={(key, on) => {
                      setEnabledModifierKeys(prev => {
                        const next = new Set(prev);
                        if (on) next.add(key); else next.delete(key);
                        return next;
                      });
                      setRollResult(null);
                    }}
                    rolledValues={modifierRolledValues}
                    onRolledChange={(key, values) => {
                      setModifierRolledValues(prev => ({ ...prev, [key]: values }));
                      setRollResult(null);
                    }}
                    onRollAll={() => {
                      const reqs = collectDiceRequests(modResult);
                      const next: Record<string, string[]> = { ...modifierRolledValues };
                      for (const req of reqs) {
                        next[req.sourceKey] = rollDice({ sides: req.sides as 4 | 6 | 8 | 10 | 12 | 20, count: req.count, mode: 'independent' }).values.map(String);
                      }
                      setModifierRolledValues(next);
                      setRollResult(null);
                    }}
                  />
                );
              })()}

              {/* 多用武器：自动检测握持方式（左右手为同一武器时双手，否则单手） */}
              {isVersatileWeapon(selectedAttack) && (() => {
                const autoTwoHanded = isWieldingTwoHanded(selectedAttack);
                return (
                  <div className="rounded-lg border border-blue-500/30 bg-blue-500/5 p-3">
                    <div className="flex items-center justify-between">
                      <div className="text-xs">
                        <span className="font-medium dark:text-text-dark light:text-text-light">握持方式</span>
                        <span className="dark:text-text-dark-muted light:text-text-light-muted ml-1">
                          {autoTwoHanded ? '双手握持' : '单手握持'}
                        </span>
                      </div>
                      <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                        {autoTwoHanded ? selectedAttack.twoHandedDamage : selectedAttack.damage}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* d20 输入：普通模式 1 个，优/劣势模式 2 个 */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium dark:text-text-dark light:text-text-light">
                    d20 攻击骰{isDual ? '（双骰）' : ''}
                  </label>
                  {isDual && (
                    <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      两次骰值取{rollMode === 'advantage' ? '高' : '低'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-2">
                  {d20Values.map((v, idx) => (
                    <div key={idx} className="flex-1">
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={v}
                        onChange={(e) => {
                          const newValues = [...d20Values];
                          newValues[idx] = e.target.value;
                          applyDiceValues(newValues);
                        }}
                        placeholder={lockedDice.has(idx) ? '已锁定（自然 20）' : '输入 1-20'}
                        readOnly={lockedDice.has(idx)}
                        className={`w-full px-3 py-2 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary text-center ${
                          lockedDice.has(idx) ? 'opacity-50 cursor-not-allowed' : ''
                        }`}
                      />
                    </div>
                  ))}
                  <button
                    onDoubleClick={() => handleRollDice(rollMode)}
                    className="px-3 py-2 rounded-lg bg-primary text-white flex items-center gap-1.5 hover:bg-primary/90 active:scale-90 active:bg-primary/80 transition-all shrink-0 select-none"
                    title="双击摇骰"
                  >
                    <Dices className="w-4 h-4" />
                    <span className="text-sm">摇骰</span>
                  </button>
                </div>
              </div>

              {/* 突刺攻击：本次近战攻击触及 +N 尺（声明效果，命中 rider 时消耗卓越骰） */}
              {reachBonus && selectedAttack && getRangeInfo(selectedAttack, usageMode ?? undefined).some(r => r.label === '近战') && (
                <div className={`rounded-lg border p-3 ${
                  reachOn
                    ? 'border-sky-500/40 bg-sky-500/10'
                    : 'dark:border-border-dark light:border-border-light'
                }`}>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-sm font-medium dark:text-text-dark light:text-text-light">
                      突刺攻击（触及 +{reachBonus} 尺）
                    </span>
                    <input
                      type="checkbox"
                      checked={reachOn}
                      onChange={(e) => setReachOn(e.target.checked)}
                      className="w-4 h-4 accent-sky-500"
                    />
                  </label>
                </div>
              )}

              {/* 精准攻击：消耗卓越骰加攻击检定（掷骰前/后均可在确认前开启） */}
              {precisionReady && (
                <div className={`rounded-lg border p-3 space-y-2 ${
                  precisionOn
                    ? 'border-amber-500/40 bg-amber-500/10'
                    : 'dark:border-border-dark light:border-border-light'
                }`}>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-sm font-medium dark:text-text-dark light:text-text-light">
                      精准攻击（卓越骰）
                    </span>
                    <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      剩余 {precision!.available} 粒
                    </span>
                    <input
                      type="checkbox"
                      checked={precisionOn}
                      onChange={(e) => setPrecisionOn(e.target.checked)}
                      className="w-4 h-4 accent-amber-500"
                    />
                  </label>
                  {precisionOn && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                        卓越骰 d{precisionSides} 骰值
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={precisionSides ?? 8}
                        value={precisionDie}
                        onChange={(e) => setPrecisionDie(e.target.value)}
                        placeholder={`1-${precisionSides ?? 8}`}
                        className="flex-1 px-2 py-1 rounded border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-amber-500 text-center text-sm"
                      />
                      <span className="text-sm font-bold text-amber-500">+{precisionBonus}</span>
                    </div>
                  )}
                </div>
              )}

              {/* 计算预览 */}
              {previewD20 !== null && (
                <div className="rounded-lg dark:bg-bg-dark light:bg-bg-light-2 p-3 text-center">
                  <div className="flex items-center justify-center gap-2 text-lg font-bold flex-wrap">
                    {isDual && (
                      <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                        ({parsedDice.join(rollMode === 'advantage' ? ' → 取高 → ' : ' → 取低 → ')})
                      </span>
                    )}
                    <span className="dark:text-text-dark light:text-text-light">{previewD20}</span>
                    <span className="dark:text-text-dark-muted light:text-text-light-muted">+</span>
                    <span className="text-primary">{getAttackBonus(selectedAttack)}</span>
                    {(() => {
                      const modTotal = getModifierPreviewTotal(selectedAttack, usageMode ?? undefined);
                      if (modTotal === 0) return null;
                      return (
                        <>
                          <span className={`${modTotal > 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                            {modTotal > 0 ? `+${modTotal.toFixed(1)}` : modTotal.toFixed(1)}
                          </span>
                          <span className="text-[10px] dark:text-text-dark-muted light:text-text-light-muted">奖惩</span>
                        </>
                      );
                    })()}
                    {precisionBonus > 0 && (
                      <>
                        <span className="text-amber-400">+{precisionBonus}</span>
                        <span className="text-[10px] dark:text-text-dark-muted light:text-text-light-muted">精准</span>
                      </>
                    )}
                    <span className="dark:text-text-dark-muted light:text-text-light-muted">=</span>
                    <span className="text-danger">{previewD20 + getAttackBonus(selectedAttack) + getModifierPreviewTotal(selectedAttack, usageMode ?? undefined) + precisionBonus}</span>
                  </div>
                  <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted mt-1">攻击检定值</div>
                </div>
              )}

              {/* 确定按钮：点击后在下方原位弹出检定结果 */}
              <button
                onClick={handleConfirmRoll}
                disabled={!allFilled}
                className="w-full py-2.5 rounded-lg bg-danger text-white font-medium hover:bg-danger/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                确定
              </button>

              {/* 检定结果：在同一个窗口页下方弹出 */}
              {rollResult && (
                <div className="space-y-3 pt-2 border-t dark:border-border-dark light:border-border-light animate-in fade-in slide-in-from-bottom duration-200">
                  {/* 对方 AC */}
                  <div className="text-center pt-2">
                    <span className="text-sm dark:text-text-dark-muted light:text-text-light-muted">对方 AC </span>
                    <span className="text-lg font-bold text-danger">{effectiveTargetAc || 0}</span>
                  </div>

                  {/* 检定加值明细（结算后回显）：攻击加值 + 奖惩 + 精准 */}
                  {((rollResult.modifierTotal !== undefined && rollResult.modifierTotal !== 0) || precisionBonus > 0) && (
                    <div className="text-center text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      检定值 {rollResult.d20} + {rollResult.bonus} 攻击加值
                      {rollResult.modifierTotal !== undefined && rollResult.modifierTotal !== 0 && (
                        <span className={rollResult.modifierTotal > 0 ? 'text-emerald-400' : 'text-amber-400'}>
                          {' '}{rollResult.modifierTotal > 0 ? '+' : ''}{rollResult.modifierTotal} 奖惩
                        </span>
                      )}
                      {precisionBonus > 0 && (
                        <span className="text-amber-400"> +{precisionBonus} 精准</span>
                      )}
                      {' '}= {effTotal}
                    </div>
                  )}

                  {/* 列式判定 */}
                  <div className={`rounded-lg p-4 text-center font-bold text-base sm:text-lg ${
                    rollResult.isNatural1
                      ? 'bg-red-900/30 text-red-400'
                      : rollResult.isNatural20
                      ? 'bg-yellow-500/20 text-yellow-500'
                      : effHit
                      ? 'bg-green-500/15 text-green-500'
                      : 'bg-gray-500/15 text-gray-400'
                  }`}>
                    {rollResult.isNatural1
                      ? '自然 1，未命中敌人！'
                      : rollResult.isNatural20
                      ? '自然 20，重击敌人！'
                      : effHit
                      ? '攻击检定值≥AC，命中'
                      : '攻击检定值＜AC，未命中'}
                  </div>

                  {/* 最底部的确认按钮：随检定结果出现 */}
                  <button
                    onClick={handleConfirmResult}
                    className="w-full py-2.5 rounded-lg bg-primary text-white font-medium hover:bg-primary/90 transition-colors"
                  >
                    {effHit ? '确认命中，进入伤害结算' : '确认未命中'}
                  </button>
                </div>
              )}
            </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
