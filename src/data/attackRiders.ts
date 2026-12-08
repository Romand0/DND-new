// attack_rider 通道执行器：命中触发类特性（至圣斩/震慑拳）的可用性构建与落地结算。
// 可用性在伤害弹窗打开时只读派生（池漏斗 + 法术位 delta 口径）；资源消耗与状态挂载
// 只在 DM 确认伤害时写库（applyAttackRiders），与「勾选声明不扣资源」语义一致。
import combatStore, { getCombatInventory, applyEquipmentChange } from '@/data/combatStore';
import { characterStore } from '@/data/characterStore';
import { resolveFeatureCapability, resolveAttackRiderHint, type AttackRiderSpec } from '@/data/featureCapabilities';
import { resolvePoolKey } from '@/data/featurePool';
import { superiorityDamage } from '@/data/battleMaster';
import { globalStatusManager } from '@/data/statusManager';
import { isImmuneToStatus } from '@/data/conditionImmunity';
import battlegroundStore from '@/data/battlegroundStore';
import { GRID_PRESETS } from '@/types/battleground';
import type { CombatRecord, Combatant } from '@/types/combat';
import type { Character, SpellSlotLevel } from '@/types/character';
import type { RosterActiveFeature, RosterSpellSlot } from '@/types/realtime';

/** 豁免失败效果文本（行记录 + 弹窗失败提示共用） */
const FAIL_LABELS: Record<string, string> = {
  stunned: '震慑',
  prone: '倒地',
  frightened: '恐惧',
  goaded: '挑衅',
  disarmed: '缴械',
};

/** spec.damage 动态解析（神圣打击按等级/子职业变体） */
function resolveDamage(spec: AttackRiderSpec, attacker: Character): { dice: string; damageType: string } | undefined {
  if (!spec.damage) return undefined;
  return typeof spec.damage === 'function' ? spec.damage(attacker) : spec.damage;
}

/**
 * 缴械落地：卸下一件手持武器，写入战斗层移除账并生成地面物品 token。
 * 只改战斗层（equipmentChanges + 手持 + 沙盘），角色卡源背包不动；拾取时按同 childId 抵消移除账。
 */
function dropHeldWeapon(record: CombatRecord, target: Combatant): { name: string; childId: string } | null {
  const liveTarget = record.combatants.find(c => c.id === target.id) ?? target;
  const hands = (['right', 'left'] as const)
    .map(hand => ({ hand, slot: combatStore.getCombatantHandSlot(liveTarget, hand) }))
    .filter(({ slot }) => !!slot.equipmentId);
  if (hands.length === 0) return null;

  const inventory = getCombatInventory(record, liveTarget);
  for (const { hand, slot } of hands) {
    const childId = slot.equipmentId!;
    const equip = inventory.find(e => (e.childId || e.id) === childId);
    if (!equip) continue;
    const isWeapon = (equip.category ?? '').includes('武器') || !!equip.damageDice;
    if (!isWeapon) continue;

    // 同一 childId 可能同时占双手（双手武器），全部清空
    for (const h of ['left', 'right'] as const) {
      const s = combatStore.getCombatantHandSlot(liveTarget, h);
      if (s.equipmentId === childId) {
        combatStore.setCombatantHandSlot(record.id, target.id, h, { state: 'ready', equipmentId: null });
      }
    }

    const changes = applyEquipmentChange(record.equipmentChanges?.[target.id], ch => {
      const addedIdx = ch.added.findIndex(a => a.childId === childId);
      if (addedIdx >= 0) {
        const added = ch.added[addedIdx];
        const qty = (added.equipment?.quantity as number) ?? 1;
        if (qty > 1) ch.added[addedIdx] = { ...added, equipment: { ...added.equipment, quantity: qty - 1 } };
        else ch.added.splice(addedIdx, 1);
      } else if ((equip.quantity ?? 1) > 1) {
        ch.quantityDeltas[childId] = (ch.quantityDeltas[childId] ?? 0) - 1;
      } else if (!ch.removedChildIds.includes(childId)) {
        ch.removedChildIds.push(childId);
      }
    });
    combatStore.update(record.id, {
      equipmentChanges: {
        ...(record.equipmentChanges || {}),
        [target.id]: changes,
      },
    });

    const bg = battlegroundStore.get(record.id);
    const token = bg?.tokens.find(t => t.combatantId === target.id);
    if (bg && token) {
      const preset = GRID_PRESETS[bg.size];
      const occupied = new Set((bg.itemTokens ?? []).map(t => `${t.col},${t.row}`));
      const offsets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
      const spot = offsets
        .map(([dc, dr]) => ({ col: token.col + dc, row: token.row + dr }))
        .find(p => p.col >= 0 && p.col < preset.cols && p.row >= 0 && p.row < preset.rows && !occupied.has(`${p.col},${p.row}`));
      if (spot) {
        battlegroundStore.placeItemToken(record.id, {
          id: `item-${childId}-${Date.now()}`,
          col: spot.col,
          row: spot.row,
          name: equip.name,
          equipmentData: { ...equip, childId, quantity: 1 },
          droppedBy: target.id,
        });
      }
    }
    return { name: equip.name, childId };
  }
  return null;
}

