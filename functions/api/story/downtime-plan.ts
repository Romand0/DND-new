// 休整计划声明：玩家从开放活动库择取一项（POST /api/story/downtime-plan）。
// 权限：登录 + 角色绑定 + 该角色存在休整入口邀请 + 活动存在且角色在承担名单。
// 四类即时生效（profession/recuperation/training/scrollScribing）；crafting 一律走 decision-request 审批，端点拒绝直接激活。
// 服务端权威写运行态 isolations（downtime-state 单例）：声明即进入隔离态，以当天为第 1 天（timerDays/entries 归零）。
import { authenticateRequest, errorResponse, getCampaignContext, jsonResponse, handleOptions, readJsonBody } from '../../_utils';
import { loadDowntimeSnapshot, writeDowntimeState } from './_downtime';

const NO_APPROVAL_KINDS = ['profession', 'recuperation', 'training', 'scrollScribing'];
const OCCUPYING_STATUSES = ['pendingApproval', 'active'];

function nowMs(): number {
  return Date.now();
}

export async function onRequestPost(context: { request: Request; env: any }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse('非该团组成员', 403);

  const body = await readJsonBody(request);
  if (!body) return errorResponse('请求体无效', 400);
  const characterId = typeof body.characterId === 'string' ? body.characterId.trim() : '';
  const activityId = typeof body.activityId === 'string' ? body.activityId.trim() : '';
  if (!characterId || !activityId) return errorResponse('缺少角色卡或活动', 400);
  // 玩家侧目标择取：training 需要具体语言/工具名；scrollScribing 需要卷轴条目；DM 预置 targetItemId 时以预置为准
  const targetText = typeof body.targetText === 'string' ? body.targetText.trim().slice(0, 100) : '';
  const targetItemId = typeof body.targetItemId === 'string' ? body.targetItemId.trim() : '';
  const targetProficiencyName = typeof body.targetProficiencyName === 'string' ? body.targetProficiencyName.trim().slice(0, 50) : '';
  const targetProficiencyKind = body.targetProficiencyKind === 'tools' || body.targetProficiencyKind === 'languages'
    ? body.targetProficiencyKind
    : undefined;
  // 继续以前的活动：沿用历史计划累计进度（钳制在 0..workdayCost，最终上限以活动 costDays 复核）
  const continueProgress = Number.isFinite(Number(body.continueProgress))
    ? Math.max(0, Math.round(Number(body.continueProgress)))
    : 0;

  // 角色绑定 + 角色在团组
  const bound = await env.DB
    .prepare('SELECT 1 AS ok FROM user_characters WHERE user_id = ? AND character_id = ?')
    .bind(auth.sub, characterId)
    .first<{ ok: number }>();
  if (!bound?.ok) return errorResponse('只能以自己的角色卡声明', 403);
  const charRow = await env.DB
    .prepare('SELECT id FROM characters WHERE id = ? AND campaign_id = ?')
    .bind(characterId, ctx.campaignId)
    .first<{ id: string }>();
  if (!charRow) return errorResponse('角色不在当前团组', 403);

  try {
    const snapshot = await loadDowntimeSnapshot(env, ctx.campaignId);
    // 入口校验：该角色必须存在未收回的休整期入口邀请（按角色投送，全局开关已废弃）
    if (!snapshot.invitations?.[characterId]) return errorResponse('休整期入口未对你的角色开放，请等待 DM 投送', 403);

    const activity = snapshot.activities.find((a: any) => a?.id === activityId);
    if (!activity) return errorResponse('活动不存在或已下架', 404);
    const kind = activity.kind ?? 'crafting';
    if (!NO_APPROVAL_KINDS.includes(kind)) {
      return errorResponse('该活动需要 DM 审批，请走审批声明通道', 409);
    }
    const assignees: string[] = Array.isArray(activity.assigneeCharacterIds) ? activity.assigneeCharacterIds : [];
    if (assignees.length > 0 && !assignees.includes(characterId)) {
      return errorResponse('该活动未开放给你', 403);
    }

    // 目标确定：DM 预置 targetItemId 优先；training 必须有熟练项点名
    const effectiveItemId = activity.targetItemId || targetItemId;
    if (kind === 'training' && !targetProficiencyName) {
      return errorResponse('训练需指定语言或工具名', 400);
    }
    if (kind === 'scrollScribing' && !effectiveItemId) {
      return errorResponse('抄录卷轴需选定卷轴', 400);
    }

    // 单计划占用：pendingApproval/active 算占用，revoked/completed 释放
    const isolations = snapshot.isolations ?? {};
    const existing = isolations[characterId];
    const existingPlan = existing?.plan;
    if (existingPlan && OCCUPYING_STATUSES.includes(existingPlan.status)) {
      return errorResponse('已有进行中的休整计划', 409);
    }

    const workdayCost = Math.max(0, Math.round(Number(activity.costDays) || 0));
    const initialProgress = Math.min(continueProgress, workdayCost);

    const plan = {
      activityId,
      kind,
      targetText: targetText || String(activity.targetText ?? activity.label ?? ''),
      ...(effectiveItemId ? { targetItemId: effectiveItemId } : {}),
      ...(targetProficiencyName ? { targetProficiencyName } : {}),
      ...(targetProficiencyName && targetProficiencyKind ? { targetProficiencyKind } : {}),
      workdayCost,
      ...(Number(activity.dailyCostGp) > 0 ? { dailyCostGp: Math.round(Number(activity.dailyCostGp)) } : {}),
      progressWorkdays: initialProgress,
      recuperationCounter: 0,
      recuperationPending: false,
      declaredAt: nowMs(),
      status: 'active',
    };

    // 全新计时：以声明当天为第 1 天（timerDays/entries 归零；planHistory 保留供后续继续）
    const nextState = {
      characterId,
      isolated: true,
      timerDays: 0,
      entries: [],
      plan,
      ...(Array.isArray(existing?.planHistory) ? { planHistory: existing.planHistory } : {}),
    };

    await writeDowntimeState(env, ctx.campaignId, auth.sub, {
      invitations: snapshot.invitations,
      isolations: { ...isolations, [characterId]: nextState },
      dispatches: snapshot.dispatches,
    });

    return jsonResponse({ ok: true, plan });
  } catch (e: any) {
    return errorResponse(e.message || '声明失败', 500);
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
