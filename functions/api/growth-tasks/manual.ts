// DM 手工创建成长任务：用于数据缺失补偿或特殊升级。
// 与自动生成共享唯一键；已存在未完成任务时刷新快照，不覆盖历史终态。
import {
  authenticateRequest,
  errorResponse,
  handleOptions,
  jsonResponse,
  now,
  readJsonBody,
  type Env,
} from '../../_utils';
import { loadTaskContext, projectTask } from './_shared';
import { pushNotificationsQuietly } from '../notifications/_writer';

export function onRequestOptions(): Response {
  return handleOptions();
}

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env } = context as { request: Request; env: Env };
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, 'Missing or invalid Authorization header');
  const ctx = await loadTaskContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!ctx.isDm) return errorResponse(403, '需要 DM 权限');

  const body = await readJsonBody(request);
  const characterId = typeof body?.characterId === 'string' ? body.characterId : '';
  const targetLevel = Number(body?.targetLevel);
  const fromLevel = Number(body?.fromLevel);
  const pathVersion = typeof body?.pathVersion === 'string' ? body.pathVersion.trim() : 'manual';
  const pathSnapshot = body?.pathSnapshot && typeof body.pathSnapshot === 'object' ? body.pathSnapshot : { level: targetLevel, proficiencyBonus: 2, classFeatures: [], subclassFeatures: [], gaps: [] };
  const items = Array.isArray(body?.items) ? body.items : [];
  const choices = body?.choices && typeof body.choices === 'object' ? body.choices : {};
  const sceneId = typeof body?.sceneId === 'string' && body.sceneId ? body.sceneId : null;
  const correction = body?.correction === true;
  const sourceTaskIds = Array.isArray(body?.sourceTaskIds)
    ? body.sourceTaskIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0).slice(0, 5)
    : [];

  if (!characterId) return errorResponse(400, '缺少 characterId');
  if (!Number.isInteger(targetLevel) || targetLevel < 1 || targetLevel > 20) return errorResponse(400, 'targetLevel 必须为 1-20 的整数');
  if (!Number.isInteger(fromLevel) || fromLevel < 0 || fromLevel > targetLevel) return errorResponse(400, 'fromLevel 非法');
  if (!correction && fromLevel >= targetLevel) return errorResponse(400, 'fromLevel 必须小于 targetLevel');
  if (!pathVersion || pathVersion.length > 200) return errorResponse(400, 'pathVersion 非法');
  if (correction && !items.some((item: any) => item?.kind === 'feature-choice' && item?.system && item?.containerName)) {
    return errorResponse(400, '校正任务缺少体系选择子项');
  }

  const character = await env.DB
    .prepare('SELECT id, campaign_id, level, updated_at FROM characters WHERE id = ?')
    .bind(characterId)
    .first<{ id: string; campaign_id: string | null; level: number; updated_at: number }>();
  if (!character || (character.campaign_id || '') !== ctx.campaign.campaignId) {
    return errorResponse(404, '角色卡不存在或不属于当前团组');
  }
  const currentLevel = Number(character.level ?? 0);
  if (correction ? targetLevel < currentLevel : targetLevel <= currentLevel) {
    return errorResponse(400, correction ? '校正任务不能低于角色当前等级' : 'targetLevel 必须高于角色当前等级');
  }
  const binding = await env.DB
    .prepare('SELECT user_id FROM user_characters WHERE character_id = ? LIMIT 1')
    .bind(characterId)
    .first<{ user_id: string }>();
  const ts = now();

  try {
    const statements = [
      env.DB
        .prepare(
          'INSERT INTO growth_tasks (id, campaign_id, character_id, assigned_user_id, scene_id, from_level, target_level, status, trigger_source, path_version, path_snapshot, items, choices, base_updated_at, submitted_at, reviewer_id, reviewed_at, review_note, created_by, created_at, updated_at) ' +
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?) ' +
            "ON CONFLICT(campaign_id, character_id, target_level, path_version) DO UPDATE SET " +
            'path_snapshot = excluded.path_snapshot, items = excluded.items, choices = excluded.choices, scene_id = excluded.scene_id, updated_at = excluded.updated_at ' +
            "WHERE growth_tasks.status IN ('open', 'in_progress', 'review')",
        )
        .bind(
          crypto.randomUUID(),
          ctx.campaign.campaignId,
          characterId,
          binding?.user_id ?? null,
          sceneId,
          fromLevel,
          targetLevel,
          'open',
          correction ? 'correction' : 'manual',
          pathVersion,
          JSON.stringify(pathSnapshot),
          JSON.stringify(items),
          JSON.stringify(choices),
          character.updated_at,
          auth.sub,
          ts,
          ts,
        ),
      ...sourceTaskIds.map((id: string) =>
        env.DB
          .prepare(
            "UPDATE growth_tasks SET status = 'cancelled', updated_at = ? WHERE id = ? AND campaign_id = ? AND character_id = ? AND status IN ('open', 'in_progress', 'review')",
          )
          .bind(ts, id, ctx.campaign.campaignId, characterId),
      ),
    ];
    await env.DB.batch(statements);
    const row = await env.DB
      .prepare('SELECT t.*, c.name AS character_name FROM growth_tasks t LEFT JOIN characters c ON c.id = t.character_id WHERE t.campaign_id = ? AND t.character_id = ? AND t.target_level = ? AND t.path_version = ?')
      .bind(ctx.campaign.campaignId, characterId, targetLevel, pathVersion)
      .first();
    if (row && row.assigned_user_id) {
      await pushNotificationsQuietly(env, [{
        campaignId: ctx.campaign.campaignId,
        eventType: 'growth_task_assigned',
        sourceType: 'growth_tasks',
        sourceId: row.id,
        recipientIds: [row.assigned_user_id],
        actorId: auth.sub,
        summary: `${correction ? '校正' : '新'}任务：Lv.${row.from_level} → Lv.${row.target_level}`,
        link: '/player/table',
      }]);
    }
    return jsonResponse(row ? projectTask(row) : null);
  } catch (error: any) {
    return errorResponse(500, error?.message || '创建手工任务失败');
  }
}