/** 伤害弹窗勾选区的一个可发动 rider 选项（只读快照，落地时按此扣资源） */
export interface AttackRiderOption {
  featureName: string;
  hint: string;
  kind: 'pool' | 'spellSlot' | 'free';
  /** pool 成本：池键与战斗内余量（available < cost 时弹窗禁选） */
  poolKey?: string;
  poolCost?: number;
  poolAvailable?: number;
  poolMax?: number;
  /** spellSlot 成本：卡余量叠加战斗 delta 后仍 > 0 的环级（选环升级 = 每高 1 环 +perSlotDice） */
  slotLevels?: { level: SpellSlotLevel; remaining: number }[];
  damage?: { dice: string; damageType: string };
  bonusDice?: { dice: string; damageType: string; vs: string[] };
  perSlotDice?: { dice: string; damageType: string };
  /** 命中后豁免（震慑拳）：DC 已按攻击者角色卡算好 */
  save?: { abilityLabel: string; dc: number; failHint: string; failLabel: string };
  /** 命中时多选一（散打技巧）：弹窗内单选一项；带豁免的项填结果，directStatus 项直接落地 */
  choice?: {
    key: string;
    label: string;
    abilityLabel?: string;
    dc?: number;
    failLabel?: string;
    pushLabel?: string;
    /** directStatus 型提示（无需豁免直接挂状态） */
    directHint?: string;
  }[];
  /** 需要选择一名盟友（灵动攻击）：弹窗展示候选，落地时随选择回传 */
  requiresAllyTarget?: boolean;
  allyTargets?: { id: string; name: string }[];
  /** 横扫攻击：命中后选副目标，按原攻击总值判定，命中则受到此伤害（不并入主目标） */
  sweep?: { rangeFeet: number; dice: string; damageType: string };
  /**
   * 武器增益（法术状态合成项）：被动生效，默认勾选且无需资源消耗。
   * 附加骰走既有 rider 法骰/分型/抗性管线；落地时 applyAttackRiders 按 featureName
   * 命不中特性契约自动跳过，纯伤害已在弹窗内合并。
   */
  autoApply?: boolean;
  /** 固定伤害加值（不随重击翻倍；与 damage 附加骰并存时一并计入） */
  flatDamage?: number;
  /**
   * 武器增益来源状态实例 id（仅 weapon_buff 合成 rider 携带）：
   * 命中落地时由 applyWeaponBuffRiderEffects 结算豁免/挂状态并按需解消（oneShot）。
   */
  weaponBuffInstanceId?: string;
}

