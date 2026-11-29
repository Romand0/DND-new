// DM 取消成长任务：任意未完成状态 → cancelled；已取消幂等。
import {
  authenticateRequest,
  errorResponse,
  handleOptions,
  jsonResponse,
  now,
  type Env,
} from '../../../_utils';
import { loadTask, loadTaskContext, projectTask } from '../_shared';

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
  if (task.status === 'cancelled') return jsonResponse(projectTask(task));
  if (task.status === 'done') return errorResponse(409, '已完成任务不可取消');

  try {
    await env.DB
      .prepare("UPDATE growth_tasks SET status = 'cancelled', reviewer_id = ?, reviewed_at = ?, updated_at = ? WHERE id = ?")
      .bind(auth.sub, now(), now(), params.id)
      .run();
    const updated = await loadTask(env, params.id);
    return jsonResponse(projectTask(updated));
  } catch (error: any) {
    return errorResponse(500, error?.message || '取消失败');
  }
}
