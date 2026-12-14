// 合并轮询接口（V9-4）：一次响应返回增量通知 + 下一游标 + 未读计数
// 游标格式 `${created_at}:${id}`，与圆桌信箱一致（D1 无元组比较，落地为 (created_at > a) OR (created_at = a AND id > b)）
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, type Env } from '../../_utils';
import { toApiNotification } from './_shared';

interface EnvWithDb extends Env {
  DB: D1Database;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export async function onRequestGet(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');

  const url = new URL(request.url);
  const afterRaw = url.searchParams.get('after') || '';
  const limitRaw = parseInt(url.searchParams.get('limit') || '', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, limitRaw), MAX_LIMIT) : DEFAULT_LIMIT;

  // 游标解析：失败（空/格式错）从头拉最近 limit 条（与 inbox.ts 先例一致）
  let afterTs: number | null = null;
  let afterId = '';
  if (afterRaw) {
    const idx = afterRaw.indexOf(':');
    if (idx > 0) {
      const ts = parseInt(afterRaw.slice(0, idx), 10);
      if (Number.isFinite(ts) && ts > 0) {
        afterTs = ts;
        afterId = afterRaw.slice(idx + 1);
      }
    }
  }

  const select = afterTs === null
    ? env.DB
        .prepare(
          `SELECT * FROM notifications WHERE recipient_id = ?
           ORDER BY created_at DESC, id DESC LIMIT ?`
        )
        .bind(auth.sub, limit)
    : env.DB
        .prepare(
          `SELECT * FROM notifications WHERE recipient_id = ?
             AND (created_at > ? OR (created_at = ? AND id > ?))
           ORDER BY created_at DESC, id DESC LIMIT ?`
        )
        .bind(auth.sub, afterTs, afterTs, afterId, limit);

  const [result, countRow] = await Promise.all([
    select.all<any>(),
    env.DB
      .prepare('SELECT COUNT(*) AS n FROM notifications WHERE recipient_id = ? AND read_at IS NULL')
      .bind(auth.sub)
      .first<{ n: number }>(),
  ]);

  const rows = (result.results ?? []) as any[];
  // 拉取按倒序取最近，返回给前端按时间正序排列
  const ordered = [...rows].reverse();
  const notifications = ordered.map(toApiNotification);
  const last = notifications[notifications.length - 1];
  const cursor = last ? `${last.createdAt}:${last.id}` : afterRaw;

  return jsonResponse({ notifications, cursor, unreadCount: countRow?.n ?? 0 });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
