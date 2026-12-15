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
          return null;
        },
        async all() {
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
