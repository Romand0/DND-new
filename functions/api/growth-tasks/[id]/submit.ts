// 玩家提交成长任务：校验必填项后进入 review；重复提交幂等返回当前任务。
import {
  authenticateRequest,
  errorResponse,
  handleOptions,
  jsonResponse,
  now,
  type Env,
} from '../../../_utils';
import { canAccessTask, loadTask, loadTaskContext, projectTask, statusConflict, validateChoices } from '../_shared';
import { expandDmRecipients, pushNotificationsQuietly } from '../../notifications/_writer';

export function onRequestOptions(): Response {
  return handleOptions();
}

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env, params } = context as { request: Request; env: Env; params: { id: string } };
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, 'Missing or invalid Authorization header');
  const ctx = await loadTaskContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  const task = await loadTask(env, params.id);
  if (!task) return errorResponse(404, '成长任务不存在');
  if (!(await canAccessTask(env, ctx, task))) return errorResponse(403, '无权访问该角色任务');
  if (task.status === 'review') return jsonResponse(projectTask(task));
  if (task.status !== 'open' && task.status !== 'in_progress' && task.status !== 'rejected') {
    return errorResponse(409, statusConflict(task.status));
  }

  const characterRow = await env.DB
    .prepare('SELECT data, updated_at FROM characters WHERE id = ?')
    .bind(task.character_id)
    .first<{ data: string; updated_at: number }>();
  if (!characterRow) return errorResponse(404, '角色卡不存在');
  const character = JSON.parse(characterRow.data);

  const validation = validateChoices(character, task, JSON.parse(task.choices || '{}'));
  if (!validation.ok) {
    return jsonResponse({ error: '必填子项未完成', errors: validation.errors, missing: validation.missing }, 422);
  }

  try {
    await env.DB
      .prepare('UPDATE growth_tasks SET status = ?, submitted_at = ?, base_updated_at = ?, updated_at = ? WHERE id = ?')
      .bind('review', now(), characterRow.updated_at, now(), params.id)
      .run();
    const updated = await loadTask(env, params.id);
    const dmRecipients = await expandDmRecipients(env, ctx.campaign.campaignId);
    await pushNotificationsQuietly(env, [{
      campaignId: ctx.campaign.campaignId,
      eventType: 'growth_task_submitted',
      sourceType: 'growth_tasks',
      sourceId: task.id,
      recipientIds: dmRecipients,
      actorId: auth.sub,
      summary: `${task.character_name || '角色'} 提交了 Lv.${task.target_level} 成长任务，待审核`,
      link: '/growth-tasks',
    }]);
    return jsonResponse(projectTask(updated));
  } catch (error: any) {
    return errorResponse(500, error?.message || '提交失败');
  }
}