/** 玩家/DM 勾选结果（弹窗 payload 回传） */
export interface AttackRiderSelection {
  featureName: string;
  /** spellSlot 成本选定的消耗环级 */
  slotLevel?: SpellSlotLevel;
  /** 豁免 rider 结果（仅带 save 的 rider） */
  saveResult?: 'success' | 'fail';
  /** 多选一 rider 选定的效应 key（散打技巧） */
  choiceKey?: string;
  /** 多选一效应的豁免结果（带 save 的选项） */
  choiceSaveResult?: 'success' | 'fail';
  /** 灵动攻击：获得半速反应移动授权的盟友 combatantId */
  allyTargetId?: string;
  /** 横扫攻击：副目标 combatantId */
  secondaryTargetId?: string;
  /** 横扫攻击：副目标命中时受到的卓越骰伤害值 */
  secondaryDamage?: number;
  /** 横扫攻击：伤害类型（取自 spec.damage / 武器同类型口径） */
  secondaryDamageType?: string;
  /** 武器增益来源状态实例 id（weapon_buff 合成 rider 命中落地用） */
  weaponBuffInstanceId?: string;
}

const ABILITY_LABELS: Record<string, string> = {
  strength: '力量', dexterity: '敏捷', constitution: '体质',
  intelligence: '智力', wisdom: '感知', charisma: '魅力',
};

const SLOT_LABEL: Partial<Record<SpellSlotLevel, string>> = {
  level1: '1环', level2: '2环', level3: '3环', level4: '4环', level5: '5环',
  level6: '6环', level7: '7环', level8: '8环', level9: '9环',
};

/**
 * 构建攻击者的可用 rider 选项（PC 影子卡特性驱动；NPC 无特性卡 → 空数组）。
 * 纯只读：池余量走 getFeaturePoolView，法术位余量 = 卡 max-used 与战斗 delta 叠加。
 */
export function getAttackRiders(record: CombatRecord, attacker: Combatant): AttackRiderOption[] {
  if (!attacker.isPc || !attacker.characterId) return [];
  const char = characterStore.get(attacker.characterId);
  if (!char) return [];
  const poolView = combatStore.getFeaturePoolView(record.id, attacker.id);
  const slotDeltas = combatStore.getSpellSlotDeltas(record.id, attacker.id);
  const options: AttackRiderOption[] = [];

  for (const f of char.features ?? []) {
    const capability = resolveFeatureCapability(f.name);
    if (capability.channel !== 'attack_rider' || !capability.attackRider) continue;
    const spec: AttackRiderSpec = capability.attackRider;
    // 攻击检定加值 rider（精准攻击）：命中由攻击弹窗结算，不在伤害弹窗列出
    if (spec.attackRollBonus) continue;
    // 反应专用 rider（反击/指挥官奇袭）：由反应攻击的伤害弹窗按 reactionName 注入
    if (spec.reactionOnly) continue;
    // 每回合一次 rider（神圣打击）：本回合已发动则隐藏（perRoundFeatureUsed 回合推进清空）
    if (spec.perRound && (record.perRoundFeatureUsed?.[attacker.id] ?? []).includes(f.name)) continue;
    const damage = resolveDamage(spec, char);
    const sweep = spec.sweep ? { rangeFeet: spec.sweep.rangeFeet, ...superiorityDamage(char) } : undefined;
    const allyTargets = spec.requiresAllyTarget
      ? record.combatants.filter(c => c.id !== attacker.id && !c.isDead && !!c.isPc === !!attacker.isPc).map(c => ({ id: c.id, name: c.name }))
      : undefined;
    if (spec.cost.kind === 'pool') {
      const poolKey = resolvePoolKey(f);
      const entry = poolKey ? poolView.find(p => p.featureKey === poolKey) : undefined;
      const cost = spec.cost.cost;
      const available = entry?.available;
      if (poolKey == null || available == null || available < cost) continue;
      options.push({
        featureName: f.name,
        hint: resolveAttackRiderHint(spec, char),
        kind: 'pool',
        poolKey,
        poolCost: cost,
        poolAvailable: available,
        poolMax: entry?.max,
        damage,
        bonusDice: spec.bonusDice,
        ...(sweep ? { sweep } : {}),
        ...(allyTargets ? { requiresAllyTarget: true, allyTargets } : {}),
        save: spec.save
          ? {
              abilityLabel: ABILITY_LABELS[spec.save.ability] ?? spec.save.ability,
              dc: spec.save.dc(char),
              failHint: spec.save.todo ?? '',
              failLabel: spec.save.failStatus
                ? FAIL_LABELS[spec.save.failStatus]
                : spec.push ? `推离 ${spec.push.feet} 尺` : '无附加效果',
            }
          : undefined,
      });
    } else if (spec.cost.kind === 'spellSlot') {
      // 法术位成本：列出全部仍有余量的环级（1 环起）；无任何余量则不显示
      const slot = char.spells?.spellSlots ?? {};
      const levels: { level: SpellSlotLevel; remaining: number }[] = [];
      for (let lv = 1; lv <= 9; lv++) {
        const key = `level${lv}` as SpellSlotLevel;
        const s = slot[key];
        if (!s) continue;
        const remaining = s.max - (s.used ?? 0) - (slotDeltas[key] ?? 0);
        if (remaining > 0) levels.push({ level: key, remaining });
      }
      if (levels.length === 0) continue;
      options.push({
        featureName: f.name,
        hint: resolveAttackRiderHint(spec, char),
        kind: 'spellSlot',
        slotLevels: levels,
        damage,
        bonusDice: spec.bonusDice,
        perSlotDice: spec.perSlotDice,
      });
    } else {
      // free 成本：无资源扣减；choice 型展开选项（DC 按攻击者卡算好）
      options.push({
        featureName: f.name,
        hint: resolveAttackRiderHint(spec, char),
        kind: 'free',
        damage,
        bonusDice: spec.bonusDice,
        choice: spec.choice
          ? spec.choice.options.map(o => ({
              key: o.key,
              label: o.label,
              abilityLabel: o.save ? ABILITY_LABELS[o.save.ability] ?? o.save.ability : undefined,
              dc: o.save ? o.save.dc(char) : undefined,
              failLabel: o.failStatus ? FAIL_LABELS[o.failStatus] : undefined,
              pushLabel: o.push ? `推离 ${o.push.feet} 尺` : undefined,
              directHint: o.directStatus ? '直接生效，无需豁免' : undefined,
            }))
          : undefined,
      });
    }
  }
  return options;
}

