// 通知中心分页列表（V9-4）：倒序分页 + 事件类型 / 仅未读 / 团组过滤
// 恒定按 recipient_id = 请求者裁剪（v0.9 跨任务约束：权限过滤在服务端）
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, type Env } from '../../_utils';
import { toApiNotification } from './_shared';
import { resolveTaskPending } from './_taskState';

interface EnvWithDb extends Env {
  DB: D1Database;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export async function onRequestGet(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');

  const url = new URL(request.url);
  const limitRaw = parseInt(url.searchParams.get('limit') || '', 10);
  const offsetRaw = parseInt(url.searchParams.get('offset') || '', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, limitRaw), MAX_LIMIT) : DEFAULT_LIMIT;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
  const unreadOnly = url.searchParams.get('unread') === '1';
  const eventType = url.searchParams.get('type') || '';
  const campaignId = url.searchParams.get('campaignId') || '';

  const where = ['recipient_id = ?'];
  const binds: any[] = [auth.sub];
  if (unreadOnly) {
    where.push('read_at IS NULL');
  }
  if (eventType) {
    where.push('event_type = ?');
    binds.push(eventType);
  }
  if (campaignId) {
    where.push('campaign_id = ?');
    binds.push(campaignId);
  }

  try {
    const result = await env.DB
      .prepare(
        `SELECT * FROM notifications WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
      )
      .bind(...binds, limit, offset)
      .all<any>();
    const notifications = ((result.results ?? []) as any[]).map((row) => toApiNotification(row));
    // 任务类通知补充源表实时状态（红点/跳转按钮依赖 taskPending）
    const taskRows = ((result.results ?? []) as any[]).filter((row) => row.event_type && row.source_id);
    const pendingMap = taskRows.length ? await resolveTaskPending(env, taskRows) : new Map<string, boolean>();
    if (pendingMap.size > 0) {
      for (const item of notifications) {
        const pending = pendingMap.get(item.id);
        if (pending !== undefined) item.taskPending = pending;
      }
    }
    return jsonResponse({ notifications });
  } catch (e: any) {
    return errorResponse(500, e.message || '数据库查询失败');
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
