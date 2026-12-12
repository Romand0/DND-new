// 武器增益只读派生引擎：从参战者身上的 weapon_buff 状态实例汇总攻击加值 / 附加伤害分量。
// 生命周期（专注联动 / 回合过期 / 手动解除）完全交给状态系统，本模块只读、无副作用。
//
// 载体：流程 apply_effect(effectType='weapon_buff') 经编译器产出待落地记录，
//      由 CombatSession.onFlowResolved 调 globalStatusManager.applyEffect，
//      config 写入实例 metadata.effects[].config（WeaponBuffEffectConfig）。
// 消费方：
//   - 攻击检定弹窗 getAttackBonus 追加 getWeaponAttackBonus（命中加值）
//   - 伤害弹窗复用 rider 管线：buildWeaponBuffRiderOptions 合成 autoApply 选项
//   - 命中落地：applyWeaponBuffRiderEffects 结算斩击子族的豁免挂状态 / oneShot 解消
import statusLibrary from '@/data/statusLibrary';
import { globalStatusManager } from '@/data/statusManager';
import combatStore from '@/data/combatStore';
import { isImmuneToStatus } from '@/data/conditionImmunity';
import type { Effect, StatusRoundCtx } from '@/types/status';
import type { CombatRecord, Combatant, WeaponBuffEffectConfig } from '@/types/combat';
import type { AttackRiderOption, AttackRiderSelection } from '@/data/attackRiders';

export type WeaponBuffAttackType = 'melee' | 'ranged' | 'unarmed';

interface WeaponBuffEntry {
  instanceId: string;
  cfg: WeaponBuffEffectConfig;
}

/** 汇总参战者身上全部 weapon_buff 状态实例（定义级 + 实例级），带实例 id 供命中落地解消 */
function collectEntries(targetId: string, roundCtx?: StatusRoundCtx): WeaponBuffEntry[] {
  const out: WeaponBuffEntry[] = [];
  for (const inst of globalStatusManager.getActiveStatuses(targetId, 'combat', roundCtx)) {
    const instEffects = Array.isArray(inst.metadata?.effects)
      ? (inst.metadata!.effects as Effect[])
      : [];
    const def = statusLibrary.get(inst.definitionId);
    const all = [...instEffects, ...(def?.effects ?? [])];
    for (const e of all) {
      if (e.type !== 'weapon_buff') continue;
      out.push({ instanceId: inst.instanceId, cfg: (e.config ?? {}) as WeaponBuffEffectConfig });
    }
  }
  return out;
}

/** 仅取配置（供攻击加值/类型覆盖等无实例上下文场景） */
function collectConfigs(targetId: string, roundCtx?: StatusRoundCtx): WeaponBuffEffectConfig[] {
  return collectEntries(targetId, roundCtx).map((e) => e.cfg);
}

/** 徒手/天生武器攻击名（reactionRules 的徒手兜底同口径） */
const UNARMED_ATTACK_NAME = '徒手击打';

/** 判定一次攻击是否为徒手/天生武器攻击（供调用点解析 attackType） */
export function isUnarmedStrike(attack: { name?: string } | null | undefined): boolean {
  return attack?.name === UNARMED_ATTACK_NAME;
}

/**
 * 调用点统一的攻击方式解析：徒手 → 'unarmed'，否则按远程/近战。
 * 'unarmed' 与 'melee' 非对称（见 attackTypeMatches）：melee 增益仍作用于徒手，unarmed 增益仅作用于徒手。
 */
export function resolveWeaponBuffAttackType(
  attack: { name?: string } | null | undefined,
  ranged: boolean,
): WeaponBuffAttackType {
  if (isUnarmedStrike(attack)) return 'unarmed';
  return ranged ? 'ranged' : 'melee';
}

/**
 * 攻击方式匹配（缺省 both）。
 * 非对称：melee 增益同时作用于 unarmed（徒手是近战攻击的一种，保持既有 火焰刀/魔化武器 等对徒手生效），
 * 而 unarmed 增益只作用于 unarmed（变身术天生武器不污染持械近战）。
 */
