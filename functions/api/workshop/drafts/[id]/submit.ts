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
  loadSubmission,
  recordWorkshopEvent,
  validatePayload,
} from '../../_shared';

// POST /api/workshop/drafts/:id/submit —— 提交待审；驳回/撤回后提交生成新版本
export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const id = decodePathParam(params.id);
  const submission = await loadSubmission(env, ctx.campaignId, id);
  if (!submission) return errorResponse(404, '提交不存在');
  if (submission.authorId !== auth.sub) return errorResponse(403, '只有作者可以提交');
  if (submission.status === 'pending') return jsonResponse(submission);
  if (submission.status === 'published') return errorResponse(409, '已发布的条目不能再次提交');

  const errors = validatePayload(submission.kind, submission.payload);
  if (errors.length > 0) {
    return jsonResponse({ error: '内容校验失败', fields: errors }, 400);
  }

  const timestamp = now();

  if (submission.status === 'draft') {
    await env.DB
      .prepare(
        `UPDATE workshop_submissions SET status = 'pending', submitted_at = ?, updated_at = ?
         WHERE id = ? AND campaign_id = ? AND status = 'draft'`
      )
      .bind(timestamp, timestamp, id, ctx.campaignId)
      .run();
    const updated = await loadSubmission(env, ctx.campaignId, id);
    await recordWorkshopEvent(env, {
      campaignId: ctx.campaignId,
      submissionId: id,
      targetId: submission.targetId,
      kind: submission.kind,
      eventType: 'submitted',
      actorId: auth.sub,
      summary: submission.title,
      timestamp,
    });
    return jsonResponse(updated);
  }

  // rejected / withdrawn：旧版本保持冻结，插入新的待审版本
  const newId = crypto.randomUUID();
  await env.DB
    .prepare(
      `INSERT INTO workshop_submissions
       (id, campaign_id, kind, target_id, seed_id, status, title, payload, flow_payload,
        author_id, revision_no, revision_of, submitted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      newId,
      ctx.campaignId,
      submission.kind,
      submission.targetId,
      submission.seedId,
      submission.title,
      JSON.stringify(submission.payload ?? {}),
      submission.flowPayload ? JSON.stringify(submission.flowPayload) : null,
      submission.authorId,
      submission.revisionNo + 1,
      submission.id,
      timestamp,
      timestamp,
      timestamp,
    )
    .run();
  const created = await loadSubmission(env, ctx.campaignId, newId);
  await recordWorkshopEvent(env, {
    campaignId: ctx.campaignId,
    submissionId: newId,
    targetId: submission.targetId,
    kind: submission.kind,
    eventType: 'submitted',
    actorId: auth.sub,
    summary: submission.title,
    timestamp,
  });
  return jsonResponse(created, 201);
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
