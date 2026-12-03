import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
  now,
  decodePathParam,
} from '../../../../_utils';
import { loadSubmission } from '../../_shared';

// POST /api/workshop/drafts/:id/withdraw —— 作者撤回待审提案
export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const id = decodePathParam(params.id);
  const submission = await loadSubmission(env, ctx.campaignId, id);
  if (!submission) return errorResponse(404, '提交不存在');
  if (submission.authorId !== auth.sub) return errorResponse(403, '只有作者可以撤回');
  if (submission.status === 'withdrawn') return jsonResponse(submission);
  if (submission.status !== 'pending') {
    return errorResponse(409, '只有待审提案可以撤回');
  }

  const timestamp = now();
  await env.DB
    .prepare(
      `UPDATE workshop_submissions SET status = 'withdrawn', updated_at = ?
       WHERE id = ? AND campaign_id = ? AND status = 'pending'`
    )
    .bind(timestamp, id, ctx.campaignId)
    .run();
  const updated = await loadSubmission(env, ctx.campaignId, id);
  return jsonResponse(updated);
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
