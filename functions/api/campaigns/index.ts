// 团组列表与创建
// GET  /api/campaigns        我加入的团组（含我在各团组的角色）
// POST /api/campaigns        创建团组（创建者登记为 DM）

import { authenticateRequest, errorResponse, jsonResponse, now, readJsonBody } from '../../_utils';

// 新团组默认启用 5E 基础三宝书（基础规则书必选，5R 未开发）
const DEFAULT_RULEBOOKS = ['玩家手册 2014', '城主指南 2014', '怪物图鉴 2014'];
// 可挂载拓展规则的默认子集（火焰区域照明房规默认开启；其余按需挂载）
const DEFAULT_RULE_VARIANTS = ['homebrew-fire-lighting'];

interface CampaignRow {
  id: string;
  name: string;
  description: string;
  invite_code: string;
  rulebooks: string;
  rule_variants: string;
  created_by: string;
  created_at: number;
}

function parseStringArray(raw: string | null | undefined): string[] {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function serialize(row: CampaignRow, myRole: string) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    rulebooks: parseStringArray(row.rulebooks),
    ruleVariants: parseStringArray(row.rule_variants),
    createdBy: row.created_by,
    createdAt: row.created_at,
    myRole,
  };
}

export async function onRequestGet(context: { request: Request; env: { DB: D1Database } }) {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');

  type Row = CampaignRow & { my_role: string };
  let results: Row[];
  try {
    ({ results } = await env.DB
      .prepare(
        `SELECT c.id, c.name, c.description, c.invite_code, c.rulebooks, c.rule_variants, c.created_by, c.created_at, m.role AS my_role
         FROM campaigns c
         JOIN campaign_members m ON m.campaign_id = c.id
         WHERE m.user_id = ?
         ORDER BY c.created_at ASC`
      )
      .bind(auth.sub)
      .all<Row>());
  } catch {
    // 0022 迁移未执行时 rule_variants 列不存在：回退旧查询，按默认集兜底，
    // 避免整个团组列表 500 连带把四库规则书集滤空。
    const fallback = await env.DB
      .prepare(
        `SELECT c.id, c.name, c.description, c.invite_code, c.rulebooks, c.created_by, c.created_at, m.role AS my_role
         FROM campaigns c
         JOIN campaign_members m ON m.campaign_id = c.id
         WHERE m.user_id = ?
         ORDER BY c.created_at ASC`
      )
      .bind(auth.sub)
      .all<Row>();
    results = fallback.results.map((r) => ({ ...r, rule_variants: JSON.stringify(DEFAULT_RULE_VARIANTS) }));
  }

  return jsonResponse(results.map((r) => serialize(r, r.my_role)));
}

export async function onRequestPost(context: { request: Request; env: { DB: D1Database } }) {
  const { request, env } = context;
  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse(401, '未登录');

  const body = await readJsonBody<{ name?: string; description?: string }>(request);
  const name = body?.name?.trim();
  if (!name) return errorResponse(400, '团组名称必填');

  const id = crypto.randomUUID();
  // 邀请码取 UUID 无连字符前 8 位；唯一约束冲突概率可忽略，冲突时由下次重置解决
  const inviteCode = crypto.randomUUID().replace(/-/g, '').slice(0, 8);

  try {
    await env.DB
      .prepare(
        `INSERT INTO campaigns (id, name, description, invite_code, rulebooks, rule_variants, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, name, body?.description?.trim() || '', inviteCode, JSON.stringify(DEFAULT_RULEBOOKS), JSON.stringify(DEFAULT_RULE_VARIANTS), auth.sub, now())
      .run();
  } catch {
    // 0022 迁移未执行时 rule_variants 列不存在：回退旧插入语句
    await env.DB
      .prepare(
        `INSERT INTO campaigns (id, name, description, invite_code, rulebooks, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, name, body?.description?.trim() || '', inviteCode, JSON.stringify(DEFAULT_RULEBOOKS), auth.sub, now())
      .run();
  }
  await env.DB
    .prepare(`INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'dm', ?)`)
    .bind(id, auth.sub, now())
    .run();

  return jsonResponse({ id, name, description: body?.description?.trim() || '', rulebooks: DEFAULT_RULEBOOKS, ruleVariants: DEFAULT_RULE_VARIANTS, myRole: 'dm' }, 201);
}
