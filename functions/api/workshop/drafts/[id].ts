import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
  readJsonBody,
  now,
  decodePathParam,
} from '../../../_utils';
import {
  canEditSubmission,
  isCampaignDM,
  loadSubmission,
} from '../_shared';

// GET /api/workshop/drafts/:id —— 提交详情（已发布对成员可见，其余仅作者/DM）
export async function onRequestGet(context: any): Promise<Response> {
  const { request, env, params } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const submission = await loadSubmission(env, ctx.campaignId, decodePathParam(params.id));
  if (!submission) return errorResponse(404, '提交不存在');
  if (
    submission.status !== 'published' &&
    submission.authorId !== auth.sub &&
    !isCampaignDM(ctx, auth)
  ) {
    return errorResponse(404, '提交不存在');
  }
  return jsonResponse(submission);
}

// PUT /api/workshop/drafts/:id —— 保存草稿（仅 draft 可编辑）
export async function onRequestPut(context: any): Promise<Response> {
  const { request, env, params } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const id = decodePathParam(params.id);
  const submission = await loadSubmission(env, ctx.campaignId, id);
  if (!submission) return errorResponse(404, '提交不存在');
  if (!canEditSubmission(submission, auth, ctx)) return errorResponse(403, '无权修改该草稿');
  if (submission.status !== 'draft') {
    return errorResponse(409, '只有草稿可以修改');
  }

  const body: any = await readJsonBody(request);
  if (!body) return errorResponse(400, '请求体为空');

  const title = body.title !== undefined
    ? String(body.title || '').trim() || submission.title
    : submission.title;
  const payload = body.payload !== undefined ? body.payload : submission.payload;
  const flowPayload = body.flowPayload !== undefined ? body.flowPayload : submission.flowPayload;
  const timestamp = now();

  try {
    await env.DB
      .prepare(
        `UPDATE workshop_submissions SET title = ?, payload = ?, flow_payload = ?, updated_at = ?
         WHERE id = ? AND campaign_id = ? AND status = 'draft'`
      )
      .bind(
        title,
        JSON.stringify(payload ?? {}),
        flowPayload ? JSON.stringify(flowPayload) : null,
        timestamp,
        id,
        ctx.campaignId,
      )
      .run();
    const updated = await loadSubmission(env, ctx.campaignId, id);
    return jsonResponse(updated);
  } catch (e: any) {
    return errorResponse(500, e.message || '保存草稿失败');
  }
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
