import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
  readJsonBody,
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

// POST /api/workshop/submissions/:id/review —— DM 批准或驳回待审提案
export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!isCampaignDM(ctx, auth)) return errorResponse(403, '需要团组 DM 权限');

  const body: any = await readJsonBody(request);
  const action = body?.action;
  if (action !== 'approve' && action !== 'reject') {
    return errorResponse(400, 'action 必须是 approve 或 reject');
  }
  const note = typeof body?.note === 'string' ? body.note.trim() : '';

  const id = decodePathParam(params.id);
  const submission = await loadSubmission(env, ctx.campaignId, id);
  if (!submission) return errorResponse(404, '提交不存在');

  // 幂等：重复批准/驳回返回当前状态
  if (submission.status === 'published') {
    if (action === 'approve') return jsonResponse(submission);
    return errorResponse(409, '已发布的提案不能驳回');
  }
  if (submission.status === 'rejected') {
    if (action === 'reject') return jsonResponse(submission);
    return errorResponse(409, '已驳回的提案不能直接批准，请提交新版本');
  }
  if (submission.status !== 'pending') {
    return errorResponse(409, '只有待审提案可以审核');
  }
  if (action === 'reject' && !note) {
    return errorResponse(400, '驳回必须填写审核意见');
  }

  const timestamp = now();

  if (action === 'reject') {
    await env.DB
      .prepare(
        `UPDATE workshop_submissions SET status = 'rejected', reviewer_id = ?, review_note = ?,
           reviewed_at = ?, updated_at = ?
         WHERE id = ? AND campaign_id = ? AND status = 'pending'`
      )
      .bind(auth.sub, note, timestamp, timestamp, id, ctx.campaignId)
      .run();
    const updated = await loadSubmission(env, ctx.campaignId, id);
    await recordWorkshopEvent(env, {
      campaignId: ctx.campaignId,
      submissionId: id,
      targetId: submission.targetId,
      kind: submission.kind,
      eventType: 'rejected',
      actorId: auth.sub,
      recipientId: submission.authorId,
      summary: note,
      timestamp,
    });
    return jsonResponse(updated);
  }

  const errors = validatePayload(submission.kind, submission.payload);
  if (errors.length > 0) {
    return jsonResponse({ error: '内容校验失败', fields: errors }, 400);
  }

  try {
    const published = await publishSubmission(
      env,
      submission,
      auth.sub,
      note || null,
      timestamp,
    );
    await recordWorkshopEvent(env, {
      campaignId: ctx.campaignId,
      submissionId: id,
      targetId: submission.targetId,
      kind: submission.kind,
      eventType: 'approved',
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
