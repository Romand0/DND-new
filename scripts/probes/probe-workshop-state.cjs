// Data-level probe: 创意工坊状态机与本地 store（P1）
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';
const QUIET = process.env.QUIET === '1' || process.argv.includes('--quiet');

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    if (!QUIET) console.log(`PASS ${name}`);
  } else {
    fail++;
    console.log(`FAIL ${name}`, extra === undefined ? '' : JSON.stringify(extra));
  }
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newContext().then((ctx) => ctx.newPage());
  page.on('pageerror', (e) => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });

  const result = await page.evaluate(async () => {
    const state = await import('/src/lib/workshopState.ts');
    const store = (await import('/src/data/workshopStore.ts')).default;

    const player = { userId: 'u-player', isDM: false };
    const dm = { userId: 'u-dm', isDM: true };
    const transitions = {
      draftToPendingAuthor: state.canTransition('draft', 'pending', player, true),
      draftToPendingOther: state.canTransition('draft', 'pending', player, false),
      draftToPublishedPlayer: state.canTransition('draft', 'published', player, true),
      draftToPublishedDm: state.canTransition('draft', 'published', dm, true),
      pendingToWithdrawAuthor: state.canTransition('pending', 'withdrawn', player, true),
      pendingToWithdrawOther: state.canTransition('pending', 'withdrawn', player, false),
      pendingToRejectPlayer: state.canTransition('pending', 'rejected', player, false),
      pendingToRejectDm: state.canTransition('pending', 'rejected', dm, false),
      publishedToPending: state.canTransition('published', 'pending', dm, true),
      rejectedResubmit: state.canTransition('rejected', 'pending', player, true),
      illegalDraftToWithdraw: state.canTransition('draft', 'withdrawn', player, true),
    };

    const visibility = {
      publishedPlayer: state.isVisibleTo({ status: 'published', authorId: 'other' }, player),
      pendingAuthor: state.isVisibleTo({ status: 'pending', authorId: 'u-player' }, player),
      pendingOther: state.isVisibleTo({ status: 'pending', authorId: 'other' }, player),
      pendingDm: state.isVisibleTo({ status: 'pending', authorId: 'other' }, dm),
    };

    const permissions = {
      editDraft: state.isEditable('draft'),
      editPending: state.isEditable('pending'),
      withdrawOwn: state.canWithdraw({ status: 'pending', authorId: 'u-player' }, player),
      withdrawOther: state.canWithdraw({ status: 'pending', authorId: 'other' }, player),
      reviewPending: state.canReview({ status: 'pending' }, dm),
      reviewPlayer: state.canReview({ status: 'pending' }, player),
      publishDraft: state.canPublishDirect({ status: 'draft', authorId: 'u-player' }, dm),
      rejectNote: state.needsReviewNote('pending', 'reject'),
      approveNote: state.needsReviewNote('pending', 'approve'),
    };

    // 本地 store 8 件套：create/get/getAll/update/delete/subscribe
    let notifications = 0;
    const unsubscribe = store.subscribe(() => { notifications++; });
    const base = {
      id: 'probe-sub-1',
      campaignId: 'probe',
      kind: 'equipment',
      targetId: 'probe-target',
      status: 'draft',
      title: '探针装备',
      payload: { name: '探针装备' },
      authorId: 'u-player',
      revisionNo: 1,
      createdAt: 1,
      updatedAt: 1,
    };
    store.create(base);
    const created = store.get('probe-sub-1');
    const allDraft = store.getAll({ kind: 'equipment', status: 'draft' }).length;
    store.update('probe-sub-1', { title: '已更新', updatedAt: 2 });
    const updated = store.get('probe-sub-1');
    const notFound = store.get('missing');
    store.delete('probe-sub-1');
    const deleted = store.get('probe-sub-1');
    unsubscribe();

    // P2: 恢复种子端点（拦截 fetch 断言 URL/方法/回填）
    const fetchCalls = [];
    const origFetch = window.fetch;
    window.fetch = async (url, opts) => {
      fetchCalls.push({ url: String(url), method: opts?.method });
      return new Response(JSON.stringify({ ok: true, deleted: 2 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const resetDeleted = await store.resetSeed('equipment', 'seed-1');
    window.fetch = origFetch;

    // P3: 技能模板读取（拦截 fetch 断言端点与缓存）
    const abilityCalls = [];
    window.fetch = async (url, opts) => {
      abilityCalls.push({ url: String(url), method: opts?.method });
      return new Response(
        JSON.stringify([
          {
            id: 'ability-1',
            name: '探针技能',
            category: 'feat',
            description: '探针描述',
            feature: { name: '探针技能', description: '探针描述', category: '专长' },
            createdAt: 1,
            updatedAt: 1,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };
    const abilities = await store.fetchAbilities();
    const cachedAbilities = store.getAbilities();
    window.fetch = origFetch;

    // P4: 法术复合条目绑定流程（保存草稿携带 flowPayload）
    const draftCalls = [];
    window.fetch = async (url, opts) => {
      draftCalls.push({ url: String(url), method: opts?.method, body: opts?.body });
      return new Response(
        JSON.stringify({
          id: 'sub-spell',
          campaignId: 'probe',
          kind: 'spell',
          targetId: 'ws-sub-spell',
          status: 'draft',
          title: '探针法术',
          payload: { name: '探针法术' },
          flowPayload: { id: 'flow-probe', name: '探针流程' },
          authorId: 'u-dm',
          revisionNo: 1,
          createdAt: 1,
          updatedAt: 1,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };
    await store.saveDraft('sub-spell', { flowPayload: { id: 'flow-probe', name: '探针流程' } });
    window.fetch = origFetch;

    // P5: 归档/恢复/永久删除端点（断言 URL 与方法）
    const itemCalls = [];
    window.fetch = async (url, opts) => {
      itemCalls.push({ url: String(url), method: opts?.method });
      return new Response(JSON.stringify({ ok: true, archived: true, deleted: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    await store.archiveItem('spell', 'ws-spell-1');
    await store.unarchiveItem('spell', 'ws-spell-1');
    await store.deleteItem('ability', 'ability-1');
    window.fetch = origFetch;

    return {
      statuses: state.WORKSHOP_STATUSES,
      labels: Object.keys(state.WORKSHOP_STATUS_LABELS).length,
      transitions,
      visibility,
      permissions,
      store: {
        created: !!created,
        allDraft,
        updatedTitle: updated?.title,
        notFound: notFound === null,
        deleted: deleted === null,
        notifications,
      },
      reset: { fetchCalls, resetDeleted },
      ability: { abilityCalls, abilities, cachedAbilities },
      spellBinding: { draftCalls },
      items: { itemCalls },
    };
  });

  check('状态枚举 5 种', result.statuses.length === 5, result.statuses);
  check('状态标签齐全', result.labels === 5, result.labels);
  check('草稿→待审：作者可提交', result.transitions.draftToPendingAuthor === true);
  check('草稿→待审：非作者不可提交', result.transitions.draftToPendingOther === false);
  check('草稿→发布：玩家不可直发', result.transitions.draftToPublishedPlayer === false);
  check('草稿→发布：DM 可直发', result.transitions.draftToPublishedDm === true);
  check('待审→撤回：作者可撤回', result.transitions.pendingToWithdrawAuthor === true);
  check('待审→撤回：非作者不可撤回', result.transitions.pendingToWithdrawOther === false);
  check('待审→驳回：玩家不可审核', result.transitions.pendingToRejectPlayer === false);
  check('待审→驳回：DM 可审核', result.transitions.pendingToRejectDm === true);
  check('已发布不可回退待审', result.transitions.publishedToPending === false);
  check('驳回后可重新提交', result.transitions.rejectedResubmit === true);
  check('草稿不可直接撤回', result.transitions.illegalDraftToWithdraw === false);
  check('已发布对普通成员可见', result.visibility.publishedPlayer === true);
  check('待审对作者可见', result.visibility.pendingAuthor === true);
  check('待审对他人不可见', result.visibility.pendingOther === false);
  check('待审对 DM 可见', result.visibility.pendingDm === true);
  check('仅 draft 可编辑', result.permissions.editDraft === true && result.permissions.editPending === false);
  check('仅作者可撤回', result.permissions.withdrawOwn === true && result.permissions.withdrawOther === false);
  check('仅 DM 可审核', result.permissions.reviewPending === true && result.permissions.reviewPlayer === false);
  check('DM 可直发草稿', result.permissions.publishDraft === true);
  check('仅驳回要求审核意见', result.permissions.rejectNote === true && result.permissions.approveNote === false);
  check('store create/get/getAll', result.store.created && result.store.allDraft === 1, result.store);
  check('store update 更新标题', result.store.updatedTitle === '已更新', result.store);
  check('store get 未命中返回 null', result.store.notFound === true);
  check('store delete 生效', result.store.deleted === true);
  check('store subscribe 收到变更', result.store.notifications >= 3, result.store);
  check(
    '恢复种子请求 URL 正确',
    result.reset.fetchCalls.length === 1 &&
      result.reset.fetchCalls[0].method === 'POST' &&
      result.reset.fetchCalls[0].url.includes('/workshop/items/equipment/seed-1/reset-seed'),
    result.reset,
  );
  check('恢复种子回填删除条数', result.reset.resetDeleted === 2, result.reset);
  check(
    '技能模板读取端点正确',
    result.ability.abilityCalls.length === 1 &&
      result.ability.abilityCalls[0].url.includes('/workshop/abilities'),
    result.ability,
  );
  check(
    '技能模板读取并缓存',
    result.ability.abilities.length === 1 && result.ability.cachedAbilities.length === 1,
    result.ability,
  );
  check(
    '法术复合条目保存携带 flowPayload',
    result.spellBinding.draftCalls.length === 1 &&
      result.spellBinding.draftCalls[0].method === 'PUT' &&
      String(result.spellBinding.draftCalls[0].body || '').includes('flow-probe'),
    result.spellBinding,
  );
  check(
    '归档请求端点正确',
    result.items.itemCalls[0]?.method === 'POST' &&
      result.items.itemCalls[0]?.url.includes('/workshop/items/spell/ws-spell-1/archive'),
    result.items,
  );
  check(
    '恢复归档请求端点正确',
    result.items.itemCalls[1]?.method === 'POST' &&
      result.items.itemCalls[1]?.url.includes('/workshop/items/spell/ws-spell-1/unarchive'),
    result.items,
  );
  check(
    '永久删除请求端点正确',
    result.items.itemCalls[2]?.method === 'DELETE' &&
      result.items.itemCalls[2]?.url.includes('/workshop/items/ability/ability-1'),
    result.items,
  );

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
