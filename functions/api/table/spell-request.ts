// 玩家发起战斗外施法申报：写一条 spell_request 消息给团组 DM。
// 成本由服务端重新计算，不信任客户端预览。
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
import { pushNotificationsQuietly } from '../notifications/_writer';
import { findDmUserId, isCharacterBoundTo } from './_shared';
import { buildSpellCastMeta, quoteSpellCast, type CharacterLike, type SpellCastMethod, type SpellLike } from './_spellCost';

interface EnvWithDb extends Env {
  DB: D1Database;
}

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

interface NormalizedRoll {
  expression: string;
  dice: number[];
  bonus: number;
  total: number;
  label?: string;
}

function normalizeRoll(value: unknown): NormalizedRoll | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const expression = str(raw.expression, 100);
  const dice = Array.isArray(raw.dice)
    ? raw.dice.filter((n) => typeof n === 'number' && Number.isFinite(n)).map((n) => Math.trunc(n as number)).slice(0, 100)
    : [];
  const bonus = typeof raw.bonus === 'number' && Number.isFinite(raw.bonus) ? Math.trunc(raw.bonus) : 0;
  const totalRaw = typeof raw.total === 'number' && Number.isFinite(raw.total) ? Math.trunc(raw.total) : undefined;
  const total = totalRaw ?? dice.reduce((sum, n) => sum + n, 0) + bonus;
  if (!expression && dice.length === 0 && bonus === 0) return undefined;
  return { expression: expression || `${dice.length}d?`, dice, bonus, total, label: str(raw.label, 40) || undefined };
}

export async function onRequestPost(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');
  const ctx = await getCampaignContext(request, env, auth);
  if (!ctx) return errorResponse(403, '非该团组成员');

  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, '请求体无效');

  const characterId = str(body.characterId, 100);
  const spellId = str(body.spellId, 200);
  const method = body.method as SpellCastMethod;
  const targetText = str(body.targetText, 500);
  const effectText = str(body.effectText, 2000);
  const sceneId = str(body.sceneId, 100);
  const locationText = str(body.locationText, 200);
  const gameTimeLabel = str(body.gameTimeLabel, 100);
  const note = str(body.note, 1000);
  const scrollChildId = str(body.scrollChildId, 200);
  const slotLevel = body.slotLevel === undefined || body.slotLevel === null ? undefined : Number(body.slotLevel);
  const roll = normalizeRoll(body.roll);

  if (!characterId) return errorResponse(400, '缺少 characterId');
  if (!spellId) return errorResponse(400, '缺少 spellId');
  if (method !== 'slot' && method !== 'ritual' && method !== 'scroll') return errorResponse(400, '施法方式无效');
  if (slotLevel !== undefined && (!Number.isInteger(slotLevel) || slotLevel < 1 || slotLevel > 9)) {
    return errorResponse(400, 'slotLevel 需为 1-9 的整数');
  }

  const charRow = await env.DB
    .prepare('SELECT data, campaign_id, updated_at FROM characters WHERE id = ?')
    .bind(characterId)
    .first<{ data: string; campaign_id: string | null; updated_at: number }>();
  if (!charRow || (charRow.campaign_id || '') !== ctx.campaignId) return errorResponse(404, '角色卡不存在或不属于当前团组');

  const isDm = auth.isAdmin || ctx.role === 'dm';
  if (!isDm && !(await isCharacterBoundTo(env, auth.sub, characterId))) {
    return errorResponse(403, '该角色卡未绑定当前账号');
  }

  let character: CharacterLike;
  try {
    character = JSON.parse(charRow.data);
  } catch {
    return errorResponse(500, '角色卡数据损坏');
  }

  const spellRow = await env.DB
    .prepare('SELECT data, campaign_id FROM spells WHERE id = ?')
    .bind(spellId)
    .first<{ data: string; campaign_id: string | null }>();
  if (!spellRow) return errorResponse(404, '法术不存在');
  if (spellRow.campaign_id && spellRow.campaign_id !== ctx.campaignId) return errorResponse(404, '法术不存在');

  let spell: SpellLike;
  try {
    spell = JSON.parse(spellRow.data);
  } catch {
    return errorResponse(500, '法术数据损坏');
  }

  const quote = quoteSpellCast({ character, spell, method, slotLevel, scrollChildId: scrollChildId || undefined });
  if (!quote.ok) return errorResponse(quote.code, quote.error);

  const toUserId = isDm ? auth.sub : await findDmUserId(env, ctx.campaignId);
  if (!toUserId) return errorResponse(400, '当前团组没有可接收申报的 DM');

  const ts = now();
  const id = crypto.randomUUID();
  const payload = {
    characterId,
    characterName: character.name || '',
    spellId,
    spellName: spell.name,
    spellLevel: spell.level,
    method,
    slotLevel: quote.cost.slotLevel,
    scrollChildId: quote.cost.scrollChildId,
    targetText: targetText || undefined,
    effectText: effectText || undefined,
    roll,
    sceneId: sceneId || undefined,
    locationText: locationText || undefined,
    gameTimeLabel: gameTimeLabel || undefined,
    note: note || undefined,
    spellMeta: buildSpellCastMeta(spell),
    cost: quote.cost,
    baseUpdatedAt: charRow.updated_at,
    declaredAt: ts,
    requestedByDm: isDm,
  };

  try {
    await env.DB
      .prepare(
        `INSERT INTO table_messages (id, campaign_id, from_user_id, to_user_id, type, payload, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'spell_request', ?, 'pending', ?, ?)`,
      )
      .bind(id, ctx.campaignId, auth.sub, toUserId, JSON.stringify(payload), ts, ts)
      .run();
  } catch (error: any) {
    return errorResponse(500, error?.message || '创建申报失败');
  }

  await pushNotificationsQuietly(env, [{
    campaignId: ctx.campaignId,
    eventType: 'spell_request',
    sourceType: 'table_messages',
    sourceId: id,
    recipientIds: [toUserId],
    actorId: auth.sub,
    summary: `${character.name || '角色'} 提交施法申报：${spell.name}`,
    link: '/table',
  }]);

  return jsonResponse({ ok: true, id, cost: quote.cost });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
