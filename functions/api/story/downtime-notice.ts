// 休整结算/入口通知投递（POST /api/story/downtime-notice）。
// 由结算编排（DM 端午夜结算 / 收回提前结算）与入口投送调用，把结果消息写入通知中心。
// 权限：登录 + 团组成员；玩家只能为本人绑定角色投递，站点管理员可为任意角色投递。
// 通知是附属产物：写失败返回 200 + pushed 计数由调用方感知，不阻断结算落账。
import { authenticateRequest, errorResponse, getCampaignContext, jsonResponse, handleOptions, readJsonBody } from '../../_utils';
import { pushNotificationsQuietly } from '../notifications/_writer';

const ALLOWED_EVENT_TYPES = ['downtime_settled', 'downtime_recalled', 'downtime_assigned'];

interface NoticeDraft {
  characterId: string;
  eventType: string;
  summary: string;
  link?: string;
}

export async function onRequestPost(context: { request: Request; env: any }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse('非该团组成员', 403);

  const body = await readJsonBody(request);
  const rawNotices: any[] = Array.isArray(body?.notices) ? body.notices : [];
  if (rawNotices.length === 0) return errorResponse('缺少通知内容', 400);
  if (rawNotices.length > 100) return errorResponse('单次投递条数超限', 400);

  const drafts: NoticeDraft[] = [];
  for (const n of rawNotices) {
    const characterId = typeof n?.characterId === 'string' ? n.characterId.trim() : '';
    const eventType = typeof n?.eventType === 'string' ? n.eventType : '';
    const summary = typeof n?.summary === 'string' ? n.summary.trim().slice(0, 200) : '';
    const link = typeof n?.link === 'string' && n.link.startsWith('/') ? n.link.slice(0, 200) : undefined;
    if (!characterId || !ALLOWED_EVENT_TYPES.includes(eventType) || !summary) continue;
    drafts.push({ characterId, eventType, summary, ...(link ? { link } : {}) });
  }
  if (drafts.length === 0) return errorResponse('通知内容无效', 400);

  try {
    // 角色必须在本团组；玩家投递范围限本人绑定角色
    const characterIds = [...new Set(drafts.map(d => d.characterId))];
    const bindPlaceholders = characterIds.map(() => '?').join(',');
    const charRows = await env.DB
      .prepare(`SELECT id FROM characters WHERE campaign_id = ? AND id IN (${bindPlaceholders})`)
      .bind(ctx.campaignId, ...characterIds)
      .all<{ id: string }>();
    const validIds = new Set((charRows.results ?? []).map(r => r.id));
    if (validIds.size === 0) return errorResponse('角色不在当前团组', 403);

    let allowed: Set<string>;
    if (auth.isAdmin) {
      allowed = validIds;
    } else {
      const boundResult = await env.DB
        .prepare(`SELECT character_id FROM user_characters WHERE user_id = ? AND character_id IN (${bindPlaceholders})`)
        .bind(auth.sub, ...characterIds)
        .all<{ character_id: string }>();
      allowed = new Set((boundResult.results ?? []).map(r => r.character_id));
    }
    const pushable = drafts.filter(d => allowed.has(d.characterId));
    if (pushable.length === 0) return errorResponse('只能为本人绑定的角色投递通知', 403);

    // 逐角色解析绑定账号 → 具体接收者行（通知写入端自我抑制 + 偏好过滤）
    const stmtDrafts: { campaignId: string; eventType: any; sourceType: string; sourceId: string; recipientIds: string[]; summary: string; link?: string }[] = [];
    for (const d of pushable) {
      const recipients = await env.DB
        .prepare('SELECT user_id FROM user_characters WHERE character_id = ?')
        .bind(d.characterId)
        .all<{ user_id: string }>();
      const recipientIds = (recipients.results ?? []).map(r => r.user_id);
      if (recipientIds.length === 0) continue;
      stmtDrafts.push({
        campaignId: ctx.campaignId,
        eventType: d.eventType,
        sourceType: 'downtime',
        sourceId: `${d.eventType}:${d.characterId}:${Date.now()}`,
        recipientIds,
        summary: d.summary,
        ...(d.link ? { link: d.link } : {}),
      });
    }

    const pushed = stmtDrafts.length > 0 ? await pushNotificationsQuietly(env, stmtDrafts as any) : 0;
    return jsonResponse({ ok: true, pushed });
  } catch (e: any) {
    return errorResponse(e.message || '通知投递失败', 500);
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
