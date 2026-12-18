// 休整期入口投影：玩家侧唯一休整数据通道（GET /api/story/downtime-portal）。
// 数据源：downtime-state（运行态单例）+ downtime-activity（活动库列表）；缺运行态行时回落旧休整场景。
// 权限：登录 + 团组成员；活动只投影公开字段（隐藏 rewardNote / taskMessageIds / 承担名单）。
// my 段：绑定角色视角的入口邀请 + 隔离态（桌面实时剩余时间由前端本地计算）。
import { authenticateRequest, errorResponse, getCampaignContext, jsonResponse, handleOptions } from '../../_utils';
import { loadDowntimeSnapshot, projectActivityForPortal } from './_downtime';

export async function onRequestGet(context: { request: Request; env: any }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse('非该团组成员', 403);

  try {
    const snapshot = await loadDowntimeSnapshot(env, ctx.campaignId);
    const activities = snapshot.activities.map(projectActivityForPortal);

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
    const my: any[] = [];
    let portalOpen = false;
    for (const row of boundResult.results || []) {
      const state = snapshot.isolations?.[row.id];
      if (state?.plan) plans.push({ characterId: row.id, characterName: row.name, ...state.plan });
      for (const p of state?.planHistory ?? []) planHistory.push({ characterId: row.id, characterName: row.name, ...p });
      const invitation = snapshot.invitations?.[row.id] ?? null;
      if (invitation) portalOpen = true;
      my.push({
        characterId: row.id,
        characterName: row.name,
        invitation: invitation ? { dispatchedAt: invitation.dispatchedAt } : null,
        isolation: state
          ? {
              timerDays: state.timerDays ?? 0,
              entries: Array.isArray(state.entries) ? state.entries : [],
              ...(state.plan ? { plan: state.plan } : {}),
              ...(Array.isArray(state.planHistory) ? { planHistory: state.planHistory } : {}),
            }
          : null,
      });
    }

    return jsonResponse({
      portalOpen,
      activities,
      plans,
      planHistory,
      my,
    });
  } catch (e: any) {
    return errorResponse(e.message || '投影失败', 500);
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
