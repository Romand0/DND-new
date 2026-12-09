// 玩家回合提交落库：把 TurnCommitOp[] 应用到 CombatRecord（DM 端调用）。
// 纯函数 + 显式 deps：伤害/动作消耗/推进回合复用 CombatSession 已挂的 hook 能力，
// 弹药与先攻表格文本直接走 combatStore。校验失败返回 { ok:false, reason }，
// 由调用方通过回执广播给玩家。
import combatStore, { computeChildQtyMap, getCombatInventory } from '@/data/combatStore';
import battlegroundStore from '@/data/battlegroundStore';
import { characterStore } from '@/data/characterStore';
import type { SpellSlotLevel } from '@/types/character';
import type { CombatRecord, ReactionPrompt } from '@/types/combat';
import { detectReactions } from '@/data/reactionRules';
import { globalStatusManager } from '@/data/statusManager';
import { collectHideObservers, contestHide } from '@/data/hiddenRules';
import type { DamageApplication, DamageApplyResult } from '@/types/damage';
import type { PlayerActionRequest, TurnCommitEffectDraft, TurnCommitOp } from '@/types/realtime';
import { executeFeatureChannel } from '@/data/featureChannelRunner';
import { resolveFeatureCapability } from '@/data/featureCapabilities';
import { planHealAmount } from '@/data/engines/healEngine';
import { applyAttackRiders } from '@/data/attackRiders';
import { getNextHitDamageBuffs, consumeNextHitBuff } from '@/data/weaponBuffRules';
import { getCombatantAffinities, getCombatRoundCtx } from '@/data/combatAffinities';
import { resolveManualDamage } from '@/data/manualDamage';
import { resolveSpellEffectLanding } from '@/data/spellFlowBindingResolver';
import { planAoeSave, applyAoeSave, saveBonusFor } from '@/data/aoeSaveEngine';
import { GRID_PRESETS } from '@/types/battleground';
import type { Bearing } from '@/data/battleGeometry';
import { summarizeOp, summarizeOpDetail, appendRoundLines, type SummaryContext } from './combatActionSummary';
import { resolveSearch } from '@/data/searchRules';

export interface TurnCommitApplyDeps {
  record: CombatRecord;
  request: PlayerActionRequest;
  /** DM 端当前放映轮次（1-based，与 request.round 同语义）；不一致则拒绝 */
  currentRound: number;
  applyDamage: (event: DamageApplication) => DamageApplyResult | null;
  /** heal 通道（回气类）：治疗落 HP（maxHp 截断 + 昏迷恢复），复用 useDamageAndHp.handleApplyHealing */
  applyHealing?: (targetId: string, amount: number) => { healed: number } | null;
  consumeAction: (combatantId: string) => void;
  consumeBonusAction: (combatantId: string) => void;
  advanceTurn: () => void;
  /** 专注类法术施放成功后进入专注状态（CombatSession 侧能力，传 id/spellName 即可） */
  beginConcentration?: (combatantId: string, spellName: string) => void;
}

export type TurnCommitApplyResult = { ok: true; reactions?: ReactionPrompt[] } | { ok: false; reason: string };

/**
 * 该 op 是否必须交 DM 落地（auto-accept 前置过滤用）：
 *  - cast：dm 且带未 finalize 的草稿 → 需 DM；hybrid 无草稿 → 需 DM；其余可自动
 *  - feature-use：dm/hybrid 未 finalize → 需 DM（容器形态无法从 op 判断，保守转人工）；auto 放行
 *  - 其它 op 无效果落地概念 → 否
 */
export function opNeedsDmLanding(op: TurnCommitOp): boolean {
  if (op.kind === 'cast') {
    const landing = resolveSpellEffectLanding(op.spellId);
    if (landing === 'auto') return false;
    if (op.effectDraft?.finalizedBy === 'dm') return false;
    if (landing === 'hybrid') return !op.effectDraft;
    return !!op.effectDraft;
  }
  if (op.kind === 'feature-use') {
    const landing = resolveFeatureCapability(op.featureName).effectLanding ?? 'dm';
    if (landing === 'auto') return false;
    if (op.effectDraft?.finalizedBy === 'dm') return false;
    return true;
  }
  return false;
}

/** 请求批次是否含需 DM 落地的 op */
export function requestNeedsDmLanding(request: PlayerActionRequest): boolean {
  return (request.action?.ops ?? []).some(opNeedsDmLanding);
}

/**
 * 按结构化效果草稿落地（damage/heal/status）。返回用于回合记录的备注与伤害摘要。
 * 抗性经 resolveManualDamage + getCombatantAffinities 结算；治疗复用调用方注入钩子。
 */
