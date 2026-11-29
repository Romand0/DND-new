// 成长任务详情与选择草稿：玩家只能操作绑定角色，且只能改 choices/状态。
import {
  authenticateRequest,
  errorResponse,
  handleOptions,
  jsonResponse,
  now,
  readJsonBody,
  type Env,
} from '../../_utils';
import { canAccessTask, isEditableStatus, loadTask, loadTaskContext, projectTask, statusConflict, validateChoices } from './_shared';

export function onRequestOptions(): Response {
  return handleOptions();
}

export async function onRequestGet(context: any): Promise<Response> {
  const { request, env, params } = context as { request: Request; env: Env; params: { id: string } };
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, 'Missing or invalid Authorization header');
  const ctx = await loadTaskContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  const task = await loadTask(env, params.id);
  if (!task) return errorResponse(404, '成长任务不存在');
  if (!(await canAccessTask(env, ctx, task))) return errorResponse(403, '无权访问该角色任务');
  return jsonResponse(projectTask(task));
}

export async function onRequestPatch(context: any): Promise<Response> {
  const { request, env, params } = context as { request: Request; env: Env; params: { id: string } };
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, 'Missing or invalid Authorization header');
  const ctx = await loadTaskContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  const task = await loadTask(env, params.id);
  if (!task) return errorResponse(404, '成长任务不存在');
  if (!(await canAccessTask(env, ctx, task))) return errorResponse(403, '无权访问该角色任务');
  if (!isEditableStatus(task.status)) return errorResponse(409, statusConflict(task.status));

  const body = await readJsonBody(request);
  const choices = body?.choices && typeof body.choices === 'object' ? body.choices : null;
  if (!choices) return errorResponse(400, '缺少 choices');

  const characterRow = await env.DB
    .prepare('SELECT data FROM characters WHERE id = ?')
    .bind(task.character_id)
    .first<{ data: string }>();
  const character = characterRow ? JSON.parse(characterRow.data) : null;
  if (!character) return errorResponse(404, '角色卡不存在');

  const validation = validateChoices(character, task, choices);
  if (!validation.ok) {
    return jsonResponse({ error: '选择校验失败', errors: validation.errors, missing: validation.missing }, 422);
  }

  const nextStatus = task.status === 'rejected' ? 'in_progress' : task.status === 'open' ? 'in_progress' : task.status;
  try {
    await env.DB
      .prepare('UPDATE growth_tasks SET choices = ?, status = ?, updated_at = ? WHERE id = ?')
      .bind(JSON.stringify(choices), nextStatus, now(), params.id)
      .run();
    const updated = await loadTask(env, params.id);
    return jsonResponse(projectTask(updated));
  } catch (error: any) {
    return errorResponse(500, error?.message || '保存选择失败');
  }
}
