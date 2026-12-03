import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  jsonResponse,
  handleOptions,
  readJsonBody,
  now,
} from '../../../_utils';
import {
  isWorkshopKind,
  loadSubmission,
  mapSubmissionRow,
} from '../_shared';

// POST /api/workshop/drafts —— 新建草稿
export async function onRequestPost(context: any): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未授权');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const body: any = await readJsonBody(request);
  if (!body || !isWorkshopKind(body.kind)) {
    return errorResponse(400, '缺少或非法的 kind');
  }

  let revisionNo = 1;
  let revisionOf: string | null = null;
  let targetId = typeof body.targetId === 'string' ? body.targetId : '';
  let seedId: string | null = typeof body.seedId === 'string' ? body.seedId : null;

  if (body.revisionOf) {
    const parent = await loadSubmission(env, ctx.campaignId, String(body.revisionOf));
    if (!parent) return errorResponse(404, '上一版本不存在');
    revisionOf = parent.id;
    revisionNo = parent.revisionNo + 1;
    targetId = parent.targetId;
    seedId = parent.seedId ?? seedId;
  }

  if (!targetId) targetId = seedId || `ws-${crypto.randomUUID()}`;

  const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
  const title = String(
    body.title || (payload as any).name || '未命名草稿'
  ).trim() || '未命名草稿';
  const timestamp = now();
  const id = crypto.randomUUID();

  try {
    await env.DB
      .prepare(
        `INSERT INTO workshop_submissions
         (id, campaign_id, kind, target_id, seed_id, status, title, payload, flow_payload,
          author_id, revision_no, revision_of, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        ctx.campaignId,
        body.kind,
        targetId,
        seedId,
        title,
        JSON.stringify(payload),
        body.flowPayload ? JSON.stringify(body.flowPayload) : null,
        auth.sub,
        revisionNo,
        revisionOf,
        timestamp,
        timestamp,
      )
      .run();
    const row = await env.DB
      .prepare('SELECT * FROM workshop_submissions WHERE id = ? AND campaign_id = ?')
      .bind(id, ctx.campaignId)
      .first();
    return jsonResponse(mapSubmissionRow(row), 201);
  } catch (e: any) {
    return errorResponse(500, e.message || '创建草稿失败');
  }
}

export function onRequestOptions(context: any): Response {
  return handleOptions(context.request);
}
