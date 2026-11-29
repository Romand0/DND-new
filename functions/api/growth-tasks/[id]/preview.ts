// DM 预演成长任务落卡：复用批准同一套白名单逻辑，只返回预期角色与变更，不写库。
import {
  authenticateRequest,
  errorResponse,
  handleOptions,
  jsonResponse,
  type Env,
} from '../../../_utils';
import { applyGrowthTaskToCharacter, loadTask, loadTaskContext } from '../_shared';

export function onRequestOptions(): Response {
  return handleOptions();
}

export async function onRequestGet(context: any): Promise<Response> {
  const { request, env, params } = context as { request: Request; env: Env; params: { id: string } };
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, 'Missing or invalid Authorization header');
  const ctx = await loadTaskContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!ctx.isDm) return errorResponse(403, '需要 DM 权限');

  const task = await loadTask(env, params.id);
  if (!task) return errorResponse(404, '成长任务不存在');
  if (task.campaign_id !== ctx.campaign.campaignId) return errorResponse(404, '成长任务不属于当前团组');
  if (task.status === 'cancelled') return errorResponse(409, '已取消任务不可预演');

  const charRow = await env.DB
    .prepare('SELECT data FROM characters WHERE id = ?')
    .bind(task.character_id)
    .first<{ data: string }>();
  if (!charRow) return errorResponse(404, '角色卡不存在');

  try {
    const character = JSON.parse(charRow.data);
    const { character: next, changes } = applyGrowthTaskToCharacter(character, task);
    return jsonResponse({ character: next, baseCharacter: character, changes });
  } catch (error: any) {
    return errorResponse(500, error?.message || '预演失败');
  }
}
