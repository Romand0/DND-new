#!/usr/bin/env node
const path = require('node:path');
const { buildSync } = require('esbuild');

const QUIET = process.env.QUIET === '1' || process.argv.includes('--quiet');
let pass = 0;
let fail = 0;

function check(name, cond, extra) {
  if (cond) {
    pass += 1;
    if (!QUIET) console.log(`PASS ${name}`);
  } else {
    fail += 1;
    console.log(`FAIL ${name}`);
    if (extra !== undefined) console.log('  ', extra);
  }
}

const root = path.resolve(__dirname, '../..');
const bundle = buildSync({
  entryPoints: [path.join(root, 'src/lib/search/engine.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  write: false,
});

const moduleRef = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(moduleRef, moduleRef.exports, require);
const { normalizeText, tokenize, buildIndex, searchIndex } = moduleRef.exports;

function doc(id, title, options = {}) {
  return {
    providerId: options.providerId || 'equipment',
    id,
    title,
    titleEn: options.titleEn,
    route: `/x/${id}`,
    fields: options.fields || [],
  };
}

check('1 NFKC 全角与大小写归一', normalizeText('Ｆｉｒｅ　ＢＡＬＬ') === 'fire ball', normalizeText('Ｆｉｒｅ　ＢＡＬＬ'));
check('2 全角加号数字保留', JSON.stringify(tokenize('＋１ 长剑')) === JSON.stringify(['+1', '长剑']), tokenize('＋１ 长剑'));
check('3 中英混合分词', JSON.stringify(tokenize('Fireball, 火球术')) === JSON.stringify(['fireball', '火球术']), tokenize('Fireball, 火球术'));
check('4 空查询不命中', searchIndex(buildIndex([doc('a', '火球术')]), '   ').length === 0);

const index = buildIndex([
  doc('exact', '火球'),
  doc('prefix', '火球术'),
  doc('contains', '大火球'),
  doc('en', '火球卷轴', { titleEn: 'Fireball Scroll' }),
  doc('desc', '冰锥术', { fields: [{ key: 'description', label: '描述', text: '喷出火焰', weight: 10 }] }),
  doc('category', '烈焰法杖', { fields: [{ key: 'category', label: '分类', text: '火球类', weight: 25 }] }),
]);

const fire = searchIndex(index, '火球');
check('5 中文子串命中', fire.length > 0, fire.map((hit) => hit.doc.id));
check('6 标题精确优先', fire[0]?.doc.id === 'exact', fire.map((hit) => [hit.doc.id, hit.score]));
check('7 标题前缀次之', fire[1]?.doc.id === 'prefix', fire.map((hit) => [hit.doc.id, hit.score]));
const prefixIdx = fire.findIndex((hit) => hit.doc.id === 'prefix');
const containsIdx = fire.findIndex((hit) => hit.doc.id === 'contains');
check('8 标题包含再次之', containsIdx > prefixIdx && fire[containsIdx].score < fire[prefixIdx].score, fire.map((hit) => [hit.doc.id, hit.score]));
check('9 英文名可命中', searchIndex(index, 'fireball').some((hit) => hit.doc.id === 'en'), searchIndex(index, 'fireball').map((hit) => hit.doc.id));
check('10 纯描述弱命中被过滤', !fire.some((hit) => hit.doc.id === 'desc'), fire.map((hit) => hit.doc.id));
check('11 分类命中保留', fire.some((hit) => hit.doc.id === 'category'), fire.map((hit) => hit.doc.id));

const andIndex = buildIndex([doc('and', '火球术'), doc('partial', '火球')]);
check('12 多词 AND 命中', searchIndex(andIndex, '火球 术').some((hit) => hit.doc.id === 'and'));
check('13 多词缺一不命中', !searchIndex(andIndex, '火球 冰').some((hit) => hit.doc.id === 'and'));

const snippetIndex = buildIndex([
  doc('snippet', '测试条目', { fields: [
    { key: 'category', label: '分类', text: '分类 Fireball', weight: 25 },
    { key: 'description', label: '描述', text: '前缀😀😀😀这里出现 Fireball 之后继续文本', weight: 10 },
  ] }),
]);
const snippetHit = searchIndex(snippetIndex, 'fireball')[0];
check('14 摘要命中原文', snippetHit?.snippet?.match.toLowerCase() === 'fireball', snippetHit?.snippet);
check('15 标题命中不生成摘要', searchIndex(buildIndex([doc('t', 'Fireball')]), 'fireball')[0]?.snippet === undefined);

const stable = buildIndex([doc('b', '火球术'), doc('a', '火球术')]);
const stableHits = searchIndex(stable, '火球');
check('16 平局稳定排序', stableHits.length === 2, stableHits.map((hit) => hit.doc.id));

const large = [];
for (let i = 0; i < 2000; i += 1) {
  large.push(doc(`bulk-${i}`, `测试武器 ${i}`, {
    titleEn: `Test Weapon ${i}`,
    fields: [
      { key: 'category', label: '分类', text: i % 2 === 0 ? '武器 长剑' : '护甲 轻甲', weight: 25 },
      { key: 'description', label: '描述', text: '这是一段较长的描述文本，用于模拟真实装备条目内容。'.repeat(20), weight: 10 },
    ],
  }));
}

const buildStart = performance.now();
const largeIndex = buildIndex(large);
const buildMs = performance.now() - buildStart;
const samples = [];
for (let i = 0; i < 100; i += 1) {
  const start = performance.now();
  searchIndex(largeIndex, i % 3 === 0 ? '长剑' : i % 3 === 1 ? 'test weapon' : '测试武器', 20);
  samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))];
check('17 2000 条索引构建 < 2s', buildMs < 2000, `${buildMs.toFixed(1)}ms`);
check('18 查询 P95 < 50ms', p95 < 50, `${p95.toFixed(2)}ms`);

if (!QUIET) {
  console.log(`SUMMARY pass=${pass} fail=${fail} build=${buildMs.toFixed(1)}ms p95=${p95.toFixed(2)}ms`);
}
process.exit(fail > 0 ? 1 : 0);
