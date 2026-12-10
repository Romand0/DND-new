// 探针：装备跨书重印展示去重——纯引擎断言，无 UI
// 运行：QUIET=1 node scripts/probes/probe-equipment-reprint.cjs
// 背景：模组附录常重印核心书物品（LMoP 魔法飞弹魔杖 = 城主指南版），id 带书前缀故 id 查重抓不到；
//       getAll 在展示层按 nameEn 折叠，优先核心书措辞。本探针验证折叠规则 + 真实种子落账。
const fs = require('fs');
const path = require('path');
const { createJiti } = require('jiti');

const QUIET = !!process.env.QUIET;
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; if (!QUIET) console.log('PASS ' + name); }
  else { fail++; failures.push(name); console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)); }
}

const jiti = createJiti(__filename, { alias: { '@': path.resolve(__dirname, '../../src') } });

function loadSeedEquipments() {
  const ROOT = path.resolve(__dirname, '../../public/seed');
  const out = [];
  for (const book of fs.readdirSync(ROOT)) {
    const dir = path.join(ROOT, book, '装备');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (Array.isArray(data)) out.push(...data);
    }
  }
  return out;
}

async function main() {
  const { dedupeByContentIdentity, contentIdentity } = await jiti.import('@/data/libraryMerge');

  // ---- 规则单测：合成数据 ----
  const mk = (id, name, nameEn, source) => ({ id, name, nameEn, source });
  const dup = [
    mk('lmop-magic-魔法飞弹魔杖', '魔法飞弹魔杖', 'Wand of Magic Missiles', '凡达林的失落矿坑'),
    mk('magic-魔法飞弹魔杖', '魔法飞弹魔杖', 'Wand of Magic Missiles', '城主指南 2014'),
    mk('lmop-magic-蜘蛛法杖', '蜘蛛法杖', 'Spider Staff', '凡达林的失落矿坑'),
  ];
  const out = dedupeByContentIdentity(dup);
  check('规则：同名重印折叠为 1 条', out.filter(x => x.name === '魔法飞弹魔杖').length === 1, out.length);
  check('规则：保留核心书措辞（城主指南）', out.find(x => x.name === '魔法飞弹魔杖')?.source === '城主指南 2014', out.find(x => x.name === '魔法飞弹魔杖')?.source);
  check('规则：独有物品不被折叠', out.some(x => x.name === '蜘蛛法杖'), out.map(x => x.name));
  const onlyModule = dedupeByContentIdentity([dup[0]]);
  check('规则：仅模组书在范围内时保留重印', onlyModule.length === 1, onlyModule.length);
  check('规则：大小写/空格归一', contentIdentity({ nameEn: 'Wand of  Magic Missiles' }) === contentIdentity({ nameEn: 'wand of magic missiles' }), contentIdentity({ nameEn: 'Wand of  Magic Missiles' }));

  // ---- 真实种子落账：全装备库跨书折叠 ----
  const all = loadSeedEquipments();
  const deduped = dedupeByContentIdentity(all);
  const dupBefore = all.filter(x => x.name === '魔法飞弹魔杖');
  const dupAfter = deduped.filter(x => x.name === '魔法飞弹魔杖');
  check('种子：装备库 454 条', all.length === 454, all.length);
  check('种子：折叠前魔法飞弹魔杖 2 条', dupBefore.length === 2, dupBefore.map(x => x.id));
  check('种子：折叠后魔法飞弹魔杖 1 条', dupAfter.length === 1, dupAfter.map(x => x.id));
  check('种子：折叠后保留城主指南版', dupAfter[0]?.id === 'magic-魔法飞弹魔杖', dupAfter[0]?.id);
  check('种子：独有蜘蛛法杖/防护法杖保留', ['蜘蛛法杖', '防护法杖'].every(n => deduped.some(x => x.name === n)), null);
  const removed = all.length - deduped.length;
  check('种子：至少折叠 9 条精确重印', removed >= 9, removed);

  // 折叠后不再有不同 id 但同内容身份的条目
  const seen = new Map();
  let identityCollisions = 0;
  for (const it of deduped) {
    const k = contentIdentity(it);
    if (!k) continue;
    if (seen.has(k) && seen.get(k) !== it.id) identityCollisions++;
    seen.set(k, it.id);
  }
  check('种子：折叠后无残留同内容身份', identityCollisions === 0, identityCollisions);

  console.log(`\n装备重印探针: ${pass} passed, ${fail} failed（折叠掉 ${removed} 条）`);
  if (fail) { console.log('FAILED: ' + failures.join(', ')); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
