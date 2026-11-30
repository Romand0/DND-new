// P1 探针：战斗外施法申报 / 裁定 / 撤回端点（内存 D1 模拟真实权限与事务分支）
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';
const QUIET = process.env.QUIET === '1' || process.argv.includes('--quiet');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; if (!QUIET) console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, extra === undefined ? '' : JSON.stringify(extra)); }
}

const USER = { id: 'e2e', username: 'e2e-dm', role: 'dm', isAdmin: true };

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addInitScript((u) => {
    localStorage.setItem('auth_token', 'e2e-fake-token');
    localStorage.setItem('auth_user', JSON.stringify(u));
  }, USER);
  await ctx.route('**/api/auth/me', r => r.fulfill({ json: { user: USER } }));

  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });

  const result = await page.evaluate(async () => {
    const requestApi = await import('/functions/api/table/spell-request.ts');
    const decisionApi = await import('/functions/api/table/spell-decision.ts');
    const cancelApi = await import('/functions/api/table/spell-cancel.ts');
    const { signJwt } = await import('/functions/_utils.ts');

    const SECRET = 'probe-secret';
    const dmToken = await signJwt({ sub: 'dm-user' }, SECRET);
    const playerToken = await signJwt({ sub: 'player-1' }, SECRET);
    const otherToken = await signJwt({ sub: 'player-2' }, SECRET);

    const fireball = { id: 'spell-fireball', name: '火球术', level: 3, castingTime: '1 动作', range: '150 尺', duration: '瞬时', components: { verbal: true, somatic: true, material: true }, materials: [{ name: '蝙蝠毛' }] };
    const diamondSpell = { id: 'spell-diamond', name: '钻石法术', level: 1, components: { material: true }, materialInfo: '价值 100 gp 的钻石作为耗材' };
    const scroll = { childId: 'scroll-1', name: '火球术卷轴', category: '卷轴', scrollSpellId: 'spell-fireball', scrollSpellName: '火球术', scrollSpellLevel: 3, quantity: 1 };
    const batWool = { childId: 'mat-bat', name: '蝙蝠毛', category: '法术材料', materialKey: '蝙蝠毛', materialName: '蝙蝠毛', quantity: 3 };
    const diamond = { childId: 'gem-1', name: '钻石', category: '法术材料', materialKey: '钻石', materialName: '钻石', materialCostGp: 150, materialConsumed: true, quantity: 1 };
    const makeChar = (over = {}) => ({
      id: 'char-1', name: '施法探针', level: 5, profession: { class: '法师' }, class: '法师', race: '人类',
      spells: { cantrips: [], custom: ['火球术', '钻石法术'], spellSlots: { level1: { max: 2, used: 0 }, level3: { max: 2, used: 0 } } },
      equipment: [scroll, batWool, diamond],
      ...over,
    });

    function makeDb(options = {}) {
      const db = {
        characters: new Map(),
        spells: new Map(),
        campaigns: new Map(),
        members: [],
        users: [],
        bindings: [],
        messages: new Map(),
        logs: new Map(),
        forceCharConflict: false,
        seq: 0,
      };
      const campaign = (id) => {
        if (!db.campaigns.has(id)) db.campaigns.set(id, { id, rulebooks: '[]' });
        return db.campaigns.get(id);
      };
      campaign('camp-1');
      campaign('camp-2');
      db.users.push({ id: 'dm-user', is_admin: 1, created_at: 1 });
      db.users.push({ id: 'player-1', is_admin: 0, created_at: 2 });
      db.users.push({ id: 'player-2', is_admin: 0, created_at: 3 });
      db.members.push({ campaign_id: 'camp-1', user_id: 'dm-user', role: 'dm', joined_at: 1 });
      db.members.push({ campaign_id: 'camp-1', user_id: 'player-1', role: 'player', joined_at: 2 });
      db.members.push({ campaign_id: 'camp-2', user_id: 'dm-user', role: 'dm', joined_at: 1 });
      db.members.push({ campaign_id: 'camp-2', user_id: 'player-2', role: 'player', joined_at: 2 });
      db.spells.set(fireball.id, { data: JSON.stringify(fireball), campaign_id: null });
      db.spells.set(diamondSpell.id, { data: JSON.stringify(diamondSpell), campaign_id: null });
      db.bindings.push({ user_id: 'player-1', character_id: 'char-1' });
    db.bindings.push({ user_id: 'player-1', character_id: 'char-2' });

      const addChar = (id, char, campaignId, updatedAt) => {
        db.characters.set(id, {
          data: JSON.stringify(char), campaign_id: campaignId, updated_at: updatedAt,
          name: char.name, class: char.class, level: char.level, race: char.race,
        });
      };
      addChar('char-1', makeChar(), 'camp-1', 100);
      addChar('char-2', makeChar({ id: 'char-2', equipment: [] }), 'camp-1', 100);
      addChar('char-3', makeChar({ id: 'char-3' }), 'camp-2', 100);

      const stmt = (sql, args = []) => ({
        bind(...next) { return stmt(sql, next); },
        async first() {
          if (sql.includes('FROM campaign_members m JOIN campaigns c')) {
            const member = db.members.find((m) => m.campaign_id === args[0] && m.user_id === args[1]);
            if (!member) return null;
            const camp = db.campaigns.get(args[0]);
            return camp ? { role: member.role, rulebooks: camp.rulebooks } : null;
          }
          if (sql.includes('SELECT rulebooks FROM campaigns WHERE id = ?')) {
            const camp = db.campaigns.get(args[0]);
            return camp ? { rulebooks: camp.rulebooks } : null;
          }
          if (sql.includes('FROM user_characters WHERE user_id = ? AND character_id = ?')) {
            return db.bindings.some((b) => b.user_id === args[0] && b.character_id === args[1]) ? { ok: 1 } : null;
          }
          if (sql.includes("FROM table_messages WHERE id = ? AND type = 'spell_request'")) {
            const row = db.messages.get(args[0]);
            return row && row.type === 'spell_request' ? row : null;
          }
          if (sql.includes('FROM table_messages WHERE id = ?')) {
            return db.messages.get(args[0]) || null;
          }
          if (sql.includes('SELECT data, campaign_id, updated_at FROM characters WHERE id = ?')) {
            return db.characters.get(args[0]) || null;
          }
          if (sql.includes('SELECT data, updated_at FROM characters WHERE id = ?')) {
            return db.characters.get(args[0]) || null;
          }
          if (sql.includes('SELECT data, campaign_id FROM spells WHERE id = ?')) {
            return db.spells.get(args[0]) || null;
          }
          if (sql.includes('SELECT user_id FROM campaign_members') && sql.includes("role = 'dm'")) {
            const member = db.members.find((m) => m.campaign_id === args[0] && m.role === 'dm');
            return member ? { user_id: member.user_id } : null;
          }
          if (sql.includes('SELECT is_admin FROM users WHERE id = ?')) {
            const user = db.users.find((u) => u.id === args[0]);
            return user ? { is_admin: user.is_admin } : null;
          }
          if (sql.includes('SELECT id FROM users WHERE is_admin = 1')) {
            const user = db.users.filter((u) => u.is_admin === 1).sort((a, b) => a.created_at - b.created_at)[0];
            return user ? { id: user.id } : null;
          }
          throw new Error('UNHANDLED FIRST: ' + sql);
        },
        async run() {
          const changes = () => ({ meta: { changes: 1 } });
          if (sql.startsWith('INSERT INTO table_messages')) {
            const type = sql.includes("'spell_result'") ? 'spell_result' : 'spell_request';
            const status = sql.includes("'answered'") ? 'answered' : 'pending';
            const row = {
              id: args[0], campaign_id: args[1], from_user_id: args[2], to_user_id: args[3],
              type, payload: args[4], status, reply_message_id: null,
              created_at: args[5], updated_at: args[6],
            };
            db.messages.set(row.id, row);
            return changes();
          }
          if (sql.startsWith('INSERT INTO character_logs')) {
            db.logs.set(args[0], {
              id: args[0], campaign_id: args[1], character_id: args[2], category: args[3],
              kind: args[4], title: args[5], detail: args[6], source: args[7], actor_id: args[8], created_at: args[9],
            });
            return changes();
          }
          if (sql.startsWith('UPDATE characters SET data = ?')) {
            const row = db.characters.get(args[6]);
            if (db.forceCharConflict) return { meta: { changes: 0 } };
            if (!row || row.updated_at !== args[7]) return { meta: { changes: 0 } };
            row.data = args[0]; row.name = args[1]; row.class = args[2]; row.level = args[3]; row.race = args[4]; row.updated_at = args[5];
            return changes();
          }
          if (sql.startsWith("UPDATE table_messages SET status = 'processing'")) {
            const row = db.messages.get(args[1]);
            if (!row || row.status !== 'pending') return { meta: { changes: 0 } };
            row.status = 'processing'; row.updated_at = args[0];
            return changes();
          }
          if (sql.startsWith("UPDATE table_messages SET status = 'answered'")) {
            const row = db.messages.get(args[2]);
            const expected = sql.includes("status = 'processing'") ? 'processing' : 'pending';
            if (!row || row.status !== expected) return { meta: { changes: 0 } };
            row.status = 'answered'; row.reply_message_id = args[0]; row.updated_at = args[1];
            return changes();
          }
          if (sql.startsWith("UPDATE table_messages SET status = 'cancelled'")) {
            const row = db.messages.get(args[1]);
            if (!row || row.status !== 'pending') return { meta: { changes: 0 } };
            row.status = 'cancelled'; row.updated_at = args[0];
            return changes();
          }
          if (sql.startsWith("UPDATE table_messages SET status = 'pending'")) {
            const row = db.messages.get(args[1]);
            const match = row && (row.status === 'processing' || row.reply_message_id === args[2]);
            if (!match) return { meta: { changes: 0 } };
            row.status = 'pending'; row.reply_message_id = null; row.updated_at = args[0];
            return changes();
          }
          if (sql.startsWith('DELETE FROM character_logs')) return { meta: { changes: db.logs.delete(args[0]) ? 1 : 0 } };
          if (sql.startsWith('DELETE FROM table_messages')) return { meta: { changes: db.messages.delete(args[0]) ? 1 : 0 } };
          throw new Error('UNHANDLED RUN: ' + sql);
        },
      });

      const DB = {
        prepare(sql) { return stmt(sql); },
        async batch(statements) {
          const out = [];
          for (const item of statements) out.push(await item.run());
          return out;
        },
      };
      return { db, env: { DB, DM_TOKEN: 'probe-dm-token', JWT_SECRET: SECRET } };
    }

    const body = (over = {}) => ({
      characterId: 'char-1', spellId: 'spell-fireball', method: 'slot', slotLevel: 3,
      targetText: '哥布林首领', effectText: '造成火焰伤害', note: '探针', ...over,
    });
    const call = async (fn, env, payload, token, campaignId = 'camp-1') => {
      try {
        const response = await fn({
          request: new Request(`http://probe/api/table/x?c=${campaignId}`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'X-Campaign-Id': campaignId,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
          }),
          env,
        });
        let data = null;
        try { data = await response.json(); } catch { data = null; }
        return { status: response.status, body: data };
      } catch (error) {
        return { status: 0, body: { error: error.message, stack: error.stack } };
      }
    };

    let mark = 'start';
    try {
    // 1. 申报权限与校验
    const g1 = makeDb();
    const okRequest = await call(requestApi.onRequestPost, g1.env, body(), playerToken);
    const unbound = await call(requestApi.onRequestPost, g1.env, body(), otherToken);
    const wrongCampaignChar = await call(requestApi.onRequestPost, g1.env, body({ characterId: 'char-3' }), playerToken);
    const unknownSpell = await call(requestApi.onRequestPost, g1.env, body({ spellId: 'nope' }), playerToken);
    const badMethod = await call(requestApi.onRequestPost, g1.env, body({ method: 'wish' }), playerToken);
    const dmRequest = await call(requestApi.onRequestPost, g1.env, body(), dmToken);
    const missingMaterialRequest = await call(requestApi.onRequestPost, g1.env, body({ characterId: 'char-2', spellId: 'spell-diamond', method: 'slot', slotLevel: 1 }), playerToken);
    if (!okRequest.body?.id) return { debug: { okRequest, unbound, wrongCampaignChar, unknownSpell, badMethod, dmRequest, missingMaterialRequest } };

    mark = 'g2';
    // 2. 通过审批：落卡 + 日志 + 结果消息 + 幂等
    const g2 = makeDb();
    const passedMessage = await call(requestApi.onRequestPost, g2.env, body(), playerToken);
    if (!passedMessage.body?.id) return { debug: { okRequest, passedMessage } };
    let approve;
    try { approve = await call(decisionApi.onRequestPost, g2.env, { replyTo: passedMessage.body.id, approved: true, reason: '同意' }, dmToken); }
    catch (error) { return { debug: { passedMessage, message: error.message, stack: error.stack } }; }
    let approveAgain;
    try { approveAgain = await call(decisionApi.onRequestPost, g2.env, { replyTo: passedMessage.body.id, approved: true, reason: '同意' }, dmToken); }
    catch (error) { return { debug: { approve, passedMessage, message: error.message, stack: error.stack } }; }
    const passedChar = JSON.parse(g2.db.characters.get('char-1').data);
    const passedRequest = g2.db.messages.get(passedMessage.body?.id) || { status: 'missing', reply_message_id: null };
    const resultRow = passedRequest.reply_message_id ? g2.db.messages.get(passedRequest.reply_message_id) : null;
    const notDm = await call(decisionApi.onRequestPost, g2.env, { replyTo: passedMessage.body.id, approved: true }, playerToken);

    mark = 'g3';
    // 3. 驳回
    const g3 = makeDb();
    const rejectedMessage = await call(requestApi.onRequestPost, g3.env, body(), playerToken);
    const reject = await call(decisionApi.onRequestPost, g3.env, { replyTo: rejectedMessage.body.id, approved: false, reason: '目标不合法' }, dmToken);
    const rejectedChar = JSON.parse(g3.db.characters.get('char-1').data);
    const rejectedRequest = g3.db.messages.get(rejectedMessage.body?.id) || { status: 'missing', reply_message_id: null };
    const rejectedResult = rejectedRequest.reply_message_id ? JSON.parse(g3.db.messages.get(rejectedRequest.reply_message_id).payload) : null;

    mark = 'g4';
    // 4. 撤回 / 撤回后裁定
    const g4 = makeDb();
    const cancelMessage = await call(requestApi.onRequestPost, g4.env, body(), playerToken);
    const cancelled = await call(cancelApi.onRequestPost, g4.env, { messageId: cancelMessage.body.id }, playerToken);
    const cancelAgain = await call(cancelApi.onRequestPost, g4.env, { messageId: cancelMessage.body.id }, playerToken);
    const decideCancelled = await call(decisionApi.onRequestPost, g4.env, { replyTo: cancelMessage.body.id, approved: true }, dmToken);

    mark = 'g5';
    // 5. 材料缺失：无豁免拒绝；豁免通过且保留材料
    const g5 = makeDb();
    const missingMessage = await call(requestApi.onRequestPost, g5.env, body({ characterId: 'char-2', spellId: 'spell-diamond', method: 'slot', slotLevel: 1 }), playerToken);
    if (!missingMessage.body?.id) return { debug: { missingMessage } };
    const missingReject = await call(decisionApi.onRequestPost, g5.env, { replyTo: missingMessage.body.id, approved: true, reason: '先扣' }, dmToken);
    const missingAfter = g5.db.messages.get(missingMessage.body.id)?.status ?? 'missing';
    const waived = await call(decisionApi.onRequestPost, g5.env, { replyTo: missingMessage.body.id, approved: true, waiveMaterials: true, reason: 'GM 提供材料' }, dmToken);
    const waivedChar = JSON.parse(g5.db.characters.get('char-2').data);
    const waivedDetail = JSON.parse(g5.db.logs.values().next().value.detail);

    mark = 'g6';
    // 6. 版本漂移：角色卡在申报后被修改
    const g6 = makeDb();
    const driftMessage = await call(requestApi.onRequestPost, g6.env, body(), playerToken);
    g6.db.characters.get('char-1').updated_at = 999;
    const drift = await call(decisionApi.onRequestPost, g6.env, { replyTo: driftMessage.body.id, approved: true, reason: '同意' }, dmToken);
    const driftRow = g6.db.messages.get(driftMessage.body?.id) || { status: 'missing', reply_message_id: null };

    mark = 'g7';
    // 7. 事务冲突补偿：预检通过但 batch 更新角色卡 0 行
    const g7 = makeDb();
    const conflictMessage = await call(requestApi.onRequestPost, g7.env, body(), playerToken);
    g7.db.forceCharConflict = true;
    const conflict = await call(decisionApi.onRequestPost, g7.env, { replyTo: conflictMessage.body.id, approved: true, reason: '同意' }, dmToken);
    const conflictRow = g7.db.messages.get(conflictMessage.body?.id) || { status: 'missing', reply_message_id: null };

    mark = 'g8';
    // 8. 卷轴施法审批扣卷轴
    const g8 = makeDb();
    const scrollMessage = await call(requestApi.onRequestPost, g8.env, body({ method: 'scroll', scrollChildId: 'scroll-1' }), playerToken);
    const scrollApprove = await call(decisionApi.onRequestPost, g8.env, { replyTo: scrollMessage.body.id, approved: true, reason: '同意' }, dmToken);
    const scrollChar = JSON.parse(g8.db.characters.get('char-1').data);

    mark = 'g9';
    // 9. 跨团组裁定
    const g9 = makeDb();
    const crossMessage = await call(requestApi.onRequestPost, g9.env, body(), playerToken);
    const crossDecision = await call(decisionApi.onRequestPost, g9.env, { replyTo: crossMessage.body.id, approved: true, reason: '同意' }, dmToken, 'camp-2');

    mark = 'g10';
    // 10. 简化申报：目标/效果可选，骰值随申报携带
    const g10 = makeDb();
    const rollMessage = await call(
      requestApi.onRequestPost,
      g10.env,
      body({ targetText: undefined, effectText: undefined, roll: { expression: '3d6+4', dice: [2, 5, 6], bonus: 4, total: 17, label: '火焰伤害' } }),
      playerToken,
    );
    const rollRow = rollMessage.body?.id ? g10.db.messages.get(rollMessage.body.id) : null;
    const rollPayload = rollRow ? JSON.parse(rollRow.payload) : null;

    mark = 'return';
    return {
      request: { okRequest, unbound, wrongCampaignChar, unknownSpell, badMethod, dmRequest, missingMaterialRequest },
      approve: {
        status: approve.status, body: approve.body,
        again: approveAgain.body, char: passedChar, request: passedRequest, result: resultRow,
        logCount: g2.db.logs.size, notDm,
      },
      reject: { status: reject.status, char: rejectedChar, request: rejectedRequest, result: rejectedResult },
      cancel: { cancelled, cancelAgain, decideCancelled },
      missing: { message: missingMessage, reject: missingReject, statusAfter: missingAfter, waive: waived, char: waivedChar, detail: waivedDetail },
      drift: { response: drift, row: driftRow, logs: g6.db.logs.size, results: [...g6.db.messages.values()].filter((m) => m.type === 'spell_result').length },
      conflict: { response: conflict, row: conflictRow, logs: g7.db.logs.size, results: [...g7.db.messages.values()].filter((m) => m.type === 'spell_result').length },
      scroll: { message: scrollMessage, approve: scrollApprove, char: scrollChar },
      cross: crossDecision,
      simplified: { message: rollMessage, payload: rollPayload },
    };
    } catch (error) {
      return { debug: { mark, message: error.message, stack: error.stack } };
    }
  });

  if (result.debug) { console.log(JSON.stringify(result.debug, null, 2)); process.exit(1); }
  const r = result;
  check('B1 玩家绑定角色可发起申报且服务端返回成本', r.request.okRequest.status === 200 && r.request.okRequest.body.cost.slotLevel === 3, r.request.okRequest);
  check('B2 未绑定角色发起 403', r.request.unbound.status === 403, r.request.unbound);
  check('B3 跨团组角色 404', r.request.wrongCampaignChar.status === 404, r.request.wrongCampaignChar);
  check('B4 未知法术 404', r.request.unknownSpell.status === 404, r.request.unknownSpell);
  check('B5 非法施法方式 400', r.request.badMethod.status === 400, r.request.badMethod);
  check('B6 DM 可代录并投给自己', r.request.dmRequest.status === 200, r.request.dmRequest);
  check('B7 材料缺失仍可申报（成本标记不满足）', r.request.missingMaterialRequest.status === 200 && r.request.missingMaterialRequest.body.cost.satisfied === false, r.request.missingMaterialRequest);

  check('C1 审批通过 200', r.approve.status === 200 && r.approve.body.approved === true, r.approve.body);
  check('C2 审批扣 3 环法术位 0→1', r.approve.char.spells.spellSlots.level3.used === 1, r.approve.char.spells.spellSlots.level3);
  check('C3 写 1 条施法日志', r.approve.logCount === 1, r.approve.logCount);
  check('C4 请求 answered 且回填结果消息', r.approve.request.status === 'answered' && !!r.approve.request.reply_message_id && r.approve.result.type === 'spell_result', r.approve.request);
  check('C5 重复审批幂等且不重复扣费', r.approve.again.idempotent === true && r.approve.logCount === 1 && r.approve.char.spells.spellSlots.level3.used === 1, r.approve.again);
  check('C6 非 DM 审批 403', r.approve.notDm.status === 403, r.approve.notDm);

  check('D1 驳回成功且角色卡不变', r.reject.status === 200 && r.reject.char.spells.spellSlots.level3.used === 0, r.reject);
  check('D2 驳回结果消息 approved=false + 理由', r.reject.request.status === 'answered' && r.reject.result.approved === false && r.reject.result.reason === '目标不合法', r.reject.result);

  check('E1 发起者可撤回 pending', r.cancel.cancelled.status === 200, r.cancel.cancelled);
  check('E2 重复撤回 409', r.cancel.cancelAgain.status === 409, r.cancel.cancelAgain);
  check('E3 已撤回申报不能再裁定', r.cancel.decideCancelled.status === 409, r.cancel.decideCancelled);

  check('F1 材料缺失且未豁免时审批 409', r.missing.reject.status === 409 && r.missing.reject.body.materialMissing === true, r.missing.reject);
  check('F2 失败审批回退为 pending', r.missing.statusAfter === 'pending', r.missing.statusAfter);
  check('F3 豁免材料后审批通过', r.missing.waive.status === 200, r.missing.waive);
  check('F4 豁免仍扣法术位', r.missing.char.spells.spellSlots.level1.used === 1, r.missing.char.spells.spellSlots.level1);
  check('F5 日志记录豁免原因与成本', r.missing.detail.waivedMaterials === true && r.missing.detail.reason === 'GM 提供材料', r.missing.detail);

  check('G1 角色卡版本漂移审批 409', r.drift.response.status === 409 && r.drift.response.body.versionDrift === true, r.drift.response);
  check('G2 版本漂移后请求回退 pending 且无日志/结果', r.drift.row.status === 'pending' && !r.drift.row.reply_message_id && r.drift.logs === 0 && r.drift.results === 0, r.drift);
  check('H1 batch 冲突补偿：请求回退、无日志/结果', r.conflict.response.status === 409 && r.conflict.row.status === 'pending' && r.conflict.logs === 0 && r.conflict.results === 0, r.conflict);
  check('I1 卷轴审批消耗卷轴', r.scroll.approve.status === 200 && !r.scroll.char.equipment.some((item) => item.childId === 'scroll-1'), r.scroll);
  check('I2 卷轴审批不占法术位', r.scroll.char.spells.spellSlots.level3.used === 0, r.scroll.char.spells.spellSlots.level3);
  check('J1 跨团组裁定 404', r.cross.status === 404, r.cross);
  check(
    'K1 目标/效果可选 + 骰值随申报保存',
    r.simplified.message.status === 200 &&
      r.simplified.payload &&
      r.simplified.payload.targetText === undefined &&
      r.simplified.payload.effectText === undefined &&
      r.simplified.payload.roll?.expression === '3d6+4' &&
      r.simplified.payload.roll?.total === 17 &&
      r.simplified.payload.roll?.bonus === 4,
    r.simplified,
  );

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
