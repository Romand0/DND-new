// E2E probe: 法术库种子 ∪ 云端增量（覆盖/墓碑/自建）合并契约。
// 断言：种子 360 条可见；旧快照不遮蔽种子；编辑种子派生覆盖行；删除种子写墓碑。
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5174';
const QUIET = process.env.QUIET === '1' || process.argv.includes('--quiet');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; if (!QUIET) console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`, extra === undefined ? '' : JSON.stringify(extra)); }
}

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const USER = { id: 'e2e', username: 'e2e-dm', role: 'dm', isAdmin: true };
  await ctx.addInitScript((u) => {
    localStorage.setItem('auth_token', 'e2e-fake-token');
    localStorage.setItem('auth_user', JSON.stringify(u));
    localStorage.setItem('dnd-current-campaign', 'probe-camp');
  }, USER);
  await ctx.route('**/api/auth/me', (r) => r.fulfill({ json: { user: USER } }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('PAGE ERROR:', e.message));
  await page.goto(BASE + '/spells', { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);

  const out = await page.evaluate(async () => {
    const res = {};
    const { setRulebookScope } = await import('/src/data/libraryScope.ts');
    setRulebookScope(['玩家手册 2014']);
    const idx = await fetch('/seed/%E7%B4%A2%E5%BC%95.json', { cache: 'no-cache' }).then((r) => r.json());
    res.indexVersion = idx.version;
    res.indexSpellCount = idx.kinds?.spells?.count;
    res.indexShardCount = idx.kinds?.spells?.shards?.length;
    const { loadSpellSeed, getCachedSpellSeed } = await import('/src/data/spellSeed.ts');
    const seed = await loadSpellSeed();
    res.seedCount = seed.length;
    res.cachedCount = getCachedSpellSeed()?.length ?? 0;
    const { getSeedSourcePath } = await import('/src/data/seedLoader.ts');
    res.sourcePath = getSeedSourcePath('spells', 'fireball');

    const { spellStore } = await import('/src/data/spellStore.ts');
    await spellStore.fetchAll().catch(() => {});

    const raw0 = spellStore.getAllRaw();
    res.mergedCount = raw0.length;
    const fire = raw0.find((s) => s.id === 'fireball');
    res.hasFire = !!fire;

    // 旧快照（无 seedId、id 命中种子）不得遮蔽种子
    if (fire) {
      spellStore.save([
        ...spellStore.getAllRaw(),
        { ...fire, name: 'STALE-SNAPSHOT' },
      ]);
      res.seedWins = spellStore.getById('fireball')?.name === fire.name;
    }

    // 编辑种子 → 派生覆盖行（无后端时 api 会抛错，但本地覆盖行已落缓存）
    if (fire) {
      try { await spellStore.saveItem({ ...fire, name: fire.name + '·改' }); } catch {}
      const fb = spellStore.getById('fireball');
      res.overlaySeedId = fb?.seedId === 'fireball';
      res.overlayVisible = fb?.name === fire.name + '·改';
    }

    // 删除种子 → 墓碑行
    const before = spellStore.getAllRaw().some((s) => s.id === 'foresight');
    try { await spellStore.deleteItem('foresight'); } catch {}
    res.foresightBefore = before;
    res.tombstoneHides = !spellStore.getAllRaw().some((s) => s.id === 'foresight');

    return res;
  });

  check('index has no-cache version', typeof out.indexVersion === 'string', out);
  check('index spells count 360', out.indexSpellCount === 360, out);
  check('index spells shards 10', out.indexShardCount === 10, out);
  check('seed loaded 360', out.seedCount === 360, out);
  check('seed cached copy 360', out.cachedCount === 360, out);
  check('seed source path resolves 3环', /玩家手册2014\/法术\/3环\.json$/.test(out.sourcePath ?? ''), out.sourcePath);
  check('merged visible 360', out.mergedCount === 360, out);
  check('fireball present', out.hasFire === true);
  check('legacy snapshot does not shadow seed', out.seedWins === true);
  check('edit seed derives overlay', out.overlaySeedId === true);
  check('overlay points back to seed', out.overlaySeedId === true);
  check('overlay visible in merged view', out.overlayVisible === true);
  check('foresight present before delete', out.foresightBefore === true);
  check('tombstone hides seed', out.tombstoneHides === true);

  await browser.close();
  console.log(`==== probe-spell-seed: ${pass} pass, ${fail} fail ====`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