function landEffectDraft(params: {
  record: CombatRecord;
  actorId: string;
  actorName: string;
  draft: TurnCommitEffectDraft;
  fallbackTargetId?: string;
  applyDamage: TurnCommitApplyDeps['applyDamage'];
  applyHealing?: TurnCommitApplyDeps['applyHealing'];
}): { notes: string[]; damages: string[] } {
  const { record, actorId, actorName, draft, fallbackTargetId, applyDamage, applyHealing } = params;
  const notes: string[] = [];
  const damages: string[] = [];
  const targetIds = (draft.targets?.map((t) => t.id).filter(Boolean) ?? []) as string[];
  if (targetIds.length === 0 && fallbackTargetId) targetIds.push(fallbackTargetId);

  if (draft.effectType === 'heal') {
    const amount = Math.max(0, Math.trunc(draft.amount ?? 0));
    if (amount <= 0) return { notes, damages };
    const ids = targetIds.length > 0 ? targetIds : [actorId];
    for (const id of ids) {
      const name = record.combatants.find((c) => c.id === id)?.name ?? id;
      if (!applyHealing) { notes.push(`${name} 治疗 ${amount} 点（DM 端未注入治疗钩子）`); continue; }
      const hr = applyHealing(id, amount);
      notes.push(hr ? `${name} 恢复【${hr.healed}】点生命` : `治疗未生效（${name} 不在场）`);
    }
    return { notes, damages };
  }

  if (draft.effectType === 'damage') {
    const amount = Math.max(0, Math.trunc(draft.amount ?? 0));
    if (amount <= 0) return { notes, damages };
    if (targetIds.length === 0) { notes.push(`伤害【${amount}】点（无目标，未结算）`); return { notes, damages }; }
    for (const id of targetIds) {
      const live = combatStore.get(record.id) ?? record;
      const tgt = live.combatants.find((c) => c.id === id);
      if (!tgt) { notes.push(`目标不存在（${id}）`); continue; }
      const preview = resolveManualDamage({
        amount,
        damageType: draft.damageType || '未分类',
        source: 'effect',
        affinities: getCombatantAffinities(tgt),
      });
      if (preview.final <= 0) { notes.push(`${tgt.name} 免疫/抵消`); continue; }
      const res = applyDamage({
        targetId: id,
        amount: preview.final,
        sourceId: actorId,
        sourceName: actorName,
        sourceKind: 'effect',
        damageType: draft.damageType || '未分类',
      });
      if (res) {
        damages.push(`${tgt.name} -${res.damage}`);
        notes.push(`${tgt.name} -${res.damage}${draft.damageType ? ` ${draft.damageType}` : ''}`);
      }
    }
    return { notes, damages };
  }

  if (draft.effectType === 'status' && draft.statusIds && draft.statusIds.length > 0) {
    const ids = targetIds.length > 0 ? targetIds : [actorId];
    for (const id of ids) {
      for (const defId of draft.statusIds) {
        globalStatusManager.applyEffect(id, defId, 'combat', record.id, {
          combatMode: record.mode === 'playback' ? 'playback' : 'simulation',
          ...(record.mode === 'playback' ? { startRound: 0 } : {}),
        });
      }
    }
    notes.push(`挂载状态：${draft.statusIds.join('、')}`);
  }
  return { notes, damages };
}

/** 组合落地备注：标注来源（engine/dm） */
function effectDraftNote(draft: TurnCommitEffectDraft, notes: string[]): string {
  if (notes.length === 0) return '';
  const tag = draft.finalizedBy === 'dm' ? 'DM 落地' : '引擎';
  return `[${tag}] ${notes.join('；')}`;
}

/** 一攻揭晓：躲藏者发起攻击（命中/未命中均算）结算后移除 hidden（与 DM 端 CombatSession.breakHidden 同口径） */
function breakHidden(combatantId: string) {
  const inst = globalStatusManager.getActiveStatuses(combatantId, 'combat').find((i) => i.definitionId === 'hidden');
  if (inst) globalStatusManager.declareEnd(inst.instanceId);
}

/** 弹药扣减：剩余发数足够走 quantityDeltas，扣到最后一发整件移除（与 DM 端攻击链一致） */
function consumeAmmo(record: CombatRecord, combatantId: string, ammoChildId: string, count: number) {
  const changes = record.equipmentChanges?.[combatantId] ?? { added: [], removedChildIds: [], quantityDeltas: {} };
  const actor = record.combatants.find((c) => c.id === combatantId);
  const character = actor?.characterId ? characterStore.get(actor.characterId) : null;
  const qtyMap = computeChildQtyMap(character, changes);
  const remaining = qtyMap.get(ammoChildId)?.combatQty ?? 0;
  if (count >= remaining) {
    changes.removedChildIds = [...(changes.removedChildIds ?? []), ammoChildId];
  } else {
    changes.quantityDeltas = { ...(changes.quantityDeltas ?? {}), [ammoChildId]: (changes.quantityDeltas?.[ammoChildId] ?? 0) - count };
  }
  return changes;
}

