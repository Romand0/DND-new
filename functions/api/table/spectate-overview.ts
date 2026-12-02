// DM 当前战局总览：本团绑定玩家 + 其角色 + 当前所在战斗。
// 只返回当前 DM 自己投送的有效战局，不返回投送历史。
// 权限：JWT + isAdmin。
import { jsonResponse, errorResponse, handleOptions, authenticateRequest, type Env } from '../../_utils';

interface EnvWithDb extends Env {
  DB: D1Database;
}

interface RosterRow {
  user_id: string;
  username: string;
  character_id: string;
  character_name: string;
}

interface PresenceRow {
  user_id: string;
  username: string | null;
  room_id: string;
  title: string;
  campaign_id: string | null;
  updated_at: number;
}

export async function onRequestGet(context: { request: Request; env: EnvWithDb }): Promise<Response> {
  const { request, env } = context;

  const auth = await authenticateRequest(request, env);
  if (!auth) return errorResponse('未登录', 401);
  if (!auth.isAdmin) return errorResponse('需要管理员权限', 403);

  const url = new URL(request.url);
  const campaignId = (url.searchParams.get('campaignId') || '').trim();

  const rosterResult = await env.DB
    .prepare(
      `SELECT uc.user_id AS user_id, u.username AS username,
              c.id AS character_id, c.name AS character_name
       FROM user_characters uc
       JOIN users u ON u.id = uc.user_id
       JOIN characters c ON c.id = uc.character_id
       WHERE (? = '' OR c.campaign_id = ?)
       ORDER BY u.username ASC, c.name ASC`
    )
    .bind(campaignId, campaignId)
    .all<RosterRow>();

  const presenceResult = await env.DB
    .prepare(
      `SELECT p.user_id AS user_id, u.username AS username, p.room_id AS room_id,
              p.title AS title, p.campaign_id AS campaign_id, p.updated_at AS updated_at
       FROM table_spectate_presence p
       LEFT JOIN users u ON u.id = p.user_id
       WHERE p.from_user_id = ? AND (? = '' OR p.campaign_id = ?)`
    )
    .bind(auth.sub, campaignId, campaignId)
    .all<PresenceRow>();

  const playerMap = new Map<string, {
    userId: string;
    username: string;
    characters: { id: string; name: string }[];
    roomId: string | null;
    roomTitle: string | null;
    updatedAt: number | null;
  }>();

  for (const row of rosterResult.results ?? []) {
    let player = playerMap.get(row.user_id);
    if (!player) {
      player = {
        userId: row.user_id,
        username: row.username || '未知账号',
        characters: [],
        roomId: null,
        roomTitle: null,
        updatedAt: null,
      };
      playerMap.set(row.user_id, player);
    }
    player.characters.push({ id: row.character_id, name: row.character_name });
  }

  const presenceByUser = new Map<string, PresenceRow>();
  for (const row of presenceResult.results ?? []) presenceByUser.set(row.user_id, row);

  for (const row of presenceResult.results ?? []) {
    if (playerMap.has(row.user_id)) continue;
    playerMap.set(row.user_id, {
      userId: row.user_id,
      username: row.username || '未知账号',
      characters: [],
      roomId: row.room_id,
      roomTitle: row.title,
      updatedAt: row.updated_at,
    });
  }

  const players = [...playerMap.values()]
    .map((player) => {
      const presence = presenceByUser.get(player.userId);
      return {
        ...player,
        roomId: presence?.room_id ?? null,
        roomTitle: presence?.title ?? null,
        updatedAt: presence?.updated_at ?? null,
      };
    })
    .sort((a, b) => a.username.localeCompare(b.username, 'zh-CN'));

  const roomMap = new Map<string, {
    roomId: string;
    title: string;
    campaignId: string | null;
    recipients: number;
    updatedAt: number;
    players: { userId: string; username: string; characterNames: string[] }[];
  }>();

  for (const presence of presenceByUser.values()) {
    roomMap.set(presence.room_id, {
      roomId: presence.room_id,
      title: presence.title,
      campaignId: presence.campaign_id,
      recipients: 0,
      updatedAt: presence.updated_at,
      players: [],
    });
  }

  for (const player of players) {
    if (!player.roomId) continue;
    const room = roomMap.get(player.roomId);
    if (!room) continue;
    room.recipients += 1;
    room.players.push({
      userId: player.userId,
      username: player.username,
      characterNames: player.characters.map((c) => c.name),
    });
  }

  const rooms = [...roomMap.values()]
    .filter((room) => room.recipients > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return jsonResponse({ players, rooms });
}

export function onRequestOptions(): Response {
  return handleOptions();
}