/**
 * 玩家端 rider 选项构建（投影版）：玩家浏览器没有本地 CombatRecord，
 * 池/法术位余量从广播投影（RosterActiveFeature / RosterSpellSlot）读取。
 * DC 与伤害骰仍由注册表 spec 按玩家角色卡推导，与 DM 端 getAttackRiders 同构。
 */
export function getAttackRidersForPlayer(
  char: Character,
  activeFeatures: RosterActiveFeature[] | null | undefined,
  spellSlots?: RosterSpellSlot[] | null,
  allyTargets?: { id: string; name: string }[],
): AttackRiderOption[] {
  if (!activeFeatures || activeFeatures.length === 0) return [];
  const options: AttackRiderOption[] = [];

  for (const rf of activeFeatures) {
    const capability = resolveFeatureCapability(rf.name);
    if (capability.channel !== 'attack_rider' || !capability.attackRider) continue;
    const spec: AttackRiderSpec = capability.attackRider;
    // 攻击检定加值 rider（精准攻击）：命中由攻击弹窗结算，不在伤害弹窗列出
    if (spec.attackRollBonus) continue;
    // 反应专用 rider：仅 DM 端反应攻击伤害弹窗注入，玩家常规攻击不列出
    if (spec.reactionOnly) continue;
    const damage = resolveDamage(spec, char);
    const sweep = spec.sweep ? { rangeFeet: spec.sweep.rangeFeet, ...superiorityDamage(char) } : undefined;
    const riderAllyTargets = spec.requiresAllyTarget ? allyTargets : undefined;
    if (spec.cost.kind === 'pool') {
      const poolKey = rf.poolKey;
      const cost = rf.cost ?? spec.cost.cost;
      // disabled = 池耗尽投影标记；poolLeft 缺省按不可用处理（老 DM 版本无该字段）
      if (!poolKey || rf.disabled || rf.poolLeft == null || rf.poolLeft < cost) continue;
      options.push({
        featureName: rf.name,
        hint: resolveAttackRiderHint(spec, char),
        kind: 'pool',
        poolKey,
        poolCost: cost,
        poolAvailable: rf.poolLeft,
        poolMax: rf.poolMax,
        damage,
        bonusDice: spec.bonusDice,
        ...(sweep ? { sweep } : {}),
        ...(riderAllyTargets ? { requiresAllyTarget: true, allyTargets: riderAllyTargets } : {}),
        save: spec.save
          ? {
              abilityLabel: ABILITY_LABELS[spec.save.ability] ?? spec.save.ability,
              dc: spec.save.dc(char),
              failHint: spec.save.todo ?? '',
              failLabel: spec.save.failStatus
                ? FAIL_LABELS[spec.save.failStatus]
                : spec.push ? `推离 ${spec.push.feet} 尺` : '无附加效果',
            }
          : undefined,
      });
    } else if (spec.cost.kind === 'spellSlot') {
      // 法术位成本：从投影余量（max - used，已含战斗 delta）列出可用环级
      const levels: { level: SpellSlotLevel; remaining: number }[] = [];
      for (const s of spellSlots ?? []) {
        const remaining = s.max - s.used;
        if (remaining > 0) {
          levels.push({ level: `level${s.level}` as SpellSlotLevel, remaining });
        }
      }
      if (levels.length === 0) continue;
      options.push({
        featureName: rf.name,
        hint: resolveAttackRiderHint(spec, char),
        kind: 'spellSlot',
        slotLevels: levels,
        damage,
        bonusDice: spec.bonusDice,
        perSlotDice: spec.perSlotDice,
      });
    } else {
      // free 成本（玩家端无 perRound 投影，限制由 DM 端落地时把关）
      options.push({
        featureName: rf.name,
        hint: resolveAttackRiderHint(spec, char),
        kind: 'free',
        damage,
        bonusDice: spec.bonusDice,
        choice: spec.choice
          ? spec.choice.options.map(o => ({
              key: o.key,
              label: o.label,
              abilityLabel: o.save ? ABILITY_LABELS[o.save.ability] ?? o.save.ability : undefined,
              dc: o.save ? o.save.dc(char) : undefined,
              failLabel: o.failStatus ? FAIL_LABELS[o.failStatus] : undefined,
              pushLabel: o.push ? `推离 ${o.push.feet} 尺` : undefined,
              directHint: o.directStatus ? '直接生效，无需豁免' : undefined,
            }))
          : undefined,
      });
    }
  }
  return options;
}

