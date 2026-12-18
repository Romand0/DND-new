// 休整结算共享编排：午夜跨日结算（restService.advanceGameMinutes 触发）与 DM 收回入口的提前结算共用。
// 职责：逐日结算计划（进度/扣费/休养解锁/完成产出落账）+ 运行态保存 + 结算结果通知草稿推送。
// 纯编排层：不持有 React 状态；扣费/熟练项/装备发放直接走 characterStore（DM 端写权限）。
// 当日是否计入进度的判定由 settlePlanDay 给出（非休整 ≤16h 且不欠费 → 1 工日）。
import type { CharacterDowntimeState, DowntimePlan } from '@/types/story';
import { advanceTimer } from '@/data/downtimeBudget';
import { settlePlanDay, settlePlanDays, RECUPERATION_TRIGGER_WORKDAYS } from '@/data/downtimeSettlement';
import { pushCharacterLog } from '@/lib/characterLog';
import { characterStore } from '@/data/characterStore';
import { equipmentStore } from '@/data/equipmentStore';
import downtimeRuntimeStore from '@/data/downtimeRuntimeStore';
import { pushDowntimeNotices, pushPlanRequest } from '@/lib/downtimePortalApi';

/** 进度展示：持续型计划无上限，只显示累计工日 */
function progressText(plan: DowntimePlan): string {
  return plan.ongoing ? `${plan.progressWorkdays} 工日` : `${plan.progressWorkdays}/${plan.workdayCost} 工日`;
}

/** 计划完成产出落账：training 落熟练项（同名去重）；绑定条目的手作/抄卷轴自动发放装备实例；纯文本仅落账 */
export function applyPlanCompletion(characterId: string, plan: DowntimePlan): string {
  const char = characterStore.get(characterId);
  const charName = char?.name ?? '角色';
  pushCharacterLog(characterId, {
    category: 'growth',
    kind: 'downtime_plan_complete',
    title: `休整计划完成：${plan.targetText}`,
    detail: `${plan.progressWorkdays}/${plan.workdayCost} 工日 · ${plan.kind}`,
  });
  if (plan.kind === 'training' && char && plan.targetProficiencyName && plan.targetProficiencyKind) {
    const bucket = plan.targetProficiencyKind;
    const list = char.proficiencies?.[bucket] ?? [];
    if (!list.includes(plan.targetProficiencyName)) {
      characterStore.update(characterId, {
        proficiencies: { ...char.proficiencies, [bucket]: [...list, plan.targetProficiencyName] },
      });
      pushCharacterLog(characterId, {
        category: 'growth',
        kind: 'proficiency_gained',
        title: `熟练项获得：${plan.targetProficiencyName}`,
        detail: `休整训练落账 → ${bucket === 'tools' ? '工具' : '语言'}`,
      });
      return `${charName} 训练完成，获得${bucket === 'tools' ? '工具' : '语言'}熟练「${plan.targetProficiencyName}」`;
    }
    return `${charName} 训练完成（「${plan.targetProficiencyName}」已存在，跳过）`;
  }
  if ((plan.kind === 'crafting' || plan.kind === 'scrollScribing') && plan.targetItemId) {
    const item = equipmentStore.getById(plan.targetItemId);
    if (item) {
      const created = characterStore.addEquipment(characterId, {
        id: item.id,
        name: item.name,
        category: item.category,
        subtype: item.subtype,
        quantity: 1,
        price: item.price,
      });
      if (created) {
        pushCharacterLog(characterId, {
          category: 'item',
          kind: 'downtime_item_gained',
          title: `休整产出：${item.name} ×1`,
          detail: plan.kind === 'scrollScribing' ? '抄录卷轴完成' : '手作完成',
        });
        return `${charName} 完成「${plan.targetText}」，已发放 ${item.name} ×1`;
      }
    }
    return `${charName} 完成「${plan.targetText}」，产出发放失败（条目缺失），请 DM 手动补发`;
  }
  return `${charName} 完成「${plan.targetText}」（无自动产出，请 DM 按活动奖励备注手动发放）`;
}

export type DowntimeNoticeEventType = 'downtime_settled' | 'downtime_recalled';

/** 通知草稿：逐人逐日一条，经 downtime-notice 端点投递到通知中心（写入失败不回滚结算） */
export interface DowntimeNoticeDraft {
  characterId: string;
  eventType: DowntimeNoticeEventType;
  summary: string;
  link?: string;
}

