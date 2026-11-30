// E2E probe: 流程种子（public/flows-seed.json）载入、spellId 自绑定与本地镜像优先。
// 断言：fireball 种子可见且为已发布；按 spellId 可解析；编译图含预期节点；同 id 本地镜像覆盖种子。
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

  const out = await page.evaluate(async () => {
    const res = {};
    const manifest = await fetch('/flows-seed-manifest.json').then((r) => r.json());
    res.manifest = manifest;

    const flowSeed = await import('/src/data/flowSeed.ts');
    const seed = await flowSeed.loadFlowSeed();
    res.seedCount = seed.length;
    const fire = flowSeed.getSeedFlow('spell:fireball');
    res.hasFire = !!fire;
    res.firePublished = fire?.publishedVersion === manifest.version;
    res.bySpell = flowSeed.getSeedFlowBySpellId('fireball')?.id;
    res.nodeTypes = (fire?.nodes ?? []).map((n) => n.type).sort();
    res.allHavePosition = (fire?.nodes ?? []).every(
      (n) => typeof n.position?.x === 'number' && typeof n.position?.y === 'number'
    );

    const mod = await import('/src/data/flowStore.ts');
    const flowStore = mod.default;
    res.storeResolve = flowStore.findPublishedBySpellId('fireball')?.id;
    res.storePublished = flowStore.getPublished('spell:fireball')?.name;
    res.storeCount = flowStore.getAll().filter((f) => f.id === 'spell:fireball').length;

    if (fire) {
      flowStore.save({ ...fire, name: 'LOCAL-OVERRIDE' });
      res.localWins = flowStore.getPublished('spell:fireball')?.name === 'LOCAL-OVERRIDE';
      res.noDuplicate = flowStore.getAll().filter((f) => f.id === 'spell:fireball').length === 1;
    }

    return res;
  });

  check('manifest has version', typeof out.manifest?.version === 'number', out.manifest);
  check('manifest count matches seed', out.manifest?.count === out.seedCount, out);
  check('seed fireball loaded', out.hasFire === true);
  check('seed fireball published', out.firePublished === true, out);
  check('spellId self-binding resolves', out.bySpell === 'spell:fireball', out.bySpell);
  for (const t of ['cast_start', 'select_target', 'saving_throw', 'scaled_effect', 'cast_end']) {
    check(`compiled node ${t}`, out.nodeTypes?.includes(t), out.nodeTypes);
  }
  check('all seed nodes positioned', out.allHavePosition === true);
  check('flowStore resolves by spellId', out.storeResolve === 'spell:fireball', out.storeResolve);
  check('flowStore exposes published seed', out.storePublished === '火球术', out.storePublished);
  check('no duplicate seed flow', out.storeCount === 1, out.storeCount);
  check('local mirror overrides seed', out.localWins === true, out);
  check('override keeps single entry', out.noDuplicate === true, out);

  await browser.close();
  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
