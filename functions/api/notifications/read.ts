// 已读接口（V9-4）：单条 ids / 全部 all 置 read_at
// 已读状态在服务端行上存储，跨设备由下一次轮询自然一致
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, readJsonBody, now, type Env } from '../../_utils';

interface EnvWithDb extends Env {
  DB: D1Database;
}

interface ReadBody {
  ids?: string[];
  all?: boolean;
  campaignId?: string;
}

const MAX_IDS = 100;

export async function onRequestPost(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');

  const body = await readJsonBody<ReadBody>(request);
  if (!body) return errorResponse(400, '请求体格式错误');

  const ts = now();

  if (body.all) {
    // 全部已读：仅当前账号（可限定团组），只翻未读行
    if (body.campaignId) {
      const r = await env.DB
        .prepare('UPDATE notifications SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL AND campaign_id = ?')
        .bind(ts, auth.sub, body.campaignId)
        .run();
      return jsonResponse({ updated: r.meta?.changes ?? 0 });
    }
    const r = await env.DB
      .prepare('UPDATE notifications SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL')
      .bind(ts, auth.sub)
      .run();
    return jsonResponse({ updated: r.meta?.changes ?? 0 });
  }

  if (Array.isArray(body.ids) && body.ids.length > 0) {
    // 单条/批量已读：ids 限定在请求者本人的未读通知上，越权 id 静默零行
    const ids = body.ids.slice(0, MAX_IDS);
    const r = await env.DB
      .prepare(
        `UPDATE notifications SET read_at = ?
         WHERE recipient_id = ? AND read_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`
      )
      .bind(ts, auth.sub, ...ids)
      .run();
    return jsonResponse({ updated: r.meta?.changes ?? 0 });
  }

  return errorResponse(400, '需要 ids 或 all 参数');
}

export function onRequestOptions(): Response {
  return handleOptions();
}
