// 通知偏好（V9-4）：每账号总开关 + 静音事件类型
// 写入端过滤语义：偏好变更只影响新事件写入，已落库通知保留可查看、可已读
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, readJsonBody, now, type Env } from '../../_utils';
import { isNotificationEventType, NOTIFICATION_EVENT_TYPES } from './_writer';

interface EnvWithDb extends Env {
  DB: D1Database;
}

interface PrefsBody {
  enabled?: boolean;
  mutedTypes?: string[];
}

export async function onRequestGet(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');

  const row = await env.DB
    .prepare('SELECT enabled, muted_types FROM notification_prefs WHERE user_id = ?')
    .bind(auth.sub)
    .first<{ enabled: number; muted_types: string }>();

  // 无行时返回默认值（全开、无静音），前端据此渲染
  let muted: string[] = [];
  if (row) {
    try { muted = JSON.parse(row.muted_types || '[]'); } catch { muted = []; }
  }
  return jsonResponse({ enabled: row ? row.enabled === 1 : true, mutedTypes: muted });
}

export async function onRequestPatch(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');

  const body = await readJsonBody<PrefsBody>(request);
  if (!body) return errorResponse(400, '请求体格式错误');

  const enabled = body.enabled === undefined ? true : body.enabled === true;
  let mutedTypes: string[] = [];
  if (body.mutedTypes !== undefined) {
    if (!Array.isArray(body.mutedTypes)) return errorResponse(400, 'mutedTypes 必须为数组');
    const invalid = body.mutedTypes.filter((t) => !isNotificationEventType(t));
    if (invalid.length) return errorResponse(400, `未知的事件类型: ${invalid.join(', ')}`);
    mutedTypes = [...new Set(body.mutedTypes as string[])];
  }

  await env.DB
    .prepare(
      `INSERT INTO notification_prefs (user_id, enabled, muted_types, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET enabled = excluded.enabled, muted_types = excluded.muted_types, updated_at = excluded.updated_at`
    )
    .bind(auth.sub, enabled ? 1 : 0, JSON.stringify(mutedTypes), now())
    .run();

  return jsonResponse({ enabled, mutedTypes, total: NOTIFICATION_EVENT_TYPES.length });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
