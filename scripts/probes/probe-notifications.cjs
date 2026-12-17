// 探针：通知中心 P1 数据层——writer 幂等/自我抑制/偏好过滤 + poll 游标 + 已读 + 权限隔离。纯数据断言，无 UI
// 运行：QUIET=1 node scripts/probes/probe-notifications.cjs（需 dev server）
// 覆盖点：
//   1) pushNotifications：批量写入、ON CONFLICT 幂等、actor==recipient 抑制、偏好静音/总开关跳过
//   2) poll：增量游标推进返回空、坏游标回退全量、unreadCount 一致
//   3) list：unread/type/campaignId 过滤、请求者隔离
//   4) read：单条/全部已读、重复已读零变更、越权 id 零变更
//   5) prefs：默认值、PATCH 校验非法类型 400、生效后 writer 跳过
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';
const QUIET = process.env.QUIET === '1';

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; if (!QUIET) console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, extra === undefined ? '' : JSON.stringify(extra)); }
}

const USER = { id: 'u1', username: 'probe', role: 'player', isAdmin: true, campaignId: 'camp-1' };

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  await context.addInitScript((user) => {
    localStorage.setItem('auth_token', 'probe-jwt');
    localStorage.setItem('user', JSON.stringify(user));
  }, USER);
  await context.route('**/api/auth/me', (r) => r.fulfill({ json: { user: USER } }));

  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });

  const result = await page.evaluate(async () => {
    const writer = await import('/functions/api/notifications/_writer.ts');
    const pollApi = await import('/functions/api/notifications/poll.ts');
    const listApi = await import('/functions/api/notifications/index.ts');
    const readApi = await import('/functions/api/notifications/read.ts');
    const prefsApi = await import('/functions/api/notifications/prefs.ts');
    const workshopShared = await import('/functions/api/workshop/_shared.ts');
    const { signJwt } = await import('/functions/_utils.ts');

    const SECRET = 'probe-secret';
    const dmToken = await signJwt({ sub: 'dm-user', role: 'dm' }, SECRET);
    const p1Token = await signJwt({ sub: 'player-1', role: 'player' }, SECRET);
    const p2Token = await signJwt({ sub: 'player-2', role: 'player' }, SECRET);

    function makeDb() {
      const db = {
        notifications: new Map(),
        prefs: new Map(),
        users: [
          { id: 'dm-user', is_admin: 1 },
          { id: 'player-1', is_admin: 0 },
          { id: 'player-2', is_admin: 0 },
        ],
        members: [
          { campaign_id: 'camp-1', user_id: 'dm-user', role: 'dm' },
          { campaign_id: 'camp-1', user_id: 'player-1', role: 'player' },
          { campaign_id: 'camp-1', user_id: 'player-2', role: 'player' },
        ],
        messages: new Map(),
        growthTasks: new Map(),
        characters: new Map([
          ['char-1', {
            id: 'char-1', name: '阿拉贡', campaign_id: 'camp-1', updated_at: 1000,
            data: JSON.stringify({ id: 'char-1', name: '阿拉贡', level: 3, spells: { cantrips: [], custom: ['魔法飞弹'], spellSlots: { level1: { max: 2, used: 0 } } } }),
          }],
        ]),
        spells: new Map([
          ['spell-mm', { id: 'spell-mm', campaign_id: null, data: JSON.stringify({ id: 'spell-mm', name: '魔法飞弹', level: 1 }) }],
        ]),
        logs: [],
        bindings: new Map([['char-1', 'player-1']]),
        spectatePresence: new Map(),
      };

      const stmt = (sql, args = []) => ({
        bind(...next) { return stmt(sql, next); },
        async first() {
          if (sql.includes('SELECT is_admin FROM users WHERE id = ?')) {
            const u = db.users.find((x) => x.id === args[0]);
            return u ? { is_admin: u.is_admin } : null;
          }
          if (sql.includes('FROM notification_prefs WHERE user_id = ?')) {
            const p = db.prefs.get(args[0]);
            return p ? { enabled: p.enabled, muted_types: p.muted_types } : null;
          }
          if (sql.includes('COUNT(*) AS n FROM notifications WHERE recipient_id = ? AND read_at IS NULL')) {
            let n = 0;
            for (const row of db.notifications.values()) {
              if (row.recipient_id === args[0] && row.read_at === null) n++;
            }
            return { n };
          }
          if (sql.includes('FROM user_characters WHERE character_id = ?')) {
            const uid = db.bindings.get(args[0]);
            return uid ? { user_id: uid } : null;
          }
          if (sql.includes('SELECT 1 AS ok FROM user_characters WHERE user_id = ? AND character_id = ?')) {
            return db.bindings.get(args[1]) === args[0] ? { ok: 1 } : null;
          }
          if (sql.includes('FROM campaign_members') && sql.includes("role = 'dm'")) {
            const m = db.members.find((x) => x.campaign_id === args[0] && x.role === 'dm');
            return m ? { user_id: m.user_id } : null;
          }
          if (sql.includes('SELECT id FROM users WHERE is_admin = 1')) {
            return { id: 'dm-user' };
          }
          if (sql.includes('FROM campaign_members m JOIN campaigns c')) {
            const m = db.members.find((x) => x.campaign_id === args[0] && x.user_id === args[1]);
            return m ? { role: m.role, rulebooks: '[]' } : null;
          }
          if (sql.includes('SELECT data, updated_at FROM characters WHERE id = ?')) {
            const c = db.characters.get(args[0]);
            return c ? { data: c.data, updated_at: c.updated_at } : null;
          }
          if (sql.includes('SELECT data, campaign_id, updated_at FROM characters WHERE id = ?')) {
            const c = db.characters.get(args[0]);
            return c ? { data: c.data, campaign_id: c.campaign_id, updated_at: c.updated_at } : null;
          }
          if (sql.includes('FROM spells WHERE id = ?')) {
            const sp = db.spells.get(args[0]);
            return sp ? { data: sp.data, campaign_id: sp.campaign_id } : null;
          }
          if (sql.includes('SELECT name, campaign_id FROM characters WHERE id = ?')) {
            const c = db.characters.get(args[0]);
            return c ? { name: c.name, campaign_id: c.campaign_id } : null;
          }
          if (sql.includes("FROM table_messages WHERE id = ? AND type = 'spell_request'")) {
            const m = db.messages.get(args[0]);
            return m && m.type === 'spell_request' ? { ...m } : null;
          }
          if (sql.includes('FROM table_messages WHERE id = ?')) {
            const m = db.messages.get(args[0]);
            return m ? { ...m } : null;
          }
          if (sql.includes('SELECT is_admin FROM users WHERE id = ?')) {
            const u = db.users.find((x) => x.id === args[0]);
            return u ? { is_admin: u.is_admin } : null;
          }
          return null;
        },
        async all() {
          if (sql.includes('SELECT id, status FROM table_messages WHERE id IN (')) {
            const out = [];
            for (const id of args) {
              const m = db.messages.get(id);
              if (m) out.push({ id, status: m.status });
            }
            return { results: out };
          }
          if (sql.includes('SELECT id, status FROM growth_tasks WHERE id IN (')) {
            const out = [];
            for (const id of args) {
              const g = db.growthTasks && db.growthTasks.get(id);
              if (g) out.push({ id, status: g.status });
            }
            return { results: out };
          }
          if (sql.includes('FROM notification_prefs WHERE user_id IN (')) {
            const set = new Set(args);
            const out = [];
            for (const [userId, p] of db.prefs) {
              if (set.has(userId)) out.push({ user_id: userId, enabled: p.enabled, muted_types: p.muted_types });
            }
            return { results: out };
          }
          if (sql.includes("FROM campaign_members WHERE campaign_id = ? AND role = 'dm'")) {
            return { results: db.members.filter((m) => m.campaign_id === args[0] && m.role === 'dm').map((m) => ({ user_id: m.user_id })) };
          }
          if (sql.includes("FROM campaign_members WHERE campaign_id = ? AND role = 'player'")) {
            return { results: db.members.filter((m) => m.campaign_id === args[0] && m.role === 'player').map((m) => ({ user_id: m.user_id })) };
          }
          if (sql.includes('FROM campaign_members WHERE campaign_id = ? AND user_id = ?')) {
            const m = db.members.find((x) => x.campaign_id === args[0] && x.user_id === args[1]);
            return { results: m ? [{ role: m.role }] : [] };
          }
          if (sql.includes('FROM user_characters uc') && sql.includes('JOIN characters c')) {
            const cid = args[0] === '' ? null : args[0];
            const out = [];
            for (const [charId, userId] of db.bindings) {
              const ch = db.characters.get(charId);
              if (ch && (!cid || ch.campaign_id === cid)) out.push({ user_id: userId });
            }
            return { results: out };
          }
          if (sql.includes('SELECT id, name FROM characters WHERE id = ?')) {
            const c = db.characters.get(args[0]);
            return { results: c ? [{ id: c.id, name: c.name }] : [] };
          }
          if (sql.startsWith('SELECT * FROM notifications WHERE recipient_id = ?')) {
            const recipient = args[0];
            let rows = [...db.notifications.values()].filter((r) => r.recipient_id === recipient);
            if (sql.includes('read_at IS NULL')) {
              rows = rows.filter((r) => r.read_at === null);
            }
            if (sql.includes('(created_at > ? OR (created_at = ? AND id > ?))')) {
              const ts = args[1], id = args[3];
              rows = rows.filter((r) => r.created_at > ts || (r.created_at === ts && r.id > id));
              const limit = args[4];
              rows.sort((a, b) => (b.created_at - a.created_at) || (b.id > a.id ? 1 : -1));
              return { results: rows.slice(0, limit) };
            }
            // poll 无游标：LIMIT ?（无 OFFSET），args = [recipient, limit]
            if (!sql.includes('OFFSET ?')) {
              const limit = args[1];
              rows.sort((a, b) => (b.created_at - a.created_at) || (b.id > a.id ? 1 : -1));
              return { results: rows.slice(0, limit) };
            }
            // 列表端点：尾部 limit/offset
            const limit = args[args.length - 2];
            const offset = args[args.length - 1] || 0;
            // event_type / campaign_id 过滤按 binds 顺序回填
            const condArgs = args.slice(1, args.length - 2);
            const conds = [];
            if (sql.includes('event_type = ?')) conds.push('event_type');
            if (sql.includes('campaign_id = ?')) conds.push('campaign_id');
            const byCond = {};
            conds.forEach((c, i) => { byCond[c] = condArgs[i]; });
            if (byCond.event_type !== undefined) rows = rows.filter((r) => r.event_type === byCond.event_type);
            if (byCond.campaign_id !== undefined) rows = rows.filter((r) => r.campaign_id === byCond.campaign_id);
            rows.sort((a, b) => (b.created_at - a.created_at) || (b.id > a.id ? 1 : -1));
            return { results: rows.slice(offset, offset + limit) };
          }
          return { results: [] };
        },
        async run() {
          if (sql.startsWith('INSERT INTO notifications')) {
            const row = {
              id: args[0], campaign_id: args[1], event_type: args[2], event_key: args[3],
              source_type: args[4], source_id: args[5], recipient_id: args[6], actor_id: args[7],
              summary: args[8], link: args[9], read_at: null, created_at: args[10],
            };
            for (const existing of db.notifications.values()) {
              if (existing.event_key === row.event_key && existing.recipient_id === row.recipient_id) {
                return { meta: { changes: 0 } };
              }
            }
            db.notifications.set(row.id, row);
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE notifications SET read_at')) {
            const ts = args[0];
            const recipient = args[1];
            let n = 0;
            if (sql.includes('id IN (')) {
              const ids = new Set(args.slice(2));
              for (const row of db.notifications.values()) {
                if (row.recipient_id === recipient && row.read_at === null && ids.has(row.id)) {
                  row.read_at = ts; n++;
                }
              }
            } else if (sql.includes('campaign_id = ?')) {
              const campaignId = args[2];
              for (const row of db.notifications.values()) {
                if (row.recipient_id === recipient && row.read_at === null && row.campaign_id === campaignId) {
                  row.read_at = ts; n++;
                }
              }
            } else {
              for (const row of db.notifications.values()) {
                if (row.recipient_id === recipient && row.read_at === null) { row.read_at = ts; n++; }
              }
            }
            return { meta: { changes: n } };
          }
          if (sql.startsWith('INSERT INTO notification_prefs')) {
            db.prefs.set(args[0], { enabled: args[1], muted_types: args[2], updated_at: args[3] });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('INSERT INTO workshop_events')) {
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('INSERT INTO table_messages')) {
            const quoted = [...(sql.split('VALUES')[1] || '').matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
            const row = {
              id: args[0], campaign_id: args[1], from_user_id: args[2], to_user_id: args[3],
              type: quoted[0] || 'unknown',
              payload: typeof args[4] === 'string' ? args[4] : '{}',
              status: quoted[1] || 'pending', reply_message_id: null, created_at: args[5], updated_at: args[6],
            };
            db.messages.set(row.id, row);
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('INSERT INTO table_spectate_presence')) {
            db.spectatePresence.set(args[0], { user_id: args[0], campaign_id: args[1], room_id: args[2] });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('DELETE FROM table_spectate_presence')) {
            db.spectatePresence.delete(args[0]);
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE table_messages')) {
            const m = /SET status = '([a-z]+)'/.exec(sql);
            const idIdx = sql.includes('reply_message_id = ?') ? 2 : 1;
            const target = db.messages.get(args[idIdx]);
            if (target && m) {
              const needsPending = sql.includes("status = 'pending'");
              if (needsPending && target.status !== 'pending') return { meta: { changes: 0 } };
              target.status = m[1];
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('UPDATE characters SET data')) {
            const c = db.characters.get(args[6]);
            if (c) { c.data = args[0]; c.updated_at = args[5]; }
            return { meta: { changes: c ? 1 : 0 } };
          }
          if (sql.startsWith('INSERT INTO character_logs')) {
            db.logs.push(args[0]);
            return { meta: { changes: 1 } };
          }
          throw new Error('UNHANDLED RUN: ' + sql);
        },
      });
      return {
        notifications: db.notifications,
        prefs: db.prefs,
        DB: { prepare(sql) { return stmt(sql); }, async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out; } },
      };
    }

    const GET = (path, token) => new Request(`http://probe${path}`, { headers: { Authorization: `Bearer ${token}` } });
    const POST = (path, body, token) => new Request(`http://probe${path}`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const PATCH = (path, body, token) => new Request(`http://probe${path}`, {
      method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const call = async (fn, env, req) => {
      const res = await fn({ request: req, env });
      let body = null;
      try { body = await res.clone().json(); } catch { body = null; }
      return { status: res.status, body };
    };

    const draft = (over = {}) => ({
      campaignId: 'camp-1', eventType: 'check_request', sourceType: 'table_messages',
      sourceId: 'msg-1', recipientIds: ['player-1', 'player-2'], actorId: 'dm-user',
      summary: 'DM 请求检定', link: '/player/table', ...over,
    });

    let mark = 'start';
    try {
      // 1. writer 基础写入 + 幂等
      const g1 = makeDb();
      const env1 = { DB: g1.DB, JWT_SECRET: SECRET };
      mark = 'w1';
      const n1 = await writer.pushNotifications(env1, [draft()]);
      const count1 = g1.notifications.size;
      const n2 = await writer.pushNotifications(env1, [draft()]);
      const dupCheck = n1 === 2 && count1 === 2 && n2 === 0;
      if (!dupCheck) return { debug: { mark, n1, n2, count1 } };

      // 2. 自我抑制
      mark = 'w2';
      await writer.pushNotifications(env1, [draft({ sourceId: 'msg-2', recipientIds: ['dm-user', 'player-1'], actorId: 'dm-user' })]);
      const selfIds = [...g1.notifications.values()].filter((r) => r.source_id === 'msg-2').map((r) => r.recipient_id);
      const selfOk = selfIds.length === 1 && selfIds[0] === 'player-1';
      if (!selfOk) return { debug: { mark, selfIds } };

      // 3. poll：全量 + 游标推进 + unreadCount
      mark = 'p1';
      const poll1 = await call(pollApi.onRequestGet, env1, GET('/api/notifications/poll', p1Token));
      const p1rows = poll1.body?.notifications || [];
      const cursor1 = poll1.body?.cursor || '';
      const unread1 = poll1.body?.unreadCount;
      const sortedAsc = p1rows.length === 2 && p1rows[0].createdAt <= p1rows[1].createdAt;
      const poll2 = await call(pollApi.onRequestGet, env1, GET(`/api/notifications/poll?after=${encodeURIComponent(cursor1)}`, p1Token));
      const cursorOk = sortedAsc && unread1 === 2 && cursor1.length > 0 && (poll2.body?.notifications || []).length === 0;
      if (!cursorOk) return { debug: { mark, poll1, poll2, sortedAsc, cursor1 } };

      mark = 'p2';
      const badCursor = await call(pollApi.onRequestGet, env1, GET('/api/notifications/poll?after=garbage', p1Token));
      const badOk = (badCursor.body?.notifications || []).length === 2;
      if (!badOk) return { debug: { mark, badCursor } };

      // 4. list：过滤 + 隔离
      mark = 'l1';
      const listAll = await call(listApi.onRequestGet, env1, GET('/api/notifications', p1Token));
      const listType = await call(listApi.onRequestGet, env1, GET('/api/notifications?type=check_result', p1Token));
      const listOther = await call(listApi.onRequestGet, env1, GET('/api/notifications', p2Token));
      const listCampaign = await call(listApi.onRequestGet, env1, GET('/api/notifications?campaignId=camp-9', p1Token));
      const listOk = listAll.body.notifications.length === 2
        && listType.body.notifications.length === 0
        && listOther.body.notifications.length === 1
        && listOther.body.notifications.every((n) => n.campaignId === 'camp-1')
        && listCampaign.body.notifications.length === 0;
      if (!listOk) return { debug: { mark, listAll, listType, listOther, listCampaign } };

      // 5. read：单条 + 越权 + 重复
      mark = 'r1';
      const firstId = listAll.body.notifications[0].id;
      const read1 = await call(readApi.onRequestPost, env1, POST('/api/notifications/read', { ids: [firstId] }, p1Token));
      const pollAfterRead = await call(pollApi.onRequestGet, env1, GET('/api/notifications/poll', p1Token));
      const readAgain = await call(readApi.onRequestPost, env1, POST('/api/notifications/read', { ids: [firstId] }, p1Token));
      const crossRead = await call(readApi.onRequestPost, env1, POST('/api/notifications/read', { ids: [firstId] }, p2Token));
      const readOk = read1.body.updated === 1 && pollAfterRead.body.unreadCount === 1 && readAgain.body.updated === 0 && crossRead.body.updated === 0;
      if (!readOk) return { debug: { mark, read1, pollAfterRead, readAgain, crossRead } };

      // 6. read all
      mark = 'r2';
      const readAll = await call(readApi.onRequestPost, env1, POST('/api/notifications/read', { all: true }, p1Token));
      const pollAfterAll = await call(pollApi.onRequestGet, env1, GET('/api/notifications/poll', p1Token));
      const allOk = readAll.body.updated === 1 && pollAfterAll.body.unreadCount === 0;
      if (!allOk) return { debug: { mark, readAll, pollAfterAll } };

      // 7. prefs：默认 + 校验 + 生效
      mark = 'f1';
      const prefsDefault = await call(prefsApi.onRequestGet, env1, GET('/api/notifications/prefs', p2Token));
      const badPrefs = await call(prefsApi.onRequestPatch, env1, PATCH('/api/notifications/prefs', { mutedTypes: ['bogus'] }, p2Token));
      const setMute = await call(prefsApi.onRequestPatch, env1, PATCH('/api/notifications/prefs', { mutedTypes: ['check_request'] }, p2Token));
      const mutedWrite = await writer.pushNotifications(env1, [draft({ sourceId: 'msg-3' })]);
      const p2Rows = [...g1.notifications.values()].filter((r) => r.recipient_id === 'player-2').length;
      const muteOk = prefsDefault.body.enabled === true && prefsDefault.body.mutedTypes.length === 0
        && badPrefs.status === 400 && setMute.status === 200 && mutedWrite === 1 && p2Rows === 1;
      if (!muteOk) return { debug: { mark, prefsDefault, badPrefs, setMute, mutedWrite, p2Rows } };

      // 8. 总开关关闭：writer 跳过
      mark = 'f2';
      const off = await call(prefsApi.onRequestPatch, env1, PATCH('/api/notifications/prefs', { enabled: false }, p1Token));
      const offWrite = await writer.pushNotifications(env1, [draft({ sourceId: 'msg-4', recipientIds: ['player-1'] })]);
      const p1AfterOff = [...g1.notifications.values()].filter((r) => r.recipient_id === 'player-1').length;
      const offOk = off.status === 200 && offWrite === 0 && p1AfterOff === 3;
      if (!offOk) return { debug: { mark, off, offWrite, p1AfterOff } };

      // 9. expandDmRecipients + 广播展开
      mark = 'b1';
      const dms = await writer.expandDmRecipients(env1, 'camp-1');
      await writer.pushNotifications(env1, [draft({
        eventType: 'workshop_published', sourceType: 'workshop_events', sourceId: 'wev-1',
        recipientIds: dms, actorId: null, summary: '新发布',
      })]);
      const dmRows = [...g1.notifications.values()].filter((r) => r.event_type === 'workshop_published');
      const bOk = dms.length === 1 && dms[0] === 'dm-user' && dmRows.length === 1 && dmRows[0].recipient_id === 'dm-user';
      if (!bOk) return { debug: { mark, dms, dmRows } };

      // 10.5 热点类事件源补齐：writer 新类型枚举 + table 端点接线
      mark = 'hot1';
      const hotspotTypes = ['decision_request', 'decision_result', 'spell_request', 'spell_result', 'task_assigned', 'task_completed', 'spectate_invite'];
      const enumOk = hotspotTypes.every((t) => writer.NOTIFICATION_EVENT_TYPES.includes(t));
      if (!enumOk) return { debug: { mark, hotspotTypes, types: writer.NOTIFICATION_EVENT_TYPES } };
      const h = makeDb();
      const henv = { DB: h.DB, JWT_SECRET: SECRET };
      const POST2 = (body, token) => POST('/api/probe', body, token);
      const POSTH = (body, token) => new Request('http://probe/api/probe', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Campaign-Id': 'camp-1' },
        body: JSON.stringify(body),
      });
      // decision-request：玩家发起决策 → 通知 DM
      const decReq = await import('/functions/api/table/decision-request.ts');
      const decRes = await call(decReq.onRequestPost, henv, POST2({ characterId: 'char-1', decisionKind: 'hide', decisionLabel: '躲藏', note: '找掩体' }, p1Token));
      const decNotif = [...h.notifications.values()].filter((r) => r.event_type === 'decision_request');
      const decOk = decRes.status === 200 && decNotif.length === 1 && decNotif[0].recipient_id === 'dm-user' && decNotif[0].link === '/table';
      if (!decOk) return { debug: { mark, decReq: decRes, decNotif } };
      // decision-result：DM 裁定 → 通知玩家
      const decResApi = await import('/functions/api/table/decision-result.ts');
      const decReply = await call(decResApi.onRequestPost, henv, POST2({ replyTo: decRes.body.id, approved: true, reason: '' }, dmToken));
      const decResultNotif = [...h.notifications.values()].filter((r) => r.event_type === 'decision_result');
      const decResultOk = decReply.status === 200 && decResultNotif.length === 1 && decResultNotif[0].recipient_id === 'player-1' && decResultNotif[0].link === '/player/table';
      if (!decResultOk) return { debug: { mark, decReply, decResultNotif } };
      // task-assign / task-complete（ordinary 与 downtime 两种）
      const taskAssign = await import('/functions/api/table/task-assign.ts');
      const taskComplete = await import('/functions/api/table/task-complete.ts');
      const tA1 = await call(taskAssign.onRequestPost, henv, POST2({ characterId: 'char-1', title: '调查废墟', detail: '', taskCategory: 'objective' }, dmToken));
      const tA2 = await call(taskAssign.onRequestPost, henv, POST2({ characterId: 'char-1', title: '休整训练', detail: '', taskCategory: 'downtime' }, dmToken));
      const taskNotifs = [...h.notifications.values()];
      const tA1Ok = tA1.status === 200 && taskNotifs.some((r) => r.event_type === 'task_assigned' && r.recipient_id === 'player-1');
      const tA2Ok = tA2.status === 200 && taskNotifs.some((r) => r.event_type === 'downtime_assigned' && r.recipient_id === 'player-1');
      if (!(tA1Ok && tA2Ok)) return { debug: { mark, tA1, tA2, taskNotifs: taskNotifs.map((r) => [r.event_type, r.recipient_id]) } };
      const tC1 = await call(taskComplete.onRequestPost, henv, POST2({ replyTo: tA1.body.id, note: '完成' }, p1Token));
      const tC2 = await call(taskComplete.onRequestPost, henv, POST2({ replyTo: tA2.body.id, note: '完成' }, p1Token));
      const afterTasks = [...h.notifications.values()];
      const tC1Ok = tC1.status === 200 && afterTasks.some((r) => r.event_type === 'task_completed' && r.recipient_id === 'dm-user');
      const tC2Ok = tC2.status === 200 && afterTasks.some((r) => r.event_type === 'downtime_completed' && r.recipient_id === 'dm-user');
      if (!(tC1Ok && tC2Ok)) return { debug: { mark, tC1, tC2, afterTasks: afterTasks.map((r) => [r.event_type, r.recipient_id]) } };
      // 任务通知源表实时状态：pending 时为 taskPending=true；完成后（answered）为 false
      const hListDmBefore = await call(listApi.onRequestGet, henv, GET('/api/notifications', dmToken));
      const dmTaskNotifs = (hListDmBefore.body?.notifications || []).filter((n) => n.eventType === 'task_completed' || n.eventType === 'downtime_completed');
      const dmTaskOk = dmTaskNotifs.length === 2 && dmTaskNotifs.every((n) => n.taskPending === false);
      if (!dmTaskOk) return { debug: { mark: 'tp1', dmTaskNotifs } };
      // 新指派一条仍 pending 的任务 → 玩家列表里的 task_assigned 行应带 taskPending=true
      const tA3 = await call(taskAssign.onRequestPost, henv, POST2({ characterId: 'char-1', title: '追踪商队', detail: '', taskCategory: 'objective' }, dmToken));
      const hListP1 = await call(listApi.onRequestGet, henv, GET('/api/notifications', p1Token));
      const p1TaskRows = (hListP1.body?.notifications || []).filter((n) => n.eventType === 'task_assigned' || n.eventType === 'downtime_assigned');
      const pendingRow = p1TaskRows.find((n) => n.sourceId === tA3.body?.id);
      const completedRow = p1TaskRows.find((n) => n.sourceId === tA1.body?.id);
      const tpOk = tA3.status === 200 && pendingRow && pendingRow.taskPending === true && completedRow && completedRow.taskPending === false;
      if (!tpOk) return { debug: { mark: 'tp2', tA3, p1TaskRows } };
      // 完成新任务后 red dot 源标记翻转为 false
      await call(taskComplete.onRequestPost, henv, POST2({ replyTo: tA3.body.id, note: '完成' }, p1Token));
      const hListP1After = await call(listApi.onRequestGet, henv, GET('/api/notifications', p1Token));
      const p1AfterRows = (hListP1After.body?.notifications || []).filter((n) => n.eventType === 'task_assigned' || n.eventType === 'downtime_assigned');
      const afterRow = p1AfterRows.find((n) => n.sourceId === tA3.body?.id);
      const tpClearedOk = afterRow && afterRow.taskPending === false;
      if (!tpClearedOk) return { debug: { mark: 'tp3', afterRow } };
      // spell-request：玩家申报 → 通知 DM；spell-decision 通过/驳回 → 通知玩家
      const spellReq = await import('/functions/api/table/spell-request.ts');
      const spellDec = await import('/functions/api/table/spell-decision.ts');
      const spReq = await call(spellReq.onRequestPost, henv, POSTH({ characterId: 'char-1', spellId: 'spell-mm', method: 'slot', slotLevel: 1, targetText: '哥布林', effectText: '' }, p1Token));
      const spNotif = [...h.notifications.values()].filter((r) => r.event_type === 'spell_request');
      const spReqOk = spReq.status === 200 && spNotif.length === 1 && spNotif[0].recipient_id === 'dm-user' && spNotif[0].link === '/table';
      if (!spReqOk) return { debug: { mark: 'sp1', spReq, spNotif } };
      const spApprove = await call(spellDec.onRequestPost, henv, POSTH({ replyTo: spReq.body.id, approved: true }, dmToken));
      const spResult = [...h.notifications.values()].filter((r) => r.event_type === 'spell_result');
      const spOk1 = spApprove.status === 200 && spResult.length === 1 && spResult[0].recipient_id === 'player-1' && spResult[0].link === '/player/table';
      if (!spOk1) return { debug: { mark: 'sp2', spApprove, spResult } };
      const spReq2 = await call(spellReq.onRequestPost, henv, POSTH({ characterId: 'char-1', spellId: 'spell-mm', method: 'slot', slotLevel: 1, targetText: '哥布林', effectText: '' }, p1Token));
      const spReject = await call(spellDec.onRequestPost, henv, POSTH({ replyTo: spReq2.body.id, approved: false, reason: '时机不对' }, dmToken));
      const spResult2 = [...h.notifications.values()].filter((r) => r.event_type === 'spell_result');
      const spOk2 = spReq2.status === 200 && spReject.status === 200 && spResult2.length === 2;
      if (!spOk2) return { debug: { mark: 'sp3', spReq2, spReject, spResult2 } };

      // spectate-invite：通知显式收件人
      const specInvite = await import('/functions/api/table/spectate-invite.ts');
      const sInv = await call(specInvite.onRequestPost, henv, POST2({ roomId: 'combat-1', title: '哥布林伏击', campaignId: 'camp-1', userIds: ['player-1'] }, dmToken));
      const specNotif = [...h.notifications.values()].filter((r) => r.event_type === 'spectate_invite');
      const sInvOk = sInv.status === 200 && specNotif.length === 1 && specNotif[0].recipient_id === 'player-1' && specNotif[0].link.includes('/player/spectate?room=');
      if (!sInvOk) return { debug: { mark, sInv, specNotif } };

      // 11. 工坊事件桥接（P3.5）：submitted → DM，rejected → 作者，archive 不落通知
      mark = 'ws1';
      const players = await writer.expandPlayerRecipients(env1, 'camp-1');
      const playersOk = players.length === 2 && players.includes('player-1') && players.includes('player-2');
      const base = { campaignId: 'camp-1', submissionId: 'sub-1', targetId: 'tgt-1', kind: 'spell', timestamp: 1000 };
      await workshopShared.recordWorkshopEvent(env1, { ...base, eventType: 'submitted', actorId: 'player-1', summary: '新法术' });
      await workshopShared.recordWorkshopEvent(env1, { ...base, submissionId: 'sub-2', eventType: 'rejected', actorId: 'dm-user', recipientId: 'player-2', summary: '格式不符' });
      await workshopShared.recordWorkshopEvent(env1, { ...base, submissionId: 'sub-1', eventType: 'archived', actorId: 'dm-user' });
      // 重复 rejected 同一 submission：幂等不新行
      await workshopShared.recordWorkshopEvent(env1, { ...base, submissionId: 'sub-2', eventType: 'rejected', actorId: 'dm-user', recipientId: 'player-2', summary: '格式不符' });
      const wsRows = [...g1.notifications.values()].filter((r) => r.source_type === 'workshop_events');
      const wsProposal = wsRows.filter((r) => r.event_type === 'workshop_proposal');
      const wsReviewed = wsRows.filter((r) => r.event_type === 'workshop_reviewed');
      const wsRelevant = wsRows.filter((r) => r.event_type === 'workshop_proposal' || r.event_type === 'workshop_reviewed');
      const wsOk = playersOk
        && wsProposal.length === 1 && wsProposal[0].recipient_id === 'dm-user'
        && wsReviewed.length === 1 && wsReviewed[0].recipient_id === 'player-2'
        && wsRelevant.length === 2;
      if (!wsOk) return { debug: { mark, players, wsProposal, wsReviewed, wsRows } };

      // 10. 未登录 401
      mark = 'a1';
      const noAuth = await call(pollApi.onRequestGet, env1, GET('/api/notifications/poll', ''));
      const noAuthOk = noAuth.status === 401;
      if (!noAuthOk) return { debug: { mark, noAuth } };

      return { ok: true };
    } catch (error) {
      return { debug: { mark, message: error.message, stack: error.stack } };
    }
  });

  if (result.ok) {
    check('P1 通知数据层全链路', true);
  } else {
    check('P1 通知数据层全链路', false, result.debug);
  }

  await browser.close();
  console.log(QUIET ? `notifications-probe: ${pass} pass / ${fail} fail` : `total: ${pass} pass / ${fail} fail`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
