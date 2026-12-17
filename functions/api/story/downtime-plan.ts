// 休整计划声明：玩家从开放活动列表择取一项（POST /api/story/downtime-plan）。
// 权限：登录 + 角色绑定 + portalOpen + 活动存在且角色在承担名单。
// 四类即时生效（profession/recuperation/training/scrollScribing）；crafting 一律走 decision-request 审批，端点拒绝直接激活。
// 服务端权威 patch 剧情弧 isolations：声明即进入隔离态开始独立计时。
import { authenticateRequest, errorResponse, getCampaignContext, jsonResponse, handleOptions, readJsonBody } from '../../_utils';

const STORY_KIND = 'story';
const STORY_NOW_KIND = 'story-now';
const NO_APPROVAL_KINDS = ['profession', 'recuperation', 'training', 'scrollScribing'];
const OCCUPYING_STATUSES = ['pendingApproval', 'active'];

function nowMs(): number {
  return Date.now();
}

async function findScene(env: any, campaignId: string, sceneId: string): Promise<any> {
  const arcsResult = await env.DB
    .prepare('SELECT id, data, updated_at FROM campaign_artifacts WHERE campaign_id = ? AND kind = ?')
    .bind(campaignId, STORY_KIND)
    .all();
  for (const row of arcsResult.results || []) {
    try {
      const arc = JSON.parse(row.data);
      for (const ch of arc?.chapters ?? []) {
        const found = (ch.scenes ?? []).find((s: any) => s?.id === sceneId);
        if (found) return { row, scene: found };
      }
    } catch { continue; }
  }
  return null;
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
    // 当前帷幕 → 休整场景
    const nowRow = await env.DB
      .prepare('SELECT data FROM campaign_artifacts WHERE campaign_id = ? AND kind = ? AND id = ?')
      .bind(ctx.campaignId, STORY_NOW_KIND, 'singleton')
      .first<{ data: string }>();
    let sceneId = '';
    if (nowRow?.data) {
      try { sceneId = JSON.parse(nowRow.data)?.sceneId ?? ''; } catch { /* no-op */ }
    }
    if (!sceneId) return errorResponse('当前没有进行中的场景', 409);

    const found = await findScene(env, ctx.campaignId, sceneId);
    if (!found) return errorResponse('当前场景不存在', 404);
    const { row, scene } = found;
    if (scene?.sceneType !== 'downtime') return errorResponse('当前场景不是休整场景', 409);
    const downtime = scene.downtimeInfo ?? {};
    if (downtime.portalOpen !== true) return errorResponse('休整期入口未开放', 403);

    const activity = (downtime.activities ?? []).find((a: any) => a?.id === activityId);
    if (!activity) return errorResponse('活动不存在或已下架', 404);
    const kind = activity.kind ?? 'crafting';
    if (!NO_APPROVAL_KINDS.includes(kind)) {
      return errorResponse('该活动需要 DM 审批，请走审批声明通道', 409);
    }
    const assignees: string[] = activity.assigneeCharacterIds ?? [];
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
    const isolations = downtime.isolations ?? {};
    const existing = isolations[characterId];
    const existingPlan = existing?.plan;
    if (existingPlan && OCCUPYING_STATUSES.includes(existingPlan.status)) {
      return errorResponse('已有进行中的休整计划', 409);
    }

    const plan = {
      activityId,
      kind,
      targetText: targetText || String(activity.targetText ?? activity.label ?? ''),
      ...(effectiveItemId ? { targetItemId: effectiveItemId } : {}),
      ...(targetProficiencyName ? { targetProficiencyName } : {}),
      ...(targetProficiencyName && targetProficiencyKind ? { targetProficiencyKind } : {}),
      workdayCost: Math.max(0, Math.round(Number(activity.costDays) || 0)),
      ...(Number(activity.dailyCostGp) > 0 ? { dailyCostGp: Math.round(Number(activity.dailyCostGp)) } : {}),
      progressWorkdays: 0,
      recuperationCounter: 0,
      recuperationPending: false,
      declaredAt: nowMs(),
      status: 'active',
    };

    const nextState = {
      characterId,
      isolated: true,
      timerDays: existing?.timerDays ?? 0,
      entries: Array.isArray(existing?.entries) ? existing.entries : [],
      plan,
      ...(Array.isArray(existing?.planHistory) ? { planHistory: existing.planHistory } : {}),
    };
    const nextDowntime = {
      ...downtime,
      isolations: { ...isolations, [characterId]: nextState },
    };
    const nextScene = { ...scene, downtimeInfo: nextDowntime };
    const nextArcData = (() => {
      const arc = JSON.parse(row.data);
      for (const ch of arc.chapters ?? []) {
        const idx = (ch.scenes ?? []).findIndex((s: any) => s?.id === sceneId);
        if (idx >= 0) { ch.scenes[idx] = nextScene; break; }
      }
      arc.updatedAt = nowMs();
      return arc;
    })();

    const ts = nowMs();
    await env.DB
      .prepare(
        `UPDATE campaign_artifacts SET data = ?, updated_at = ? WHERE campaign_id = ? AND kind = ? AND id = ?`
      )
      .bind(JSON.stringify(nextArcData), ts, ctx.campaignId, STORY_KIND, row.id)
      .run();

    return jsonResponse({ ok: true, plan });
  } catch (e: any) {
    return errorResponse(e.message || '声明失败', 500);
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
