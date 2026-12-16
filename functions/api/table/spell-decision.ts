// DM 裁定战斗外施法申报：通过时扣法术位/卷轴/消耗型材料并写施法日志。
// 审批只处理经济账，目标与效果由 DM 依据申报文字裁定。
import {
  authenticateRequest,
  errorResponse,
  getCampaignContext,
  handleOptions,
  jsonResponse,
  now,
  readJsonBody,
  type Env,
} from '../../_utils';
import { toApiMessage } from './_shared';
import { quoteSpellCast, type CharacterLike, type SpellCastCost, type SpellCastMethod, type SpellLike } from './_spellCost';
import { applySpellCost } from './_spellSettle';
import { pushNotificationsQuietly } from '../notifications/_writer';

interface EnvWithDb extends Env {
  DB: D1Database;
}

async function findResult(env: EnvWithDb, requestRow: any): Promise<any | null> {
  if (!requestRow.reply_message_id) return null;
  return await env.DB
    .prepare('SELECT * FROM table_messages WHERE id = ?')
    .bind(requestRow.reply_message_id)
    .first<any>();
}

async function revertClaim(env: EnvWithDb, requestId: string, logId: string, resultId: string): Promise<void> {
  const ts = now();
  try {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM character_logs WHERE id = ?').bind(logId),
      env.DB.prepare('DELETE FROM table_messages WHERE id = ?').bind(resultId),
      env.DB
        .prepare("UPDATE table_messages SET status = 'pending', reply_message_id = NULL, updated_at = ? WHERE id = ? AND (status = 'processing' OR reply_message_id = ?)")
        .bind(ts, requestId, resultId),
    ]);
  } catch {
    // 补偿失败不覆盖主错误；残留由 DM 在圆桌重新处理
  }
}

function methodLabel(method: SpellCastMethod): string {
  if (method === 'ritual') return '仪式施法';
  if (method === 'scroll') return '卷轴施法';
  return '法术位施法';
}

