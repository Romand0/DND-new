// DM 批准成长任务：白名单落卡 + 状态置 done + 同批写入角色日志。
// base_updated_at 漂移默认 409；body.force=true 时由 DM 明确覆盖。
import {
  authenticateRequest,
  errorResponse,
  handleOptions,
  jsonResponse,
  now,
  readJsonBody,
  type Env,
} from '../../../_utils';
import { applyGrowthTaskToCharacter, loadTask, loadTaskContext, projectTask } from '../_shared';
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
  if (task.status === 'done') return jsonResponse({ task: projectTask(task), idempotent: true });
  if (task.status !== 'review') return errorResponse(409, `任务当前状态为 ${task.status}，仅待审核任务可批准`);

  const body = await readJsonBody<{ force?: boolean }>(request);
  const force = body?.force === true;

  const charRow = await env.DB
    .prepare('SELECT data, updated_at FROM characters WHERE id = ?')
    .bind(task.character_id)
    .first<{ data: string; updated_at: number }>();
  if (!charRow) return errorResponse(404, '角色卡不存在');

  const versionDrift = task.base_updated_at > 0 && charRow.updated_at !== task.base_updated_at;
  if (versionDrift && !force) {
    return jsonResponse({ error: '角色卡在提交后被修改，请确认后强制落卡', versionDrift: true }, 409);
  }

  const character = JSON.parse(charRow.data);
  if (Number(task.target_level) < Number(character.level ?? 0)) {
    return errorResponse(409, '目标等级低于角色当前等级，请取消该任务或改用通用变更请求');
  }
  const { character: next, changes } = applyGrowthTaskToCharacter(character, task);
  const ts = now();
  next.updatedAt = ts;

  const choices = typeof task.choices === 'string' ? task.choices : JSON.stringify(task.choices ?? {});
  const isCorrection = task.trigger_source === 'correction';
  const taskName = isCorrection
    ? (Number(task.from_level) === Number(task.target_level) ? `Lv.${task.target_level} 校正任务` : `Lv.${task.from_level} → Lv.${task.target_level} 校正任务`)
    : `Lv.${task.from_level} → Lv.${task.target_level} 成长任务`;
  const detail = JSON.stringify({
    taskId: task.id,
    taskName,
    choices: JSON.parse(choices || '{}'),
    atLevel: task.target_level,
    changes,
  });
  const logStmt = env.DB.prepare(
    'INSERT INTO character_logs (id, campaign_id, character_id, category, kind, title, detail, source, actor_id, battle_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
  );

  try {
    const [charResult, taskResult] = await env.DB.batch([
      env.DB
        .prepare('UPDATE characters SET data = ?, name = ?, class = ?, level = ?, race = ?, updated_at = ? WHERE id = ? AND updated_at = ?')
        .bind(
          JSON.stringify(next),
          next.name || '',
          next.profession?.class || next.class || '',
          task.target_level,
          next.race || '',
          ts,
          task.character_id,
          charRow.updated_at,
        ),
      env.DB
        .prepare("UPDATE growth_tasks SET status = 'done', reviewer_id = ?, reviewed_at = ?, review_note = NULL, updated_at = ? WHERE id = ? AND status = 'review'")
        .bind(auth.sub, ts, ts, task.id),
      logStmt.bind(
        crypto.randomUUID(),
        ctx.campaign.campaignId,
        task.character_id,
        'growth',
        'growth_task',
        `${isCorrection ? '完成校正任务' : '完成成长任务'}：${taskName}`,
        detail,
        'growth_task',
        auth.sub,
        ts,
      ),
      logStmt.bind(
        crypto.randomUUID(),
        ctx.campaign.campaignId,
        task.character_id,
        'growth',
        'level_up',
        `等级 ${task.from_level} → ${task.target_level}（成长任务落卡）`,
        JSON.stringify({ from: task.from_level, to: task.target_level, taskId: task.id }),
        'growth_task',
        auth.sub,
        ts,
      ),
    ]);

    if (!charResult?.meta?.changes) {
      return errorResponse(409, '角色卡已被其他操作修改，请刷新后重试');
    }
    if (!taskResult?.meta?.changes) {
      const latest = await loadTask(env, task.id);
      return jsonResponse({ task: projectTask(latest), idempotent: true });
    }

    const updated = await loadTask(env, task.id);
    if (task.assigned_user_id) {
      await pushNotificationsQuietly(env, [{
        campaignId: ctx.campaign.campaignId,
        eventType: 'growth_task_reviewed',
        sourceType: 'growth_tasks',
        sourceId: task.id,
        recipientIds: [task.assigned_user_id],
        actorId: auth.sub,
        summary: `${task.character_name || '角色'} 的成长任务已通过，等级提升至 Lv.${task.target_level}`,
        link: '/player/table',
      }]);
    }
    return jsonResponse({ task: projectTask(updated), character: next, changes, versionDrift });
  } catch (error: any) {
    return errorResponse(500, error?.message || '批准落卡失败');
  }
}