export function applyTurnCommit(deps: TurnCommitApplyDeps): TurnCommitApplyResult {
  const { record, request, currentRound, applyDamage, consumeAction, consumeBonusAction, advanceTurn, beginConcentration } = deps;
  const actor = record.combatants.find((c) => c.id === request.combatantId);
  if (!actor) return { ok: false, reason: '参战者不存在或已被移除' };
  if (!actor.isPc) return { ok: false, reason: '仅玩家角色（PC）可由玩家端操作' };
  if (request.round !== currentRound) {
    return { ok: false, reason: `回合已推进（提交时第 ${request.round} 轮，当前第 ${currentRound} 轮），请重新确认后提交` };
  }

  const ops = request.action?.ops ?? [];
  const appliedChanges: Record<string, NonNullable<CombatRecord['equipmentChanges'][string]>> = {};
  const appliedDamages: string[] = [];
  const collectedReactions: ReactionPrompt[] = [];
  let consumedAction = false;
  let consumedBonus = false;
  let endTurn = false;

  const summaryLines: string[] = [];
  const detailLines: string[] = [];
  for (const op of ops) {
    const opCtx: SummaryContext = {};
    if (op.kind === 'attack') {
      if (op.ammoChildId && (op.ammoCount ?? 0) > 0) {
        appliedChanges[actor.id] = consumeAmmo(record, actor.id, op.ammoChildId, op.ammoCount!);
      }
      combatStore.pushCombatEvent(record.id, {
        kind: 'attack',
        round: request.round,
        actorId: actor.id,
        targetId: op.targetId,
        ranged: op.ranged === true,
        hit: op.hit,
        critical: op.critical,
        weaponName: op.weaponName,
        text: op.roundText,
      });
      if (op.hit && op.damage && op.damage.amount > 0) {
        const result = applyDamage({
          targetId: op.targetId,
          amount: op.damage.amount,
          sourceId: actor.id,
          sourceName: actor.name,
          damageType: op.damage.type,
        });
        if (result) {
          appliedDamages.push(`${op.targetName} -${result.damage}`);
          opCtx.damage = { amount: result.damage, oldHp: result.oldHp, newHp: result.newHp };
        }
      }
      // 时效强化：DM 中途注入的「下次命中」固定伤害，批处理入账时折入首个命中攻击（经抗性），随后按 charges 消费。
      // 玩家端投影不含增益配置，无法自行结算；此处由 DM 端以权威状态统一结算，避免双算。
      if (op.hit) {
        const buffs = getNextHitDamageBuffs(actor.id, op.targetId, op.ranged === true ? 'ranged' : 'melee', getCombatRoundCtx(record.id));
        for (const b of buffs) {
          const live = combatStore.get(record.id) ?? record;
          const tgt = live.combatants.find((c) => c.id === op.targetId);
          const affinities = tgt ? getCombatantAffinities(tgt) : null;
          const preview = resolveManualDamage({
            amount: b.amount,
            damageType: b.damageType || (op.damage?.type ?? ''),
            source: 'effect',
            affinities,
          });
          if (preview.final > 0) {
            const res = applyDamage({
              targetId: op.targetId,
              amount: preview.final,
              sourceId: actor.id,
              sourceName: actor.name,
              damageType: b.damageType || op.damage?.type || '未分类',
            });
            if (res) {
              appliedDamages.push(`${op.targetName} -${res.damage}（${b.label}）`);
              const note = `「${b.label}」额外 ${res.damage} 点`;
              opCtx.featureNote = opCtx.featureNote ? `${opCtx.featureNote}；${note}` : note;
            }
          } else {
            const note = `「${b.label}」被免疫/抵消`;
            opCtx.featureNote = opCtx.featureNote ? `${opCtx.featureNote}；${note}` : note;
          }
          consumeNextHitBuff(b.instanceId);
        }
      }
      // 命中触发 rider（玩家伤害弹窗勾选随 op 提交）：入账时刻统一扣池/法术位 + 豁免失败挂状态。
      // 「命中即扣」在 DM 审批入账时实现一次，声明阶段零资源，天然防双扣。
      if (op.hit && op.riders && op.riders.length > 0) {
        const target = (combatStore.get(record.id) ?? record).combatants.find(c => c.id === op.targetId);
        const riderLines = applyAttackRiders(
          record,
          actor,
          target ?? actor,
          op.riders.map(r => ({
            featureName: r.featureName,
            ...(r.slotLevel ? { slotLevel: r.slotLevel as SpellSlotLevel } : {}),
            ...(r.saveResult ? { saveResult: r.saveResult } : {}),
            ...(r.choiceKey ? { choiceKey: r.choiceKey } : {}),
            ...(r.choiceSaveResult ? { choiceSaveResult: r.choiceSaveResult } : {}),
            ...(r.allyTargetId ? { allyTargetId: r.allyTargetId } : {}),
            ...(r.secondaryTargetId ? { secondaryTargetId: r.secondaryTargetId } : {}),
            ...(r.secondaryDamage != null ? { secondaryDamage: r.secondaryDamage } : {}),
            ...(r.secondaryDamageType ? { secondaryDamageType: r.secondaryDamageType } : {}),
          })),
          request.round - 1,
          { targetAlive: !!target && ((combatStore.get(record.id) ?? record).combatants.find(c => c.id === op.targetId)?.currentHp ?? 0) > 0 },
        );
        if (riderLines.length > 0) {
          opCtx.featureNote = riderLines.join('；');
        }
        // 横扫副目标：按弹窗卓越骰值独立结算 HP（不并入主目标伤害）
        for (const r of op.riders) {
          if (!r.secondaryTargetId || r.secondaryDamage == null) continue;
          const live = combatStore.get(record.id) ?? record;
          const sec = live.combatants.find(c => c.id === r.secondaryTargetId);
          if (!sec) continue;
          const secRes = applyDamage({
            targetId: r.secondaryTargetId,
            amount: r.secondaryDamage,
            sourceId: actor.id,
            sourceName: actor.name,
            damageType: r.secondaryDamageType || op.damage?.type || '未分类',
          });
          if (secRes) {
            appliedDamages.push(`${sec.name} -${secRes.damage}`);
            const note = `横扫「${sec.name}」受到 ${secRes.damage} 点伤害`;
            opCtx.featureNote = opCtx.featureNote ? `${opCtx.featureNote}；${note}` : note;
          }
        }
      }
      // 玩家提交的攻击包先落库；防御方反应窗口（attack_targeted）在目标仍存活时检测，
      // 机会持久化后由 DM 端队列处理（玩家端无法交互，时间线按「先落库再提示」近似）
      if (op.hit) {
        const rxMatches = detectReactions(record, { kind: 'attack', attackerId: actor.id, targetId: op.targetId });
        for (const m of rxMatches) {
          const fulls = combatStore.addReactionPrompts(record.id, m.ownerId, [m], request.round);
          collectedReactions.push(...fulls);
        }
      } else if (op.ranged !== true) {
        // 近战未命中：被攻击方可发动反击类反应（战斗大师反击）
        const rxMatches = detectReactions(record, { kind: 'melee_miss', attackerId: actor.id, targetId: op.targetId });
        for (const m of rxMatches) {
          const fulls = combatStore.addReactionPrompts(record.id, m.ownerId, [m], request.round);
          collectedReactions.push(...fulls);
        }
      }
      // 一攻揭晓：躲藏者攻击结算后移除 hidden（命中/未命中均算；多次攻击幂等）
      breakHidden(actor.id);
      // 同一回合多次攻击只扣一次主动作（额外攻击规则由 DM 桌面把握）
      if (!consumedAction) {
        consumeAction(actor.id);
        consumedAction = true;
      }
    } else if (op.kind === 'move') {
      // placeToken 内含越界保护与目标格挤占；玩家端拖拽已限自身棋子
      const fromToken = battlegroundStore.get(record.id)?.tokens.find(t => t.combatantId === actor.id);
      const fromPos = fromToken ? { col: fromToken.col, row: fromToken.row } : null;
      // 移动力校验 + 消耗：与 DM 端沙盘 onConsumeMovement 同语义（放映模式按尺扣减）
      if (fromPos) {
        const feet = Math.max(Math.abs(op.to.col - fromPos.col), Math.abs(op.to.row - fromPos.row)) * 5;
        if (feet > 0) {
          const latest = combatStore.get(record.id) ?? record;
          const live = latest.combatants.find((c) => c.id === actor.id) ?? actor;
          const total = (live.speed ?? 0) + (live.speedModifier ?? 0) + (live.dashExtraMovement ?? 0);
          const remaining = total - (live.movementUsed ?? 0);
          if (total > 0 && remaining < feet) {
            return { ok: false, reason: `移动力不足：需要 ${feet} 尺，只剩 ${Math.max(0, remaining)} 尺，提交被拒` };
          }
          combatStore.update(record.id, {
            combatants: latest.combatants.map((c) =>
              c.id === actor.id ? { ...c, movementUsed: (c.movementUsed ?? 0) + feet } : c
            ),
            updatedAt: Date.now(),
          });
        }
      }
      battlegroundStore.placeToken(record.id, { combatantId: actor.id, col: op.to.col, row: op.to.row });
      // 借机攻击判定（5e：移动者离开触及范围的瞬时窗口）：
      // 机会持久化在持有者身上（pendingReactions），由调用方弹窗处理；
      // 打包提交语义下后续 ops 先落库，不回滚（借机攻击不阻止移动，时间线以记录顺序近似）
      if (fromPos) {
        const matches = detectReactions(record, { kind: 'move', moverId: actor.id, from: fromPos, to: op.to, source: 'turn_commit' });
        for (const m of matches) {
          const fulls = combatStore.addReactionPrompts(record.id, m.ownerId, [m], request.round);
          collectedReactions.push(...fulls);
        }
        // 灵动攻击的一次性反应移动授权随本次移动消费
        const grantMover = (combatStore.get(record.id) ?? record).combatants.find(c => c.id === actor.id);
        if (grantMover?.moveGrant) combatStore.clearMoveGrant(record.id, actor.id);
      }
      combatStore.pushCombatEvent(record.id, {
        kind: 'move',
        round: request.round,
        actorId: actor.id,
        to: { col: op.to.col, row: op.to.row },
        text: op.roundText,
      });
    } else if (op.kind === 'cast') {
      const castLanding = resolveSpellEffectLanding(op.spellId);
      if (op.effectDraft && castLanding === 'dm' && op.effectDraft.finalizedBy !== 'dm') {
        return { ok: false, reason: `「${op.spellName}」需 DM 落地效果，未被 DM 结算前不能直接入账` };
      }
      if (op.slotLevel > 0) {
        const levelKey = `level${op.slotLevel}` as SpellSlotLevel;
        if (!combatStore.consumeSpellSlot(record.id, actor.id, levelKey)) {
          return { ok: false, reason: `${op.spellName} 需要 ${op.slotLevel} 环法术位，但法术位不足，提交被拒` };
        }
      }
      if (op.concentration && beginConcentration) {
        beginConcentration(actor.id, op.spellName);
      }
      combatStore.pushCombatEvent(record.id, {
        kind: 'cast',
        round: request.round,
        actorId: actor.id,
        targetId: op.targetId,
        spellName: op.spellName,
        text: op.roundText,
      });
      if (op.actionCost === 'action' && !consumedAction) {
        consumeAction(actor.id);
        consumedAction = true;
      }
      if (op.actionCost === 'bonus' && !consumedBonus) {
        consumeBonusAction(actor.id);
        consumedBonus = true;
      }
      if (op.effectDraft) {
        const landed = landEffectDraft({
          record,
          actorId: actor.id,
          actorName: actor.name,
          draft: op.effectDraft,
          fallbackTargetId: op.targetId,
          applyDamage,
          applyHealing: deps.applyHealing,
        });
        for (const d of landed.damages) appliedDamages.push(d);
        const note = effectDraftNote(op.effectDraft, landed.notes);
        if (note) opCtx.featureNote = opCtx.featureNote ? `${opCtx.featureNote}；${note}` : note;
      }
    } else if (op.kind === 'ready-item') {
      if (op.childId) {
        const inv = getCombatInventory(record, actor);
        const res = combatStore.setCombatantHand(record.id, actor.id, op.childId, op.slot, inv);
        if (!res.success) return { ok: false, reason: `换持失败：${res.message}` };
      } else {
        combatStore.unsetCombatantHand(record.id, actor.id, op.slot);
      }
    } else if (op.kind === 'hand-state') {
      combatStore.setCombatantHandState(record.id, actor.id, op.slot, op.state);
    } else if (op.kind === 'spell-slot') {
      const levelKey = `level${op.level}` as SpellSlotLevel;
      if (op.consume) {
        if (!combatStore.consumeSpellSlot(record.id, actor.id, levelKey)) {
          return { ok: false, reason: `${op.level} 环法术位不足，提交被拒` };
        }
      } else {
        combatStore.restoreSpellSlot(record.id, actor.id, levelKey);
      }
    } else if (op.kind === 'stop-concentration') {
      const latest = combatStore.get(record.id) ?? record;
      const self = latest.combatants.find((c) => c.id === actor.id);
      combatStore.removeConcentrationStatuses(self?.concentration);
      combatStore.update(record.id, {
        combatants: latest.combatants.map((c) => (c.id === actor.id ? { ...c, concentration: undefined } : c)),
        updatedAt: Date.now(),
      });
      combatStore.cleanupConcentrationMaintainTodos(record.id);
    } else if (op.kind === 'dash') {
      // 疾走：额外移动力 = 战斗速度（speed + speedModifier），消耗一个动作
      const latest = combatStore.get(record.id) ?? record;
      const live = latest.combatants.find((c) => c.id === actor.id) ?? actor;
      const battleSpeed = (live.speed ?? 30) + (live.speedModifier ?? 0);
      opCtx.dashFeet = battleSpeed;
      combatStore.update(record.id, {
        combatants: latest.combatants.map((c) =>
          c.id === actor.id ? { ...c, dashExtraMovement: (c.dashExtraMovement ?? 0) + battleSpeed } : c
        ),
        updatedAt: Date.now(),
      });
      if (!consumedAction) {
        consumeAction(actor.id);
        consumedAction = true;
      }
    } else if (op.kind === 'dodge') {
      // 回避：挂 dodging 状态（放映锚定自己下回合开始自动解除；模拟模式由 DM 手动解除），
      // 失能/速度归零由 advantageRules 读取时判定失效
      globalStatusManager.applyEffect(actor.id, 'dodging', 'combat', record.id, {
        durationRounds: 1,
        ...(record.mode === 'playback'
          ? { combatMode: 'playback' as const, startRound: request.round - 1, untilNextTurn: true, anchorCombatantId: actor.id, turnCount: 1 }
          : { combatMode: 'simulation' as const }),
      });
      combatStore.addTurnTodo(record.id, {
        combatantId: actor.id,
        name: '回避增益持续中（下回合开始解除）',
        type: 'condition_check',
        startRound: request.round - 1,
        endRound: request.round,
      });
      if (!consumedAction) {
        consumeAction(actor.id);
        consumedAction = true;
      }
    } else if (op.kind === 'hide') {
      // 躲藏：挂 hidden 状态并记录隐匿检定总值（搜索对抗的依据）。
      // 入账时与其余存活清醒参战者的被动察觉自动对抗，unseenBy 记录被蒙蔽的观察者；
      // 无自动解除——首次攻击结算后揭晓 / 被发现时 DM 手动移除。
      const stealthTotal =
        typeof op.stealthTotal === 'number' && Number.isFinite(op.stealthTotal) ? op.stealthTotal : undefined;
      const observers = collectHideObservers(record.combatants, actor.id);
      const contest = stealthTotal != null ? contestHide(stealthTotal, observers) : null;
      globalStatusManager.applyEffect(actor.id, 'hidden', 'combat', record.id, {
        ...(record.mode === 'playback'
          ? { combatMode: 'playback' as const, startRound: request.round - 1 }
          : { combatMode: 'simulation' as const }),
        ...(stealthTotal != null
          ? {
              metadata: {
                stealthTotal,
                stealthSource: 'roll' as const,
                ...(contest ? { unseenBy: contest.unseenBy } : {}),
              },
            }
          : {}),
      });
      combatStore.addTurnTodo(record.id, {
        combatantId: actor.id,
        name: '躲藏中（首次攻击或被发现后解除）',
        type: 'condition_check',
        startRound: request.round - 1,
        endRound: request.round,
      });
      if (!consumedAction) {
        consumeAction(actor.id);
        consumedAction = true;
      }
      // DM 明细：隐匿总值 + 观察者被动察觉与对抗结果（未察觉/看破）
      opCtx.hide = {
        stealthTotal: op.stealthTotal,
        observers: observers.map((o) => ({
          name: o.name,
          pp: o.pp,
          unseen: contest ? contest.unseenBy.includes(o.id) : undefined,
        })),
      };
    } else if (op.kind === 'search') {
      // 搜索：察觉检定对抗全图活跃 hidden 实例的隐匿总值（成功解除该实例）。
      // 失败照扣 1 动作（5e 未规定退还）；文案只回「发现/未发现」，不写目标身份。
      const total = op.d20 + op.bonus;
      const resolution = resolveSearch({
        searcherId: actor.id,
        total,
        combatants: (combatStore.get(record.id) ?? record).combatants,
      });
      opCtx.search = {
        total,
        revealed: resolution.revealed.length,
        skipped: resolution.skipped.length,
        estimated: resolution.revealed.filter((r) => r.estimated).length,
        hits: resolution.revealed.map((r) => ({ name: r.name, stealthTotal: r.stealthTotal, estimated: r.estimated })),
        skippedNames: resolution.skipped.map((s) => s.name),
      };
      if (!consumedAction) {
        consumeAction(actor.id);
        consumedAction = true;
      }
    } else if (op.kind === 'note') {
      if (op.actionCost === 'action' && !consumedAction) {
        consumeAction(actor.id);
        consumedAction = true;
      }
      if (op.actionCost === 'bonus' && !consumedBonus) {
        consumeBonusAction(actor.id);
        consumedBonus = true;
      }
    } else if (op.kind === 'feature-use') {
      // 主动技能（玩家回合包）：池扣减走 featureUses 漏斗（与 DM 端 handleFeatureUse 同构），
      // 动作消耗按 activation；通道执行与 DM 端共用 executeFeatureChannel（status/advantage 落地）。
      // attack_rider（命中触发类）为声明 op：资源在命中时刻由伤害结算弹窗扣，此处不扣池。
      const capability = resolveFeatureCapability(op.featureName);
      if (op.effectDraft) {
        const landing = capability.effectLanding ?? 'dm';
        if (landing === 'dm' && op.effectDraft.finalizedBy !== 'dm') {
          return { ok: false, reason: `「${op.featureName}」需 DM 落地效果，未被 DM 结算前不能直接入账` };
        }
      }
      // attack_rider（命中触发类）为声明 op：资源在命中时刻由伤害结算弹窗扣，此处不扣池。
      // 例外：攻击检定加值型（精准攻击）在攻击确认即消耗，随 op 一并扣池。
      const riderPaysAtAttack = capability.channel === 'attack_rider' && !!capability.attackRider?.attackRollBonus;
      // 灵巧步法：需线下卓越骰骰值，缺骰时拒绝提交（避免扣池后 AC 加值恒为 0）；由 DM 端结算或补充骰值
      if (capability.status?.acFromDie && op.rolledDice == null) {
        return { ok: false, reason: `「${op.featureName}」需线下掷卓越骰并填入骰值（请由 DM 结算）` };
      }
      if (op.poolKey && (capability.channel !== 'attack_rider' || riderPaysAtAttack)) {
        const ok = combatStore.consumeFeatureUse(record.id, actor.id, op.poolKey, op.cost ?? 1);
        if (!ok) {
          return { ok: false, reason: `「${op.featureName}」资源不足（需要 ${op.cost ?? 1} 点），提交被拒` };
        }
      }
      if (op.activation === 'action' && !consumedAction) {
        consumeAction(actor.id);
        consumedAction = true;
      } else if (op.activation === 'bonus' && !consumedBonus) {
        consumeBonusAction(actor.id);
        consumedBonus = true;
      }
      const channelResult = executeFeatureChannel(record, actor, op.featureName, request.round - 1, { targetId: op.targetId, healTargetId: op.healTargetId, convertTarget: op.convertTarget, rolledDice: op.rolledDice });
      if (channelResult.note) {
        opCtx.featureNote = channelResult.note;
      }
      // heal 通道（P3 回气类）：恢复量随 op 提交（玩家端骰值环节填入的线下骰结果，决策③），DM 端直接采用；
      // 缺省按固定+等级部分落账（引擎标注缺骰，不虚构线下骰值）；
      // hp 型走 applyHealing（maxHp 截断 + 昏迷恢复），temp 型走 combatStore.addTempHp（5e 取高者）
      if (capability.channel === 'heal' && capability.heal) {
        const spec = capability.heal;
        const char = actor.characterId ? characterStore.get(actor.characterId) : null;
        // 先攻表只记结果；玩家 op 缺骰值时标注「未掷骰」（引擎兜底按固定+等级落账，不虚构线下骰）
        const diceMissing = op.healAmount == null && !!spec.dice;
        const diceNote = diceMissing ? '（未掷骰）' : '';
        const abilityMod = spec.abilityMod ? (char?.abilities?.[spec.abilityMod]?.modifier ?? 0) : 0;
        const plan = op.healAmount != null
          ? { amount: op.healAmount, detail: `线下骰合计 ${op.healAmount}` }
          : planHealAmount(spec, char?.level ?? 1, undefined, abilityMod);
        const healTargetId = spec.target === 'ally' ? (op.healTargetId ?? actor.id) : actor.id;
        const healTargetName = record.combatants.find(c => c.id === healTargetId)?.name ?? actor.name;
        if (spec.type === 'temp') {
          const tp = combatStore.addTempHp(record.id, healTargetId, plan.amount);
          opCtx.featureNote = `${healTargetName} 获得临时生命【${tp ?? plan.amount}】${diceNote}`;
        } else if (deps.applyHealing) {
          const hr = deps.applyHealing(healTargetId, plan.amount);
          opCtx.featureNote = hr
            ? `恢复【${hr.healed}】点生命${hr.healed < plan.amount ? '（已达生命上限）' : ''}${diceNote}`
            : `治疗未生效（参战者不在场）`;
        } else {
          opCtx.featureNote = `治疗【${plan.amount}】点（DM 端未注入治疗钩子，请手动结算）${diceNote}`;
        }
      }
      // aoe_save 通道（玩家吐息武器）：朝向 + 线下骰值随 op 提交——伤害骰全目标共用（玩家掷），
      // 豁免骰逐目标（目标方掷，DM 入账前采集进 op.aoeSaveRolls）；缺省不虚构骰值：
      // 伤害未填 → 0 伤害并标注；某目标豁免未填 → 该目标跳过并标注（手动结算）
      if (capability.channel === 'aoe_save' && capability.aoeSave && op.direction) {
        const aoeSpec = capability.aoeSave;
        const bg = battlegroundStore.get(record.id);
        const tokens = bg?.tokens ?? [];
        const originToken = tokens.find(t => t.combatantId === actor.id);
        const preset = GRID_PRESETS[bg?.size ?? 'small'];
        const char = actor.characterId ? characterStore.get(actor.characterId) : null;
        const description = (char?.features ?? []).find(f => f.name === op.featureName)?.description ?? '';
        if (originToken) {
          const candidates = record.combatants
            .filter(c => !c.isDead && tokens.some(t => t.combatantId === c.id))
            .map(c => {
              const t = tokens.find(x => x.combatantId === c.id)!;
              return { combatant: c, pos: { col: t.col, row: t.row } };
            });
          const plan = planAoeSave(
            actor,
            description,
            aoeSpec.dc(actor),
            aoeSpec.saveAbility,
            candidates,
            { origin: { col: originToken.col, row: originToken.row }, direction: op.direction as Bearing, bounds: { cols: preset.cols, rows: preset.rows } },
          );
          const diceMissing = op.aoeDamage == null;
          const damageAmount = diceMissing ? 0 : op.aoeDamage!;
          const rolled = plan.targets.filter(t => op.aoeSaveRolls?.[t.combatantId] != null).map(t => {
            const combatant = candidates.find(c => c.combatant.id === t.combatantId)!.combatant;
            const { bonus } = saveBonusFor(combatant, aoeSpec.saveAbility);
            return { combatant, roll: op.aoeSaveRolls![t.combatantId], saveBonus: bonus, dc: t.dc };
          });
          const skipped = plan.targets.filter(t => op.aoeSaveRolls?.[t.combatantId] == null).map(t => t.name);
          const results = applyAoeSave(rolled, damageAmount, aoeSpec.damage.damageType, { halfOnSave: aoeSpec.halfOnSave !== false });
          for (const r of results) {
            if (r.damage > 0) {
              const dr = applyDamage({
                targetId: r.combatantId,
                amount: r.damage,
                sourceId: actor.id,
                sourceName: actor.name,
                sourceKind: 'effect',
                damageType: r.damageType,
              });
              if (dr) appliedDamages.push(`${r.name} -${dr.damage}`);
            }
          }
          // summarizeOp 会在 feature-use 行前补「特性名」前缀，此处只写明细本体避免重复；
          // 数值/成败走 logRichText 标记语言（成功 → 豁免通过 命中关键字着色）
          const resultText = results.length === 0 && skipped.length === 0
            ? '范围内没有目标'
            : [
              ...results.map(r => `${r.name}（豁免 ${r.roll}${r.saveBonus >= 0 ? '+' : ''}${r.saveBonus}=${r.total} vs DC${r.dc} ${r.success ? '豁免通过' : '失败'}${r.damage > 0 ? `，【${r.damage}】点${r.damageType}` : '，免疫'}）`),
              ...skipped.map(n => `${n}（豁免骰未填，请手动结算）`),
            ].join('、');
          opCtx.featureNote = plan.error
            ? plan.error
            : `${plan.shapeLabel} @ (${originToken.col},${originToken.row})，${aoeSpec.damage.damageType}${diceMissing ? '（伤害骰未填，请手动结算）' : `【${damageAmount}】点`}；${resultText}`;
        }
      }
      // 结构化效果草稿（hybrid/dm 已 finalize）：manual 特性由 DM 审核窗口补全后在此落地
      if (op.effectDraft) {
        const landed = landEffectDraft({
          record,
          actorId: actor.id,
          actorName: actor.name,
          draft: op.effectDraft,
          fallbackTargetId: op.targetId,
          applyDamage,
          applyHealing: deps.applyHealing,
        });
        for (const d of landed.damages) appliedDamages.push(d);
        const note = effectDraftNote(op.effectDraft, landed.notes);
        if (note) opCtx.featureNote = opCtx.featureNote ? `${opCtx.featureNote}；${note}` : note;
      }
      // 技能结算事件（§5.2 特殊文本记录）：先攻表走 summarizeOp/rounds，事件流在此补一条，
      // 玩家端回合摘要面板（RoundNarrativeBoard）据此展示；文本与先攻表同源同标记语言
      combatStore.pushCombatEvent(record.id, {
        kind: 'skill',
        round: request.round,
        actorId: actor.id,
        targetId: op.targetId,
        text: opCtx.featureNote ? `《${op.featureName}》→ ${opCtx.featureNote}` : `《${op.featureName}》→ 发动`,
      });
    } else if (op.kind === 'end-turn') {
      endTurn = true;
    }
    summaryLines.push(...summarizeOp(op, opCtx));
    detailLines.push(...summarizeOpDetail(op, opCtx));
  }

  // 先推进回合再写表格/装备：advanceTurn 闭包基于旧 state 补新回合行，
  // 本轮文本在其之后写回才不会被旧快照覆盖
  if (endTurn) advanceTurn();

  if (summaryLines.length > 0 || detailLines.length > 0 || Object.keys(appliedChanges).length > 0) {
    const latest = combatStore.get(record.id) ?? record;
    const patch: Partial<CombatRecord> = {};
    if (summaryLines.length > 0) {
      const rounds = (latest.rounds ?? []).map((r) => ({ ...r }));
      while (rounds.length < request.round) rounds.push({});
      const row = rounds[request.round - 1] ?? {};
      rounds[request.round - 1] = { ...row, [actor.id]: appendRoundLines(row[actor.id] ?? '', summaryLines) };
      patch.rounds = rounds;
    }
    // DM 明细通道（roundsDm 与 rounds 平行）：与玩家行同格双写，玩家端默认渲染 rounds
    if (detailLines.length > 0) {
      const roundsDm = (latest.roundsDm ?? []).map((r) => ({ ...r }));
      while (roundsDm.length < request.round) roundsDm.push({});
      const row = roundsDm[request.round - 1] ?? {};
      roundsDm[request.round - 1] = { ...row, [actor.id]: appendRoundLines(row[actor.id] ?? '', detailLines) };
      patch.roundsDm = roundsDm;
    }
    if (Object.keys(appliedChanges).length > 0) {
      patch.equipmentChanges = {
        ...(latest.equipmentChanges ?? {}),
        ...appliedChanges,
      };
    }
    combatStore.update(record.id, patch);
  }

  if (appliedDamages.length > 0) {
    console.info(`[turn-commit] ${actor.name}: ${appliedDamages.join(', ')}`);
  }
  // 反应机会回执：store 里已持久化（带真实 id），此处仅向调用方提示待处理的窗口
  return collectedReactions.length > 0 ? { ok: true, reactions: collectedReactions } : { ok: true };
}
