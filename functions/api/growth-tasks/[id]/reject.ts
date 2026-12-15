// DM 驳回成长任务：review → rejected，回传理由供玩家修改后重新提交。
import {
  authenticateRequest,
  errorResponse,
  handleOptions,
  jsonResponse,
  now,
  readJsonBody,
  type Env,
} from '../../../_utils';
import { loadTask, loadTaskContext, projectTask } from '../_shared';
import { pushNotificationsQuietly } from '../../notifications/_writer';

export function onRequestOptions(): Response {
  return handleOptions();
}

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context as { request: Request; env: Env; params: { id: string } };
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, 'Missing or invalid Authorization header');
  const ctx = await loadTaskContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!ctx.isDm) return errorResponse(403, '需要 DM 权限');

  const task = await loadTask(env, params.id);
  if (!task) return errorResponse(404, '成长任务不存在');
  if (task.campaign_id !== ctx.campaign.campaignId) return errorResponse(404, '成长任务不属于当前团组');
  if (task.status === 'rejected') return jsonResponse(projectTask(task));
  if (task.status !== 'review') return errorResponse(409, `任务当前状态为 ${task.status}，仅待审核任务可驳回`);

  const body = await readJsonBody<{ note?: string }>(request);
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
  if (!note) return errorResponse(400, '请填写驳回理由');

  try {
    const ts = now();
    await env.DB
      .prepare("UPDATE growth_tasks SET status = 'rejected', reviewer_id = ?, reviewed_at = ?, review_note = ?, updated_at = ? WHERE id = ?")
      .bind(auth.sub, ts, note, ts, params.id)
      .run();
    const updated = await loadTask(env, params.id);
    if (task.assigned_user_id) {
      await pushNotificationsQuietly(env, [{
        campaignId: ctx.campaign.campaignId,
        eventType: 'growth_task_reviewed',
        sourceType: 'growth_tasks',
        sourceId: task.id,
        recipientIds: [task.assigned_user_id],
        actorId: auth.sub,
        summary: `${task.character_name || '角色'} 的成长任务被驳回：${note.slice(0, 60)}`,
        link: '/player/table',
      }]);
    }
    return jsonResponse(projectTask(updated));
  } catch (error: any) {
    return errorResponse(500, error?.message || '驳回失败');
  }
}
