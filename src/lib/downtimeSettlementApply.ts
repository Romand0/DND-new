// 休整推进结算共享编排：StoryNowBar（剧情工作台）与 DM 圆桌休整期面板共用。
// 职责：团队休整推进 → 全体隔离角色独立计时器推进 + 逐日结算（进度/扣费/休养解锁/完成产出落账）+ 剧情弧保存。
// 纯编排层：不持有 React 状态，不负责 UI 提示；扣费/熟练项/装备发放直接走 characterStore（DM 端写权限）。
import type { CharacterDowntimeState, DowntimePlan, StoryArc, StoryScene } from '@/types/story';
import { advanceTimer } from '@/data/downtimeBudget';
import { settlePlanDays, RECUPERATION_TRIGGER_WORKDAYS } from '@/data/downtimeSettlement';
import { pushCharacterLog } from '@/lib/characterLog';
import { updateScene } from '@/lib/storyModel';
import { characterStore } from '@/data/characterStore';
import { equipmentStore } from '@/data/equipmentStore';
import storyStore from '@/data/storyStore';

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

export interface DowntimeAdvanceResult {
  summaries: string[];
  /** 剧情弧保存是否成功（409 冲突时 false，调用方提示刷新） */
  saved: boolean;
}

/** 休整推进结算：全体隔离角色独立计时器推进 + 逐日结算计划（进度/扣费/休养触发/完成产出）并保存剧情弧 */
export async function applyDowntimeAdvance(
  arc: StoryArc,
  scene: StoryScene,
  days: number,
): Promise<DowntimeAdvanceResult> {
  const dt = scene.downtimeInfo ?? {};
  const isolations: Record<string, CharacterDowntimeState> = { ...(dt.isolations ?? {}) };
  const summaries: string[] = [];
  let changed = false;

  for (const [characterId, state] of Object.entries(isolations)) {
    if (!state?.isolated) continue;
    const plan = state.plan;
    const active = plan?.status === 'active';
    const nextState = advanceTimer(state, days);
    if (!active) {
      isolations[characterId] = nextState;
      changed = true;
      continue;
    }
    const char = characterStore.get(characterId);
    if (!char) continue;
    const settlement = settlePlanDays(nextState.entries, (state.timerDays ?? 0) + 1, days, plan!, char.currency?.gp ?? 0);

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
      summaries.push(`${char.name} 休整支出欠费（gp 不足），欠费日 0 进度`);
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
      // 检定提示取自活动预置（plan 不冗余存 checkKind/dc）
      const activity = (dt.activities ?? []).find(a => a?.id === plan!.activityId);
      const hint = activity?.checkKind
        ? `建议检定：${activity.checkKind}${activity.dc ? ` DC${activity.dc}` : ''}`
        : '可在圆桌发起检定';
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

    const credited = settlement.results.filter(r => r.credited).length;
    summaries.unshift(`${char.name}：+${credited}/${days} 工日（${plan!.targetText} ${finalPlan.progressWorkdays}/${finalPlan.workdayCost}）`);

    isolations[characterId] = {
      ...nextState,
      plan: settlement.completed ? undefined : finalPlan,
      planHistory: [
        ...(nextState.planHistory ?? []),
        ...(settlement.completed ? [finalPlan] : []),
      ],
    };
    changed = true;
  }

  if (!changed) return { summaries, saved: true };
  const nextArc = updateScene(arc, scene.id, { downtimeInfo: { ...dt, isolations } });
  try {
    await storyStore.saveArc(nextArc);
    return { summaries, saved: true };
  } catch (e: any) {
    return { summaries, saved: false };
  }
}