/** 单日结算结果 → 玩家可读摘要（第 N 天 / 是否计入进度 / 原因） */
function daySummary(plan: DowntimePlan, day: number, result: { credited: boolean; reason: string | null; gpSpent: number; completed: boolean }): string {
  const label = `「${plan.targetText}」第 ${day} 天`;
  if (result.reason === 'overBudget') return `${label}：非休整超 16 小时，未计入进度`;
  if (result.reason === 'insufficientFunds') return `${label}：欠费（gp 不足），未计入进度`;
  if (result.completed) return `${label}：记 1 工日，计划完成（${progressText(plan)}）`;
  if (result.credited) return `${label}：记 1 工日（进度 ${progressText(plan)}）`;
  return result.gpSpent > 0 ? `${label}：计划已完成后扣费 ${result.gpSpent} gp` : `${label}：已按日结算`;
}

export interface SettleOutcome {
  notices: DowntimeNoticeDraft[];
  /** 运行态保存是否成功（本地写入失败时 false，调用方提示核对） */
  saved: boolean;
  /** DM 端展示用摘要 */
  summaries: string[];
}

/**
 * 午夜跨日结算：游戏时钟每跨过 0 点一次，全体隔离角色结算一天。
 * 一次推进跨多个午夜时逐日依次结算（settlePlanDays 内部虚拟余额逐日判定欠费）。
 */
export async function settleGameDays(crossings: number): Promise<SettleOutcome> {
  const days = Math.max(0, Math.floor(crossings));
  const notices: DowntimeNoticeDraft[] = [];
  const summaries: string[] = [];
  if (days === 0) return { notices, saved: true, summaries };

  const runtime = downtimeRuntimeStore.get();
  const isolations: Record<string, CharacterDowntimeState> = { ...(runtime.isolations ?? {}) };
  let changed = false;
  const planRequests: { characterId: string; characterName: string; planSnapshot: Record<string, unknown> }[] = [];

  for (const [characterId, state] of Object.entries(isolations)) {
    if (!state?.isolated) continue;
    const plan = state.plan;
    const active = plan?.status === 'active';
    const settledBefore = state.timerDays ?? 0;
    const nextState = advanceTimer(state, days);
    if (!active) {
      isolations[characterId] = nextState;
      changed = true;
      continue;
    }
    const char = characterStore.get(characterId);
    if (!char) continue;
    const settlement = settlePlanDays(nextState.entries, settledBefore + 1, days, plan!, char.currency?.gp ?? 0);

    if (settlement.totalGpSpent > 0) {
      characterStore.update(characterId, {
        currency: { ...char.currency, gp: Math.max(0, (char.currency?.gp ?? 0) - settlement.totalGpSpent) },
      });
      pushCharacterLog(characterId, {
        category: 'item',
        kind: 'downtime_cost',
        title: `休整支出 ${settlement.totalGpSpent} gp`,
        detail: `${plan!.targetText}（${days} 天）`,
      });
    }
    if (settlement.results.some(r => r.reason === 'insufficientFunds')) {
      pushCharacterLog(characterId, {
        category: 'growth',
        kind: 'downtime_fund_short',
        title: '休整支出欠费',
        detail: `${plan!.targetText} 每日 ${plan!.dailyCostGp ?? 0} gp`,
      });
    }

    let finalPlan = settlement.finalPlan;
    if (settlement.needsRecuperationCheck) {
      finalPlan = { ...finalPlan, recuperationPending: true };
      const hint = '建议在圆桌发起休养检定（如体质豁免 DC15），通过后选择恢复效果';
      summaries.push(`${char.name} 休养满 ${RECUPERATION_TRIGGER_WORKDAYS} 工日，效果选择已解锁（${hint}）`);
      pushCharacterLog(characterId, {
        category: 'growth',
        kind: 'downtime_check_due',
        title: '休养检定点：效果选择已解锁',
        detail: hint,
      });
    }
    if (settlement.completed) {
      summaries.push(applyPlanCompletion(characterId, finalPlan));
    }

    // 逐日通知：每天一条结果消息送通知中心（requirements R4.2/R4.3）；进度取当日结算后的计划快照
    settlement.results.forEach((r, i) => {
      notices.push({
        characterId,
        eventType: 'downtime_settled',
        summary: daySummary(r.plan, settledBefore + 1 + i, r),
        link: '/player/table',
      });
    });

    const credited = settlement.results.filter(r => r.credited).length;
    summaries.unshift(`${char.name}：+${credited}/${days} 工日（${plan!.targetText} ${progressText(finalPlan)}）`);

    isolations[characterId] = {
      ...nextState,
      plan: settlement.completed ? undefined : finalPlan,
      planHistory: [
        ...(nextState.planHistory ?? []),
        ...(settlement.completed ? [finalPlan] : []),
      ],
    };
    changed = true;

    // 第 2 天规划任务（requirements R5）：计划激活后的首次过夜结算仍未完成 → 信箱询问继续/换活动。
    // 持续型（ongoing）无完成目标，每天都会结算，询问会变成每日打扰，跳过；已完成的走完成归档无需询问。
    if (!plan!.ongoing && settledBefore === 0 && !settlement.completed) {
      planRequests.push({
        characterId,
        characterName: char.name,
        planSnapshot: { ...finalPlan } as Record<string, unknown>,
      });
    }
  }

  if (!changed) return { notices, saved: true, summaries };
  let saved = true;
  try {
    downtimeRuntimeStore.update({ isolations });
  } catch {
    saved = false;
  }
  await pushNoticesBestEffort(notices);
  // 规划请求逐角色投递，尽力而为（服务端同角色 pending 去重 409；失败不阻断结算）
  for (const item of planRequests) {
    try {
      await pushPlanRequest(item);
    } catch (e) {
      console.error('[downtime] 规划任务投递失败', e);
    }
  }
  return { notices, saved, summaries };
}