/**
 * 落地勾选结果：扣资源（池漏斗 / 法术位 delta）+ 豁免失败挂状态与 TurnTodo。
 * @param currentRound0 0-based 放映轮次
 * @param opts.targetAlive 目标在伤害后是否存活（死亡跳过状态挂载；资源照常消耗）
 * @returns 回合记录补充行（每 rider 一行；无勾选返回空数组）
 */
export function applyAttackRiders(
  record: CombatRecord,
  attacker: Combatant,
  target: Combatant,
  selections: AttackRiderSelection[],
  currentRound0: number,
  opts?: { targetAlive?: boolean },
): string[] {
  const lines: string[] = [];
  // 状态挂载 + Todo（save 失败与 choice directStatus 共用；放映轮次随 record.mode 区分）
  const applyStatusWithTodo = (statusId: string, durationRounds: number | undefined, todo: string): boolean => {
    // 条件免疫：免疫的状态不附加（也不建待办）
    if (isImmuneToStatus(target, statusId)) return false;
    globalStatusManager.applyEffect(target.id, statusId, 'combat', record.id, {
      durationRounds,
      metadata: { sourceId: attacker.id, sourceName: attacker.name },
      ...(record.mode === 'playback'
        ? { combatMode: 'playback' as const, startRound: currentRound0 }
        : { combatMode: 'simulation' as const }),
    });
    combatStore.addTurnTodo(record.id, {
      combatantId: target.id,
      name: todo,
      type: 'condition_check',
      startRound: currentRound0,
      endRound: currentRound0 + (durationRounds ?? 1),
    });
    return true;
  };
  // push 型位移（推撞 / 散打推离共用）：按攻击者→目标方向切比雪夫步进 clamp 边界
  const applyPush = (feet: number): string => {
    const cells = Math.max(1, Math.round(feet / 5));
    const bg = battlegroundStore.get(record.id);
    const tTok = bg?.tokens.find((t) => t.combatantId === target.id);
    const aTok = bg?.tokens.find((t) => t.combatantId === attacker.id);
    if (tTok && aTok) {
      const preset = GRID_PRESETS[bg!.size];
      const dx = Math.sign(tTok.col - aTok.col);
      const dz = Math.sign(tTok.row - aTok.row);
      const nc = Math.max(0, Math.min(preset.cols - 1, tTok.col + dx * cells));
      const nr = Math.max(0, Math.min(preset.rows - 1, tTok.row + dz * cells));
      if (nc !== tTok.col || nr !== tTok.row) {
        battlegroundStore.placeToken(record.id, { combatantId: target.id, col: nc, row: nr });
        const moved = Math.max(Math.abs(nc - tTok.col), Math.abs(nr - tTok.row));
        return `被推离 ${moved} 格（${feet} 尺）`;
      }
      return '已在边界无处可推';
    }
    return `被推离 ${feet} 尺（无沙盘棋子，请手动处理位置）`;
  };
  for (const sel of selections) {
    const capability = resolveFeatureCapability(sel.featureName);
    if (capability.channel !== 'attack_rider' || !capability.attackRider) continue;
    const spec = capability.attackRider;
    if (spec.cost.kind === 'pool') {
      // 找到带池公式的池主特性（成员引用池主池键），池扣减走漏斗（与主动按钮同口径）
      const char = attacker.characterId ? characterStore.get(attacker.characterId) : null;
      const f = (char?.features ?? []).find(x => x.name === sel.featureName);
      const poolKey = f ? resolvePoolKey(f) : null;
      if (poolKey) {
        combatStore.consumeFeatureUse(record.id, attacker.id, poolKey, spec.cost.cost);
      }
    } else if (spec.cost.kind === 'spellSlot' && sel.slotLevel) {
      combatStore.consumeSpellSlot(record.id, attacker.id, sel.slotLevel);
    }
    const costSuffix =
      spec.cost.kind === 'pool'
        ? `（${spec.cost.cost} 点）`
        : spec.cost.kind === 'spellSlot'
          ? `（${SLOT_LABEL[sel.slotLevel!] ?? sel.slotLevel ?? ''}法术位）`
          : spec.perRound
            ? '（每回合一次）'
            : '';
    let line = `「${sel.featureName}」发动${costSuffix}`;
    // 每回合一次 rider：本回合记账（回合推进/放映重开由 resetTurnTodosForRound 清空）；
    // 走 store 原子写，与传入 record 引用的后续 update 解耦（两处调用方回写时机不同）
    if (spec.perRound) {
      const cur = combatStore.get(record.id) ?? record;
      combatStore.update(record.id, {
        perRoundFeatureUsed: {
          ...(cur.perRoundFeatureUsed ?? {}),
          [attacker.id]: [...(cur.perRoundFeatureUsed?.[attacker.id] ?? []), sel.featureName],
        },
      });
    }
    // 延迟引爆 rider（渗透劲类）：命中勾选即埋劲——挂标记状态（metadata.attackerId 记录施劲者）；
    // 同一时间仅一个目标受影响：挂载前解除其他目标上的旧标记
    if (spec.embed) {
      for (const other of record.combatants) {
        if (other.id === target.id) continue;
        for (const inst of globalStatusManager.getActiveStatuses(other.id, 'combat')) {
          if (inst.definitionId === spec.embed.statusId) globalStatusManager.declareEnd(inst.instanceId);
        }
      }
      const mark = globalStatusManager.applyEffect(target.id, spec.embed.statusId, 'combat', record.id, {
        ...(record.mode === 'playback'
          ? { combatMode: 'playback' as const, startRound: currentRound0 }
          : { combatMode: 'simulation' as const }),
      });
      mark.metadata = { ...mark.metadata, attackerId: attacker.id, attackerName: attacker.name };
      line += `：劲力已埋入「${target.name}」（DM 可用动作引爆）`;
    } else if (spec.choice && sel.choiceKey) {
      // 多选一 rider（散打技巧）：按 key 定位效应——豁免型判结果，directStatus 直挂
      const opt = spec.choice.options.find(o => o.key === sel.choiceKey);
      if (opt) {
        if (opt.directStatus) {
          const alive = opts?.targetAlive !== false;
          const applied = alive && applyStatusWithTodo(opt.directStatus, opt.durationRounds, opt.todo ?? opt.label);
          line += alive && !applied
            ? `：「${target.name}」免疫${opt.label}`
            : `：已${opt.label}`;
        } else if (opt.save && opt.push) {
          const abilityLabel = ABILITY_LABELS[opt.save.ability] ?? '';
          line += sel.choiceSaveResult === 'fail'
            ? `：目标${abilityLabel}豁免失败，${applyPush(opt.push.feet)}`
            : `：目标${abilityLabel}豁免成功`;
        } else if (opt.save && opt.failStatus) {
          const abilityLabel = ABILITY_LABELS[opt.save.ability] ?? '';
          if (sel.choiceSaveResult === 'fail') {
            const alive = opts?.targetAlive !== false;
            const applied = alive && applyStatusWithTodo(opt.failStatus, opt.durationRounds, opt.todo ?? FAIL_LABELS[opt.failStatus]);
            line += `：目标${abilityLabel}豁免失败，${FAIL_LABELS[opt.failStatus]}`;
            if (alive && !applied) line += '（目标免疫，未生效）';
          } else {
            line += `：目标${abilityLabel}豁免成功`;
          }
        }
      }
    } else if (sel.saveResult) {
      const abilityLabel = ABILITY_LABELS[spec.save!.ability] ?? '';
      const isFail = sel.saveResult === 'fail';
      if (isFail && spec.push) {
        // 推撞：纯位移不挂状态
        line += `：目标${abilityLabel}豁免失败，${applyPush(spec.push.feet)}`;
      } else if (isFail) {
        // 豁免失败：挂状态（push 型只位移不挂状态）+ TurnTodo 提醒解除（endRound 与 P2 status 约定同构：start + duration）
        const failStatus = spec.save!.failStatus;
        if (!failStatus) {
          line += `：目标${abilityLabel}豁免失败`;
        } else {
          const alive = opts?.targetAlive !== false;
          if (failStatus === 'disarmed') {
            const dropped = alive ? dropHeldWeapon(record, target) : null;
            if (dropped) {
              applyStatusWithTodo(failStatus, spec.save!.durationRounds, spec.save!.todo ?? FAIL_LABELS[failStatus]);
              line += `：目标${abilityLabel}豁免失败，缴械「${dropped.name}」落地`;
            } else {
              line += `：目标${abilityLabel}豁免失败，${alive ? '但目标没有可缴械的武器' : '无附加效果'}`;
            }
          } else {
            const applied = alive && applyStatusWithTodo(failStatus, spec.save!.durationRounds, spec.save!.todo ?? FAIL_LABELS[failStatus]);
            line += `：目标${abilityLabel}豁免失败，${FAIL_LABELS[failStatus]}`;
            if (alive && !applied) line += '（目标免疫，未生效）';
          }
        }
      } else {
        line += `：目标${abilityLabel}豁免成功`;
      }
    }
    // 灵动攻击：指定盟友获得一次性半速反应移动授权（免本次攻击目标借机）
    if (spec.moveGrant && sel.allyTargetId) {
      const ally = (combatStore.get(record.id) ?? record).combatants.find(c => c.id === sel.allyTargetId);
      if (ally) {
        combatStore.setMoveGrant(record.id, ally.id, {
          exemptFromId: target.id,
          grantedBy: attacker.id,
          grantRound: currentRound0,
        });
        line += `：「${ally.name}」获得半速反应移动（免「${target.name}」借机）`;
      } else {
        line += '：指定的盟友已不在场，移动授权未生效';
      }
    }
    // 扰乱打击：除施加者/目标外的存活参战者获得「下一次攻击该目标优势」一次性标记
    if (spec.pendingIncoming) {
      const latest = combatStore.get(record.id) ?? record;
      const scene = spec.pendingIncoming.scene ?? 'attack';
      const reason = spec.pendingIncoming.reason ?? sel.featureName;
      for (const other of latest.combatants) {
        if (other.id === attacker.id || other.id === target.id || other.isDead) continue;
        combatStore.addPendingAdvantage(record.id, other.id, {
          fromId: attacker.id,
          fromName: attacker.name,
          scene,
          mode: 'advantage',
          reason,
          kind: 'trait',
          targetId: target.id,
          expireOnCombatantId: attacker.id,
          createdRound: currentRound0,
          expireRound: -1,
        });
      }
      line += `：其他生物对「${target.name}」的下一次攻击具有优势（至你下回合开始）`;
    }
    // 横扫攻击：副目标（距原目标 5 尺内）按原攻击总值判定命中，命中则受到卓越骰同类型伤害
    if (spec.sweep && sel.secondaryTargetId) {
      const latest = combatStore.get(record.id) ?? record;
      const sec = latest.combatants.find(c => c.id === sel.secondaryTargetId);
      if (sec) {
        line += sel.secondaryDamage != null
          ? `：副目标「${sec.name}」受到 ${sel.secondaryDamage} 点${sel.secondaryDamageType ?? ''}伤害`
          : `：副目标「${sec.name}」未命中，无伤害`;
      } else {
        line += '：指定的副目标已不在场';
      }
    }
    lines.push(line);
  }
  return lines;
}