export async function onRequestPost(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');
  if (!auth.isAdmin && ctx.role !== 'dm') return errorResponse(403, '需要 DM 权限');

  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, '请求体无效');
  const replyTo = typeof body.replyTo === 'string' ? body.replyTo.trim() : '';
  const approved = body.approved === true;
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 1000) : '';
  const waiveMaterials = body.waiveMaterials === true;
  if (!replyTo) return errorResponse(400, '缺少 replyTo');
  if (body.approved !== true && body.approved !== false) return errorResponse(400, '缺少 approved');
  if (!approved && !reason) return errorResponse(400, '驳回需要填写理由');
  if (approved && waiveMaterials && !reason) return errorResponse(400, '豁免材料需要填写理由');

  const requestRow = await env.DB
    .prepare("SELECT * FROM table_messages WHERE id = ? AND type = 'spell_request'")
    .bind(replyTo)
    .first<any>();
  if (!requestRow || (requestRow.campaign_id || '') !== ctx.campaignId) return errorResponse(404, '施法申报不存在');
  if (requestRow.to_user_id !== auth.sub) return errorResponse(403, '该申报属于其他 DM');

  if (!approved) {
    if (requestRow.status === 'answered') {
      const result = await findResult(env, requestRow);
      return jsonResponse({ ok: true, id: requestRow.reply_message_id, request: toApiMessage(requestRow), idempotent: true, result: result ? toApiMessage(result) : null });
    }
    if (requestRow.status !== 'pending') return errorResponse(409, `申报当前状态为 ${requestRow.status}`);
    const ts = now();
    const resultId = crypto.randomUUID();
    const payload = JSON.stringify({ replyTo, approved: false, reason, decidedAt: ts });
    const results = await env.DB.batch([
      env.DB
        .prepare("UPDATE table_messages SET status = 'answered', reply_message_id = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
        .bind(resultId, ts, replyTo),
      env.DB
        .prepare(
          `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'spell_result', ?, 'answered', ?, ?)`,
        )
        .bind(resultId, requestRow.campaign_id, auth.sub, requestRow.from_user_id, payload, ts, ts),
    ]);
    if (!results[0]?.meta?.changes) return errorResponse(409, '申报已被处理');
    await pushNotificationsQuietly(env, [{
      campaignId: ctx.campaignId,
      eventType: 'spell_result',
      sourceType: 'table_messages',
      sourceId: resultId,
      recipientIds: [requestRow.from_user_id],
      actorId: auth.sub,
      summary: `施法申报被驳回：${reason}`,
      link: '/player/table',
    }]);
    return jsonResponse({ ok: true, id: resultId, approved: false });
  }

  if (requestRow.status === 'answered') {
    const result = await findResult(env, requestRow);
    return jsonResponse({ ok: true, id: requestRow.reply_message_id, request: toApiMessage(requestRow), idempotent: true, result: result ? toApiMessage(result) : null });
  }
  if (requestRow.status !== 'pending') return errorResponse(409, `申报当前状态为 ${requestRow.status}`);

  const ts = now();
  const claim = await env.DB
    .prepare("UPDATE table_messages SET status = 'processing', updated_at = ? WHERE id = ? AND status = 'pending'")
    .bind(ts, replyTo)
    .run();
  if (!claim.meta?.changes) {
    const latest = await env.DB.prepare('SELECT * FROM table_messages WHERE id = ?').bind(replyTo).first<any>();
    if (latest?.status === 'answered') {
      const result = await findResult(env, latest);
      return jsonResponse({ ok: true, id: latest.reply_message_id, request: toApiMessage(latest), idempotent: true, result: result ? toApiMessage(result) : null });
    }
    return errorResponse(409, '申报正在处理或已结束');
  }

  let logId = crypto.randomUUID();
  const resultId = crypto.randomUUID();

  try {
    let payload: any;
    try {
      payload = JSON.parse(requestRow.payload);
    } catch {
      await revertClaim(env, replyTo, logId, resultId);
      return errorResponse(400, '申报数据损坏');
    }

    const charRow = await env.DB
      .prepare('SELECT data, updated_at FROM characters WHERE id = ?')
      .bind(payload.characterId)
      .first<{ data: string; updated_at: number }>();
    if (!charRow) {
      await revertClaim(env, replyTo, logId, resultId);
      return errorResponse(404, '角色卡不存在');
    }

    const spellRow = await env.DB
      .prepare('SELECT data, campaign_id FROM spells WHERE id = ?')
      .bind(payload.spellId)
      .first<{ data: string; campaign_id: string | null }>();
    if (!spellRow || (spellRow.campaign_id && spellRow.campaign_id !== ctx.campaignId)) {
      await revertClaim(env, replyTo, logId, resultId);
      return errorResponse(404, '法术不存在');
    }

    let character: CharacterLike;
    let spell: SpellLike;
    try {
      character = JSON.parse(charRow.data);
      spell = JSON.parse(spellRow.data);
    } catch {
      await revertClaim(env, replyTo, logId, resultId);
      return errorResponse(500, '角色或法术数据损坏');
    }

    const quote = quoteSpellCast({
      character,
      spell,
      method: payload.method,
      slotLevel: payload.slotLevel,
      scrollChildId: payload.scrollChildId,
    });
    if (!quote.ok) {
      await revertClaim(env, replyTo, logId, resultId);
      return errorResponse(quote.code, quote.error);
    }

    if (charRow.updated_at !== payload.baseUpdatedAt) {
      await revertClaim(env, replyTo, logId, resultId);
      return jsonResponse({ error: '角色卡在申报后已变化，请重新申报', versionDrift: true, latestCost: quote.cost }, 409);
    }
    if (!quote.cost.satisfied && !waiveMaterials) {
      await revertClaim(env, replyTo, logId, resultId);
      return jsonResponse({ error: '施法材料不满足，请驳回或勾选豁免并填写理由', materialMissing: true, cost: quote.cost }, 409);
    }

    const applied = applySpellCost(character, quote.cost, { waiveMaterials });
    const next = applied.character;
    next.updatedAt = ts;
    const consumed = quote.cost.consumption.filter((item) => !waiveMaterials || item.childId === quote.cost.scrollChildId);
    const resultPayload = {
      replyTo,
      approved: true,
      reason: reason || undefined,
      decidedAt: ts,
      applied: {
        slotLevel: quote.cost.slotLevel,
        slotUsedBefore: quote.cost.slotUsedBefore,
        slotUsedAfter: quote.cost.slotUsedAfter,
        consumed,
        waivedMaterials: waiveMaterials || undefined,
        logId,
        characterUpdatedAt: ts,
      },
    };
    const logDetail = {
      requestId: replyTo,
      spellId: payload.spellId,
      spellName: spell.name,
      spellLevel: spell.level,
      method: payload.method,
      targetText: payload.targetText,
      effectText: payload.effectText,
      sceneId: payload.sceneId,
      locationText: payload.locationText,
      gameTimeLabel: payload.gameTimeLabel,
      note: payload.note,
      cost: quote.cost,
      changes: applied.changes,
      reason: reason || undefined,
      waivedMaterials: waiveMaterials || undefined,
      requestedByDm: payload.requestedByDm === true,
      decidedBy: auth.sub,
    };
    const logStmt = env.DB.prepare(
      'INSERT INTO character_logs (id, campaign_id, character_id, category, kind, title, detail, source, actor_id, battle_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
    );

    const results = await env.DB.batch([
      env.DB
        .prepare('UPDATE characters SET data = ?, name = ?, class = ?, level = ?, race = ?, updated_at = ? WHERE id = ? AND updated_at = ?')
        .bind(
          JSON.stringify(next),
          next.name || '',
          next.profession?.class || next.class || '',
          next.level ?? 1,
          (next as any).race || '',
          ts,
          payload.characterId,
          charRow.updated_at,
        ),
      logStmt.bind(
        logId,
        ctx.campaignId,
        payload.characterId,
        'spell',
        'spell_cast',
        `战斗外施法：${spell.name}（${methodLabel(payload.method)}）`,
        JSON.stringify(logDetail),
        'out_of_combat',
        auth.sub,
        ts,
      ),
      env.DB
        .prepare("UPDATE table_messages SET status = 'answered', reply_message_id = ?, updated_at = ? WHERE id = ? AND status = 'processing'")
        .bind(resultId, ts, replyTo),
      env.DB
        .prepare(
          `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'spell_result', ?, 'answered', ?, ?)`,
        )
        .bind(resultId, ctx.campaignId, auth.sub, requestRow.from_user_id, JSON.stringify(resultPayload), ts, ts),
    ]);

    if (!results[0]?.meta?.changes || !results[2]?.meta?.changes) {
      await revertClaim(env, replyTo, logId, resultId);
      return errorResponse(409, '角色卡或申报已变化，请刷新后重试');
    }

    await pushNotificationsQuietly(env, [{
      campaignId: ctx.campaignId,
      eventType: 'spell_result',
      sourceType: 'table_messages',
      sourceId: resultId,
      recipientIds: [requestRow.from_user_id],
      actorId: auth.sub,
      summary: `施法申报已通过：${spell.name}`,
      link: '/player/table',
    }]);

    return jsonResponse({
      ok: true,
      id: resultId,
      approved: true,
      applied: resultPayload.applied,
      changes: applied.changes,
      character: next,
    });
  } catch (error: any) {
    await revertClaim(env, replyTo, logId, resultId);
    return errorResponse(500, error?.message || '审批落账失败');
  }
}

export function onRequestOptions(): Response {
  return handleOptions();
}