/**
 * DM 收回某角色的休整期入口（提前结算）：
 * 结算 ongoing 日（settlePlanDay 判定是否计入进度）→ 计划撤回/完成归档 → 释放隔离 → 删除邀请 → 通知玩家。
 * 无进行中计划时仅删除邀请并通知收回。
 */
export async function settleCharacterEarly(characterId: string): Promise<SettleOutcome> {
  const notices: DowntimeNoticeDraft[] = [];
  const summaries: string[] = [];
  const runtime = downtimeRuntimeStore.get();
  const state = runtime.isolations?.[characterId];
  const char = characterStore.get(characterId);
  const charName = char?.name ?? '角色';
  const isolations: Record<string, CharacterDowntimeState> = { ...(runtime.isolations ?? {}) };

  const plan = state?.plan;
  if (state && plan?.status === 'active') {
    const day = (state.timerDays ?? 0) + 1;
    const res = settlePlanDay({
      entries: state.entries ?? [],
      day,
      plan,
      characterGp: char?.currency?.gp ?? 0,
    });
    if (char && res.gpSpent > 0) {
      characterStore.update(characterId, {
        currency: { ...char.currency, gp: Math.max(0, (char.currency?.gp ?? 0) - res.gpSpent) },
      });
    }
    if (res.completed) {
      summaries.push(applyPlanCompletion(characterId, res.plan));
      isolations[characterId] = {
        ...state,
        isolated: false,
        plan: undefined,
        planHistory: [...(state.planHistory ?? []), res.plan],
      };
    } else {
      const countedNote = res.credited ? '当日计入' : res.reason === 'overBudget' ? '当日超 16h 未计入' : '当日欠费未计入';
      summaries.push(`${charName} 计划撤回（${countedNote}，保留 ${progressText(res.plan)}）`);
      isolations[characterId] = {
        ...state,
        isolated: false,
        plan: undefined,
        planHistory: [...(state.planHistory ?? []), { ...res.plan, status: 'revoked' as const }],
      };
    }
    notices.push({
      characterId,
      eventType: 'downtime_recalled',
      summary: `休整期入口已收回：${charName} ${res.completed ? '计划完成' : `计划撤回（${progressText(res.plan)}）`}`,
      link: '/player/table',
    });
  } else {
    if (state) {
      isolations[characterId] = { ...state, isolated: false, plan: undefined };
    }
    notices.push({
      characterId,
      eventType: 'downtime_recalled',
      summary: `休整期入口已收回：${charName}（无进行中活动）`,
      link: '/player/table',
    });
  }

  const invitations = { ...(runtime.invitations ?? {}) };
  delete invitations[characterId];
  let saved = true;
  try {
    downtimeRuntimeStore.update({ isolations, invitations });
  } catch {
    saved = false;
  }
  await pushNoticesBestEffort(notices);
  return { notices, saved, summaries };
}

/** 通知投递：尽力而为，失败仅记日志（通知是结算的附属产物） */
async function pushNoticesBestEffort(notices: DowntimeNoticeDraft[]): Promise<void> {
  if (notices.length === 0) return;
  try {
    await pushDowntimeNotices({ notices });
  } catch (e) {
    console.error('[downtime] 结算通知投递失败', e);
  }
}