function attackTypeMatches(cfg: WeaponBuffEffectConfig, attackType: WeaponBuffAttackType): boolean {
  const appliesTo = cfg.appliesTo ?? 'both';
  if (appliesTo === 'both') return true;
  if (appliesTo === attackType) return true;
  if (appliesTo === 'melee' && attackType === 'unarmed') return true;
  return false;
}

/** 命中检定加值：攻击方式匹配即计入（目标标记类的命中加值对全部攻击生效） */
export function getWeaponAttackBonus(attackerId: string, attackType: WeaponBuffAttackType, roundCtx?: StatusRoundCtx): number {
  let bonus = 0;
  for (const cfg of collectConfigs(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    const value = Number(cfg.attackBonus ?? 0);
    if (Number.isFinite(value)) bonus += value;
  }
  return bonus;
}

/** 伤害类型覆盖（多个覆盖取最后一个非空值） */
export function getWeaponDamageTypeOverride(
  attackerId: string,
  attackType: WeaponBuffAttackType,
  roundCtx?: StatusRoundCtx,
): string | undefined {
  let override: string | undefined;
  for (const cfg of collectConfigs(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    if (cfg.damageTypeOverride) override = cfg.damageTypeOverride;
  }
  return override;
}

/** 武器基础伤害骰替换（多个覆盖取最后一个非空值；如橡棍术 1d8 / 火焰刀 3d6） */
export function getWeaponDiceOverride(
  attackerId: string,
  attackType: WeaponBuffAttackType,
  roundCtx?: StatusRoundCtx,
): string | undefined {
  let override: string | undefined;
  for (const cfg of collectConfigs(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    if (cfg.weaponDiceOverride) override = cfg.weaponDiceOverride;
  }
  return override;
}

/**
 * 命中附加伤害分量（已按攻击方式与目标标记过滤）。
 * extraDice.damageType 为空表示沿用武器伤害类型，消费方按武器类型结算。
 */
export function getWeaponDamageBuffs(
  attackerId: string,
  targetId: string | undefined,
  attackType: WeaponBuffAttackType,
  roundCtx?: StatusRoundCtx,
): { extraParts: { dice: string; damageType: string }[]; flatDamage: number } {
  const extraParts: { dice: string; damageType: string }[] = [];
  let flatDamage = 0;
  for (const cfg of collectConfigs(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    if (cfg.targetId && cfg.targetId !== targetId) continue;
    const flat = Number(cfg.flatDamage ?? 0);
    if (Number.isFinite(flat)) flatDamage += flat;
    if (cfg.extraDice?.dice) {
      extraParts.push({ dice: cfg.extraDice.dice, damageType: cfg.extraDice.damageType ?? '' });
    }
  }
  return { extraParts, flatDamage };
}

/**
 * 合成被动伤害 rider 选项（供 CombatDamageModal 复用既有 rider 法骰/分型/抗性管线）。
 * autoApply=true：默认勾选、无需资源、无需手动声明；纯伤害已在弹窗内合并，
 * 落地时 applyAttackRiders 按 featureName 命不中特性契约自动跳过；斩击子族（带 save/oneShot）
 * 由 applyWeaponBuffRiderEffects 单独结算并解消。
 */
export function buildWeaponBuffRiderOptions(
  attackerId: string,
  targetId: string | undefined,
  attackType: WeaponBuffAttackType,
  roundCtx?: StatusRoundCtx,
): AttackRiderOption[] {
  const options: AttackRiderOption[] = [];
  let index = 0;
  for (const { instanceId, cfg } of collectEntries(attackerId, roundCtx)) {
    if (!attackTypeMatches(cfg, attackType)) continue;
    if (cfg.targetId && cfg.targetId !== targetId) continue;
    const hasDice = !!cfg.extraDice?.dice;
    const flat = Number(cfg.flatDamage ?? 0);
    const hasFlat = Number.isFinite(flat) && flat !== 0;
    const hasSave = !!cfg.save;
    // 无附加骰/固定加值、也无豁免/解消语义的纯加值型（魔化武器 +1）无需 rider
    if (!hasDice && !hasFlat && !hasSave && !cfg.oneShot) continue;
    const label = cfg.spellName ? `武器增益·${cfg.spellName}` : '武器增益';
    const detail = [
      hasDice ? `${cfg.extraDice!.dice}${cfg.extraDice!.damageType ? ` ${cfg.extraDice!.damageType}` : ''}` : '',
      hasFlat ? `${flat >= 0 ? '+' : ''}${flat}` : '',
    ].filter(Boolean).join(' ');
    options.push({
      featureName: `${label}${detail ? `（${detail}）` : ''}#${index++}`,
      hint: cfg.save ? '命中后目标豁免；失败挂状态（斩击）' : '被动武器增益，命中自动计入',
      kind: 'free',
      autoApply: true,
      damage: hasDice ? { dice: cfg.extraDice!.dice, damageType: cfg.extraDice!.damageType ?? '' } : undefined,
      flatDamage: hasFlat ? flat : undefined,
      ...(cfg.save
        ? {
            save: {
              abilityLabel: cfg.save.abilityLabel,
              dc: cfg.save.dc,
              failHint: cfg.save.todo ?? '',
              failLabel: cfg.save.failLabel,
            },
          }
        : {}),
      weaponBuffInstanceId: instanceId,
    });
  }
  return options;
}

/**
 * 命中落地：结算 weapon_buff 合成 rider 的豁免挂状态 + 残留待办 + oneShot 解消。
 * 与 applyAttackRiders 并行（后者按特性契约匹配，会自动跳过本通道 rider）。
 * @param currentRound0 0-based 放映轮次
 * @param opts.targetAlive 目标伤害后是否存活（死亡跳过状态/待办；oneShot 照常解消）
 */
export function applyWeaponBuffRiderEffects(
  record: CombatRecord,
  attacker: Combatant,
  target: Combatant,
  selections: AttackRiderSelection[],
  currentRound0: number,
  opts?: { targetAlive?: boolean },
): string[] {
  const lines: string[] = [];
  if (selections.length === 0) return lines;
  const active = globalStatusManager.getActiveStatuses(attacker.id, 'combat');
  const activeIds = new Set(active.map((i) => i.instanceId));
  const applyStatus = (statusId: string, durationRounds?: number, todo?: string): void => {
    if (isImmuneToStatus(target, statusId)) return;
    globalStatusManager.applyEffect(target.id, statusId, 'combat', record.id, {
      ...(durationRounds ? { durationRounds } : {}),
      metadata: { sourceId: attacker.id, sourceName: attacker.name },
      ...(record.mode === 'playback'
        ? { combatMode: 'playback' as const, startRound: currentRound0 }
        : { combatMode: 'simulation' as const }),
    });
    if (todo) {
      combatStore.addTurnTodo(record.id, {
        combatantId: target.id,
        name: todo,
        type: 'condition_check',
        startRound: currentRound0,
        endRound: currentRound0 + (durationRounds ?? 1),
      });
    }
  };
  const addTodo = (todo: string): void => {
    combatStore.addTurnTodo(record.id, {
      combatantId: target.id,
      name: todo,
      type: 'condition_check',
      startRound: currentRound0,
      endRound: currentRound0 + 1,
    });
  };

  for (const sel of selections) {
    const instanceId = sel.weaponBuffInstanceId;
    if (!instanceId) continue; // 非武器增益 rider
    const inst = globalStatusManager.getInstanceById(instanceId);
    if (!inst) continue;
    const effects = Array.isArray(inst.metadata?.effects) ? (inst.metadata!.effects as Effect[]) : [];
    const cfg = (effects.find((e) => e.type === 'weapon_buff')?.config ?? {}) as WeaponBuffEffectConfig;
    const stillActive = activeIds.has(instanceId);
    const alive = opts?.targetAlive !== false;
    const spellName = cfg.spellName ?? '武器增益';
    let line = `「${spellName}」命中触发`;

    if (stillActive && cfg.save) {
      if (sel.saveResult === 'fail') {
        if (alive) {
          if (cfg.save.failStatus) {
            applyStatus(cfg.save.failStatus, cfg.save.durationRounds, cfg.save.todo ?? cfg.save.failLabel);
            line += `：目标${cfg.save.abilityLabel}豁免失败，${cfg.save.failLabel}`;
          } else {
            if (cfg.save.todo) addTodo(cfg.save.todo);
            line += `：目标${cfg.save.abilityLabel}豁免失败，${cfg.save.failLabel}`;
          }
        } else {
          line += `：目标${cfg.save.abilityLabel}豁免失败（已倒下，跳过状态）`;
        }
      } else {
        line += `：目标${cfg.save.abilityLabel}豁免成功`;
      }
    } else if (stillActive && cfg.residualTodo && alive) {
      addTodo(cfg.residualTodo);
      line += `：${cfg.residualTodo}`;
    }

    if (cfg.oneShot && stillActive) {
      globalStatusManager.declareEnd(instanceId);
      line += '（解消）';
    }
    lines.push(line);
  }
  return lines;
}

/** 一次性（下次命中）固定伤害强化条目 */
export interface NextHitDamageBuff {
  instanceId: string;
  amount: number;
  damageType: string;
  label: string;
}

/**
 * 汇总「下次命中生效」的固定伤害强化：consumeOnNextHit 或 charges>0 的 weapon_buff。
 * 仅近战/远程按 appliesTo 过滤；targetId 命中过滤同其他分量。
 * 供 DM 端 applyTurnCommit 在批处理入账时折入首个命中的攻击（玩家端投影不含增益配置，无法自行结算）。
 */
export function getNextHitDamageBuffs(
  attackerId: string,
  targetId: string | undefined,
  attackType: WeaponBuffAttackType,
  roundCtx?: StatusRoundCtx,
): NextHitDamageBuff[] {
  const out: NextHitDamageBuff[] = [];
  for (const { instanceId, cfg } of collectEntries(attackerId, roundCtx)) {
    const timed = cfg.consumeOnNextHit === true || (cfg.charges ?? 0) > 0;
    if (!timed) continue;
    if (!attackTypeMatches(cfg, attackType)) continue;
    if (cfg.targetId && cfg.targetId !== targetId) continue;
    const amount = Number(cfg.flatDamage ?? 0);
    if (!Number.isFinite(amount) || amount === 0) continue;
    out.push({
      instanceId,
      amount,
      damageType: cfg.flatDamageType ?? cfg.damageTypeOverride ?? '',
      label: cfg.spellName ?? '伤害强化',
    });
  }
  return out;
}

/**
 * 消费一次 next-hit 强化：charges>1 递减（patchMetadata 重写实例 effects），否则整例解消。
 * 返回是否已整理解消（供日志）。
 */
export function consumeNextHitBuff(instanceId: string): boolean {
  const inst = globalStatusManager.getInstanceById(instanceId);
  if (!inst) return true;
  const effects = Array.isArray(inst.metadata?.effects) ? (inst.metadata!.effects as Effect[]) : [];
  const cfg = (effects.find((e) => e.type === 'weapon_buff')?.config ?? {}) as WeaponBuffEffectConfig;
  const charges = cfg.consumeOnNextHit && cfg.charges == null ? 1 : (cfg.charges ?? 1);
  if (charges > 1) {
    const nextEffects = effects.map((e) =>
      e.type === 'weapon_buff'
        ? { ...e, config: { ...((e.config ?? {}) as WeaponBuffEffectConfig), charges: charges - 1 } }
        : e,
    );
    globalStatusManager.patchMetadata(instanceId, { effects: nextEffects });
    return false;
  }
  globalStatusManager.declareEnd(instanceId);
  return true;
}
