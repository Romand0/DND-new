import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
  now,
  decodePathParam,
} from '../../../../_utils';
import {
  isCampaignDM,
  loadSubmission,
  publishSubmission,
  recordWorkshopEvent,
  validatePayload,
} from '../../_shared';

// POST /api/workshop/drafts/:id/publish —— DM 直发草稿
export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!isCampaignDM(ctx, auth)) return errorResponse(403, '需要团组 DM 权限');

  const id = decodePathParam(params.id);
  const submission = await loadSubmission(env, ctx.campaignId, id);
  if (!submission) return errorResponse(404, '提交不存在');
  if (submission.status === 'published') return jsonResponse(submission);
  if (submission.status !== 'draft') {
    return errorResponse(409, '只有草稿可以直接发布');
  }

  const errors = validatePayload(submission.kind, submission.payload);
  if (errors.length > 0) {
    return jsonResponse({ error: '内容校验失败', fields: errors }, 400);
  }

  try {
    const timestamp = now();
    const published = await publishSubmission(env, submission, auth.sub, null, timestamp);
    await recordWorkshopEvent(env, {
      campaignId: ctx.campaignId,
      submissionId: id,
      targetId: submission.targetId,
      kind: submission.kind,
      eventType: 'published',
      actorId: auth.sub,
      recipientId: submission.authorId,
      summary: submission.title,
      timestamp,
    });
    return jsonResponse(published);
  } catch (e: any) {
    return errorResponse(500, e.message || '发布失败');
  }
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
