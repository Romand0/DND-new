#!/usr/bin/env node
/**
 * 法术种库 → public/seed/玩家手册2014/法术/ 分片 + 索引登记
 *
 * 迁移后分片是唯一事实源：默认不带参数运行时读取现有分片并重建索引；
 * 仅首次迁移使用 --from 从旧的单文件快照引导落分片。
 *
 * 用法：
 *   node scripts/build-spell-seed.mjs --from public/spells-fallback.json
 *   node scripts/build-spell-seed.mjs            # 校验分片并刷新索引
 *   node scripts/build-spell-seed.mjs --check    # 只校验索引/分片是否与数据一致
 *
 * 分片按法术环阶（0-9）拆分，条目按 id 排序，重复运行字节一致。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const optValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const flag = (name) => args.includes(name);

const OUT_DIR = path.resolve(optValue('--out', 'public/seed'));
const BOOK_DIR = '玩家手册2014';
const SPELL_DIR = path.join(OUT_DIR, BOOK_DIR, '法术');
const INDEX_PATH = path.join(OUT_DIR, '索引.json');
const DATE = optValue('--date', new Date().toISOString().slice(0, 10));
const FROM = optValue('--from', null);
const CHECK = flag('--check');

const LEVEL_LABEL = ['戏法', '1环', '2环', '3环', '4环', '5环', '6环', '7环', '8环', '9环'];

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function normalizeSpell(raw, index) {
  if (!raw || typeof raw !== 'object') fail(`法术[${index}] 不是对象`);
  const id = String(raw.id ?? '').trim();
  const name = String(raw.name ?? '').trim();
  if (!id) fail(`法术[${index}] 缺少 id`);
  if (!name) fail(`法术[${index}] (${id}) 缺少 name`);
  if (!Number.isInteger(raw.level) || raw.level < 0 || raw.level > 9) {
    fail(`法术 ${id} level 非法: ${JSON.stringify(raw.level)}`);
  }
  if (typeof raw.school !== 'string' || raw.school.trim() === '') fail(`法术 ${id} 缺少 school`);
  if (!Array.isArray(raw.classes)) fail(`法术 ${id} classes 应为数组`);
  const source = raw.source || '玩家手册 2014';
  if (!String(source).includes('玩家手册')) fail(`法术 ${id} 来源非玩家手册: ${source}`);
  return { ...raw, source: '玩家手册 2014', campaignId: null };
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function shardPath(level) {
  return `${BOOK_DIR}/法术/${LEVEL_LABEL[level]}.json`;
}

function readShards() {
  const spells = [];
  for (let level = 0; level <= 9; level++) {
    const file = path.join(SPELL_DIR, `${LEVEL_LABEL[level]}.json`);
    if (!fs.existsSync(file)) continue;
    let list;
    try {
      list = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      fail(`${path.relative(ROOT, file)} JSON 解析失败: ${e.message}`);
    }
    if (!Array.isArray(list)) fail(`${path.relative(ROOT, file)} 应为数组`);
    list.forEach((s, i) => {
      const item = normalizeSpell(s, i);
      if (item.level !== level) fail(`${path.relative(ROOT, file)} 含 ${item.level} 环法术 ${item.id}`);
      spells.push(item);
    });
  }
  return spells;
}

function expectedShards(spells) {
  const byLevel = Array.from({ length: 10 }, () => []);
  for (const s of spells) byLevel[s.level].push(s);
  const out = [];
  for (let level = 0; level <= 9; level++) {
    const items = byLevel[level].sort((a, b) => a.id.localeCompare(b.id));
    if (items.length === 0) continue;
    const rel = shardPath(level);
    const text = JSON.stringify(items, null, 2) + '\n';
    out.push({
      level,
      rel,
      file: path.join(OUT_DIR, rel),
      text,
      meta: {
        book: BOOK_DIR,
        group: '法术',
        path: rel,
        count: items.length,
        bytes: Buffer.byteLength(text),
        gzip: zlib.gzipSync(Buffer.from(text)).length,
      },
    });
  }
  return out;
}

function buildIndex(shards, spells) {
  if (!fs.existsSync(INDEX_PATH)) fail('缺少 public/seed/索引.json，无法登记法术库');
  const idx = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
  const nextMeta = {
    label: '法术库',
    count: spells.length,
    shards: shards.map((s) => s.meta),
  };
  const prev = idx.kinds?.spells;
  const same = prev && JSON.stringify(prev) === JSON.stringify(nextMeta);
  idx.kinds = { ...(idx.kinds || {}), spells: nextMeta };
  if (!same) {
    const base = String(idx.version || '0').split('.')[0];
    const seq = Number(String(idx.version || '0').split('.')[1]) || 0;
    idx.version = base === DATE ? `${DATE}.${seq + 1}` : `${DATE}.1`;
    idx.generatedAt = DATE;
    idx.versionNote = `${idx.versionNote ? idx.versionNote + '；' : ''}法术库按环阶分片`;
  }
  return { idx, text: JSON.stringify(idx, null, 2) + '\n', changed: !same };
}

const bootstrap = FROM ? JSON.parse(fs.readFileSync(path.resolve(FROM), 'utf8')) : null;
const spells = bootstrap
  ? (Array.isArray(bootstrap) ? bootstrap : fail('--from 文件应为法术数组')).map(normalizeSpell)
  : readShards();
if (spells.length === 0) fail('没有法术数据，拒绝生成空种子');

const seen = new Set();
for (const s of spells) {
  if (seen.has(s.id)) fail(`法术 id 重复: ${s.id}`);
  seen.add(s.id);
}

const shards = expectedShards(spells);
const { idx, text: indexText, changed } = buildIndex(shards, spells);

if (CHECK) {
  const stale = [];
  for (const s of shards) {
    const cur = fs.existsSync(s.file) ? fs.readFileSync(s.file, 'utf8') : '';
    if (cur !== s.text) stale.push(s.rel);
  }
  if (fs.readFileSync(INDEX_PATH, 'utf8') !== indexText) stale.push('索引.json');
  if (stale.length > 0) {
    fail(`法术种子产物过期，请运行 "npm run spell-seed" 重新生成：\n  - ${stale.join('\n  - ')}`);
  }
  console.log(`[spell-seed] 校验通过：${spells.length} 条 / ${shards.length} 分片`);
  process.exit(0);
}

for (const s of shards) writeJson(s.file, JSON.parse(s.text));
writeJson(INDEX_PATH, idx);
console.log(
  `[spell-seed] 已生成：${spells.length} 条 -> ${shards.length} 个分片` +
    `（索引 v${idx.version}${changed ? '' : '，未变化'}）`
);