/**
 * 反应专用 rider 选项（反击 / 指挥官奇袭）：由 DM 端在反应攻击命中后的伤害弹窗里注入。
 * `owner` 是招式拥有者（战斗大师）；`attacker` 是实际发动攻击的参战者（反击时二者相同，
 * 指挥官奇袭时 attacker 是被指挥的盟友）。骰面/池余量一律按 owner 的角色卡推导。
 */
export function buildReactionRiderOption(
  record: CombatRecord,
  owner: Combatant,
  featureName: string,
): AttackRiderOption | undefined {
  const capability = resolveFeatureCapability(featureName);
  const spec = capability.attackRider;
  if (capability.channel !== 'attack_rider' || !spec || !spec.reactionOnly) return undefined;
  const char = owner.characterId ? characterStore.get(owner.characterId) : null;
  if (!char) return undefined;
  const damage = resolveDamage(spec, char);
  const hint = resolveAttackRiderHint(spec, char);
  if (spec.cost.kind === 'pool') {
    const feat = (char.features ?? []).find(f => f.name === featureName);
    const poolKey = feat ? resolvePoolKey(feat) : null;
    const entry = poolKey ? combatStore.getFeaturePoolView(record.id, owner.id).find(p => p.featureKey === poolKey) : undefined;
    const cost = spec.cost.cost;
    const available = entry?.available;
    if (!poolKey || available == null || available < cost) return undefined;
    return {
      featureName,
      hint,
      kind: 'pool',
      poolKey,
      poolCost: cost,
      poolAvailable: available,
      poolMax: entry?.max,
      damage,
      bonusDice: spec.bonusDice,
    };
  }
  return {
    featureName,
    hint,
    kind: spec.cost.kind === 'spellSlot' ? 'spellSlot' : 'free',
    damage,
    bonusDice: spec.bonusDice,
  };
}
