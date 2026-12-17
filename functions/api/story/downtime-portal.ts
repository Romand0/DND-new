// 休整期入口投影：玩家侧唯一剧情数据通道（GET /api/story 对玩家返回空数组，入口页从这里取公开子集）。
// 返回：当前休整场景的 portalOpen + 活动公开字段 + 玩家绑定角色的计划状态。
// 权限：登录 + 团组成员；活动列表只投影公开字段，DM 私记（rewardNote/taskMessageIds）不外发。
import { authenticateRequest, errorResponse, getCampaignContext, jsonResponse, handleOptions } from '../../_utils';

const STORY_KIND = 'story';
const STORY_NOW_KIND = 'story-now';

interface SceneLike {
  id: string;
  sceneType?: string;
  title?: string;
  location?: { name?: string };
  downtimeInfo?: any;
}

export async function onRequestGet(context: { request: Request; env: any }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse('非该团组成员', 403);

  try {
    // 当前帷幕游标（singleton artifact）
    const nowRow = await env.DB
      .prepare('SELECT data FROM campaign_artifacts WHERE campaign_id = ? AND kind = ? AND id = ?')
      .bind(ctx.campaignId, STORY_NOW_KIND, 'singleton')
      .first<{ data: string }>();
    let sceneId = '';
    if (nowRow?.data) {
      try {
        const parsed = JSON.parse(nowRow.data);
        if (typeof parsed?.sceneId === 'string') sceneId = parsed.sceneId;
      } catch { /* 坏数据按无游标处理 */ }
    }

    const empty = { portalOpen: false, scene: null, activities: [], plans: [], planHistory: [] };
    if (!sceneId) return jsonResponse(empty);

    const arcsResult = await env.DB
      .prepare('SELECT id, data, updated_at FROM campaign_artifacts WHERE campaign_id = ? AND kind = ?')
      .bind(ctx.campaignId, STORY_KIND)
      .all();
    let scene: SceneLike | null = null;
    for (const row of arcsResult.results || []) {
      try {
        const arc = JSON.parse(row.data);
        for (const ch of arc?.chapters ?? []) {
          const found = (ch.scenes ?? []).find((s: any) => s?.id === sceneId);
          if (found) { scene = found; break; }
        }
      } catch { continue; }
      if (scene) break;
    }
    if (!scene || scene.sceneType !== 'downtime') return jsonResponse(empty);

    const downtime = scene.downtimeInfo ?? {};
    const portalOpen = downtime.portalOpen === true;
    const activities = (Array.isArray(downtime.activities) ? downtime.activities : []).map((a: any) => ({
      id: a.id,
      label: a.label,
      kind: a.kind ?? 'crafting',
      targetText: a.targetText ?? '',
      costDays: a.costDays ?? 0,
      dailyCostGp: a.dailyCostGp ?? 0,
      checkKind: a.checkKind,
      dc: a.dc,
    }));

    // 玩家绑定角色（限本团组）
    const boundResult = await env.DB
      .prepare(
        `SELECT c.id, c.name FROM user_characters uc
         JOIN characters c ON c.id = uc.character_id
         WHERE uc.user_id = ? AND c.campaign_id = ?`
      )
      .bind(auth.sub, ctx.campaignId)
      .all();

    const plans: any[] = [];
    const planHistory: any[] = [];
    for (const row of boundResult.results || []) {
      const state = downtime.isolations?.[row.id];
      if (state?.plan) plans.push({ characterId: row.id, characterName: row.name, ...state.plan });
      for (const p of state?.planHistory ?? []) planHistory.push({ characterId: row.id, characterName: row.name, ...p });
    }

    return jsonResponse({
      portalOpen,
      scene: {
        sceneId,
        title: scene.title ?? '',
        locationName: scene.location?.name ?? '',
        days: downtime.days ?? 0,
      },
      activities,
      plans,
      planHistory,
    });
  } catch (e: any) {
    return errorResponse(e.message || '投影失败', 500);
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
