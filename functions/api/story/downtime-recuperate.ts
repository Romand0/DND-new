// 休养效果选择：检定回填后玩家终止一项「妨碍恢复生命值」状态（POST /api/story/downtime-recuperate）。
// 权限：登录 + 角色绑定 + 休养计划 recuperationPending；效果候选由恢复妨碍名单约束（服务端白名单，
// 与前端 statusLibrary healing_block 派生名单靠探针同步）。无需 DM 批准。
import { authenticateRequest, errorResponse, getCampaignContext, jsonResponse, handleOptions, readJsonBody } from '../../_utils';

const STORY_KIND = 'story';
const STORY_NOW_KIND = 'story-now';
// 恢复妨碍名单（状态定义 id）：与 src/data/recoveryBlockingRules.ts 镜像同步
const RECOVERY_BLOCKING_STATUS_IDS = ['no_heal'];

function nowMs(): number {
  return Date.now();
}

export async function onRequestPost(context: { request: Request; env: any }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse('非该团组成员', 403);

  const body = await readJsonBody(request);
  if (!body) return errorResponse('请求体无效', 400);
  const characterId = typeof body.characterId === 'string' ? body.characterId.trim() : '';
  const instanceId = typeof body.instanceId === 'string' ? body.instanceId.trim() : '';
  if (!characterId || !instanceId) return errorResponse('缺少角色卡或状态实例', 400);

  const bound = await env.DB
    .prepare('SELECT 1 AS ok FROM user_characters WHERE user_id = ? AND character_id = ?')
    .bind(auth.sub, characterId)
    .first<{ ok: number }>();
  if (!bound?.ok) return errorResponse('只能操作自己的角色卡', 403);

  try {
    // 1. 读角色：状态实例必须在名单内且仍活跃
    const charRow = await env.DB
      .prepare('SELECT data, campaign_id, name FROM characters WHERE id = ?')
      .bind(characterId)
      .first<{ data: string; campaign_id: string | null; name: string }>();
    if (!charRow) return errorResponse('角色不存在', 404);
    if (charRow.campaign_id !== ctx.campaignId) return errorResponse('角色不在当前团组', 403);
    const char = JSON.parse(charRow.data);
    const statuses: any[] = Array.isArray(char?.statuses) ? char.statuses : [];
    const instance = statuses.find(s => s?.instanceId === instanceId);
    if (!instance) return errorResponse('状态实例不存在', 404);
    const definitionKey = String(instance.definitionId ?? instance.statusId ?? '');
    if (!RECOVERY_BLOCKING_STATUS_IDS.includes(definitionKey)) {
      return errorResponse('该状态不属于恢复妨碍名单，不能作为休养效果终止', 409);
    }
    if (instance.isActive === false) return errorResponse('该状态已结束', 409);

    // 2. 校验休养计划处于待选效果
    const nowRow = await env.DB
      .prepare('SELECT data FROM campaign_artifacts WHERE campaign_id = ? AND kind = ? AND id = ?')
      .bind(ctx.campaignId, STORY_NOW_KIND, 'singleton')
      .first<{ data: string }>();
    let sceneId = '';
    if (nowRow?.data) {
      try { sceneId = JSON.parse(nowRow.data)?.sceneId ?? ''; } catch { /* no-op */ }
    }
    if (!sceneId) return errorResponse('当前没有进行中的场景', 409);

    const arcsResult = await env.DB
      .prepare('SELECT id, data FROM campaign_artifacts WHERE campaign_id = ? AND kind = ?')
      .bind(ctx.campaignId, STORY_KIND)
      .all();
    let target: { row: any; scene: any; plan: any } | null = null;
    for (const row of arcsResult.results || []) {
      try {
        const arc = JSON.parse(row.data);
        for (const ch of arc?.chapters ?? []) {
          const scene = (ch.scenes ?? []).find((s: any) => s?.id === sceneId);
          if (!scene) continue;
          const plan = scene?.downtimeInfo?.isolations?.[characterId]?.plan;
          if (plan) { target = { row, scene, plan }; break; }
        }
      } catch { continue; }
      if (target) break;
    }
    if (!target) return errorResponse('未找到休整计划', 404);
    const { plan } = target;
    if (plan.kind !== 'recuperation') return errorResponse('当前计划不是休养', 409);
    if (plan.recuperationPending !== true) return errorResponse('休养检定尚未解锁效果选择', 409);

    // 3. patch 角色：结束状态实例（isActive=false + declaredEndAt）
    const ts = nowMs();
    const nextStatuses = statuses.map(s =>
      s.instanceId === instanceId ? { ...s, isActive: false, declaredEndAt: ts } : s
    );
    char.statuses = nextStatuses;
    char.updatedAt = ts;
    await env.DB
      .prepare('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?')
      .bind(JSON.stringify(char), ts, characterId)
      .run();

    // 4. 清 plan.recuperationPending（patch 剧情弧）
    const found = target as { row: any; scene: any };
    const isolations = found.scene.downtimeInfo.isolations ?? {};
    const state = isolations[characterId];
    const nextPlan = { ...plan, recuperationPending: false };
    const nextState = { ...state, plan: nextPlan };
    const nextScene = {
      ...found.scene,
      downtimeInfo: { ...found.scene.downtimeInfo, isolations: { ...isolations, [characterId]: nextState } },
    };
    const arc = JSON.parse(found.row.data);
    for (const ch of arc.chapters ?? []) {
      const idx = (ch.scenes ?? []).findIndex((s: any) => s?.id === sceneId);
      if (idx >= 0) { ch.scenes[idx] = nextScene; break; }
    }
    arc.updatedAt = ts;
    await env.DB
      .prepare('UPDATE campaign_artifacts SET data = ?, updated_at = ? WHERE campaign_id = ? AND kind = ? AND id = ?')
      .bind(JSON.stringify(arc), ts, ctx.campaignId, STORY_KIND, found.row.id)
      .run();

    // 5. 落账（character_logs，玩家自助变更）
    try {
      const logId = crypto.randomUUID();
      const statusName = String(instance.name ?? definitionKey ?? instanceId);
      await env.DB
        .prepare(
          `INSERT INTO character_logs (id, campaign_id, character_id, category, kind, title, detail, source, actor_id, created_at)
           VALUES (?, ?, ?, 'growth', 'downtime_recuperate', ?, ?, 'player', ?, ?)`
        )
        .bind(
          logId,
          ctx.campaignId,
          characterId,
          `休养恢复：终止「${statusName}」`,
          `休养检定通过后自动终止恢复妨碍状态`,
          auth.sub,
          ts,
        )
        .run();
    } catch { /* 账本写入失败不阻断效果生效 */ }

    return jsonResponse({ ok: true, endedInstanceId: instanceId, statusName: String(instance.name ?? '') });
  } catch (e: any) {
    return errorResponse(e.message || '效果选择失败', 500);
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
