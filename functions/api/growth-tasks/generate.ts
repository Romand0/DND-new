// 生成/补齐成长任务：按目标等级 + 路径版本幂等 upsert。
// 已存在未完成任务时刷新路径快照与子项；done/cancelled/rejected 保留历史不覆盖。
import {
  authenticateRequest,
  errorResponse,
  handleOptions,
  jsonResponse,
  now,
  readJsonBody,
  type Env,
} from '../../_utils';
import { assertCampaignWrite } from '../../_utils';
import { loadTaskContext, parseJson, projectTask } from './_shared';
import { pushNotificationsQuietly } from '../notifications/_writer';

const TRIGGERS = new Set(['auto', 'manual', 'import']);

export function onRequestOptions(): Response {
  return handleOptions();
}

export async function onRequestPost(context: any): Promise<Response> {
  const { request, env } = context as { request: Request; env: Env };
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, 'Missing or invalid Authorization header');
  const ctx = await loadTaskContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!assertCampaignWrite(ctx.campaign, auth)) return errorResponse(403, '需要 DM 权限');

  const body = await readJsonBody(request);
  const characterId = typeof body?.characterId === 'string' ? body.characterId : '';
  const drafts = Array.isArray(body?.drafts) ? body.drafts : [];
  if (!characterId || drafts.length === 0) return errorResponse(400, '缺少 characterId 或 drafts');
  if (drafts.length > 20) return errorResponse(400, '一次最多生成 20 个等级任务');

  const character = await env.DB
    .prepare('SELECT id, campaign_id, updated_at FROM characters WHERE id = ?')
    .bind(characterId)
    .first<{ id: string; campaign_id: string | null; updated_at: number }>();
  if (!character || (character.campaign_id || '') !== ctx.campaign.campaignId) {
    return errorResponse(404, '角色卡不存在或不属于当前团组');
  }
  const binding = await env.DB
    .prepare('SELECT user_id FROM user_characters WHERE character_id = ? LIMIT 1')
    .bind(characterId)
    .first<{ user_id: string }>();

  const timestamp = now();
  const seen = new Set<string>();
  const statements = [];
  for (const draft of drafts) {
    const targetLevel = Number(draft?.targetLevel);
    const fromLevel = Number(draft?.fromLevel);
    const pathVersion = typeof draft?.pathVersion === 'string' ? draft.pathVersion.trim() : '';
    const triggerSource = typeof draft?.triggerSource === 'string' && TRIGGERS.has(draft.triggerSource) ? draft.triggerSource : 'auto';
    if (!Number.isInteger(targetLevel) || targetLevel < 1 || targetLevel > 20) return errorResponse(400, 'targetLevel 必须为 1-20 的整数');
    if (!Number.isInteger(fromLevel) || fromLevel < 0 || fromLevel >= targetLevel) return errorResponse(400, 'fromLevel 必须小于 targetLevel');
    if (!pathVersion || pathVersion.length > 200) return errorResponse(400, 'pathVersion 非法');
    if (!draft?.pathSnapshot || typeof draft.pathSnapshot !== 'object') return errorResponse(400, 'pathSnapshot 非法');
    if (!Array.isArray(draft?.items)) return errorResponse(400, 'items 必须为数组');
    const key = `${targetLevel}:${pathVersion}`;
    if (seen.has(key)) continue;
    seen.add(key);
    statements.push(
      env.DB
        .prepare(
          'INSERT INTO growth_tasks (id, campaign_id, character_id, assigned_user_id, scene_id, from_level, target_level, status, trigger_source, path_version, path_snapshot, items, choices, base_updated_at, submitted_at, reviewer_id, reviewed_at, review_note, created_by, created_at, updated_at) ' +
            'VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?) ' +
            "ON CONFLICT(campaign_id, character_id, target_level, path_version) DO UPDATE SET " +
            'path_snapshot = excluded.path_snapshot, items = excluded.items, updated_at = excluded.updated_at ' +
            "WHERE growth_tasks.status IN ('open', 'in_progress', 'review')",
        )
        .bind(
          crypto.randomUUID(),
          ctx.campaign.campaignId,
          characterId,
          binding?.user_id ?? null,
          fromLevel,
          targetLevel,
          'open',
          triggerSource,
          pathVersion,
          JSON.stringify(draft.pathSnapshot),
          JSON.stringify(draft.items),
          '{}',
          character.updated_at,
          auth.sub,
          timestamp,
          timestamp,
        ),
    );
  }

  try {
    await env.DB.batch(statements);
    const result = await env.DB
      .prepare(
        'SELECT t.*, c.name AS character_name FROM growth_tasks t LEFT JOIN characters c ON c.id = t.character_id WHERE t.campaign_id = ? AND t.character_id = ? ORDER BY t.target_level ASC, t.created_at ASC',
      )
      .bind(ctx.campaign.campaignId, characterId)
      .all();
    const rows = (result.results || []) as any[];
    const rowByKey = new Map(rows.map((row) => [`${row.target_level}:${row.path_version}`, row]));
    const notifDrafts = [...seen].flatMap((key) => {
      const row = rowByKey.get(key);
      if (!row || !row.assigned_user_id) return [];
      if (row.status === 'done' || row.status === 'cancelled') return [];
      return [{
        campaignId: ctx.campaign.campaignId,
        eventType: 'growth_task_assigned' as const,
        sourceType: 'growth_tasks',
        sourceId: row.id,
        recipientIds: [row.assigned_user_id],
        actorId: auth.sub,
        summary: `新的成长任务：Lv.${row.from_level} → Lv.${row.target_level}`,
        link: '/player/table',
      }];
    });
    await pushNotificationsQuietly(env, notifDrafts);
    return jsonResponse(rows.map(projectTask));
  } catch (error: any) {
    return errorResponse(500, error?.message || '生成成长任务失败');
  }
}
