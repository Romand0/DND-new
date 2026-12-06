#!/usr/bin/env node
// 法术流程种子批次进度：以 catalog.json 的 subBatch 为唯一口径，对比已入库种子流程。
// 用法：node scripts/flow-seed-progress.mjs [--json]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = join(ROOT, '.monkeycode/specs/spell-flow-seed/catalog.json');
const FLOW_DIR = join(ROOT, 'src/data/flows');

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : name.endsWith('.flow.json') ? [full] : [];
  });
}

function loadSeedSpellIds() {
  return new Set(
    walk(FLOW_DIR)
      .map((file) => JSON.parse(readFileSync(file, 'utf8')).spellId)
      .filter(Boolean),
  );
}

const catalog = JSON.parse(readFileSync(CATALOG, 'utf8'));
const done = loadSeedSpellIds();

const groups = new Map();
for (const entry of catalog) {
  const key = entry.subBatch || entry.batch;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(entry);
}

const summary = [];
for (const [subBatch, entries] of groups) {
  const remaining = entries.filter((entry) => !done.has(entry.spellId));
  summary.push({
    subBatch,
    total: entries.length,
    done: entries.length - remaining.length,
    remaining: remaining.map((entry) => ({
      spellId: entry.spellId,
      name: entry.name,
      level: entry.level,
      concentration: !!entry.concentration,
    })),
  });
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(summary, null, 2));
  process.exit(0);
}

const total = catalog.length;
const totalDone = catalog.filter((entry) => done.has(entry.spellId)).length;
console.log(`法术流程种子进度：${totalDone}/${total} 已入库，剩余 ${total - totalDone}\n`);
for (const group of summary) {
  const pct = group.total === 0 ? 0 : Math.round((group.done / group.total) * 100);
  console.log(`${group.subBatch}: ${group.done}/${group.total} (${pct}%)`);
  if (group.remaining.length > 0) {
    const list = group.remaining
      .map((entry) => `${entry.name}(${entry.level}环${entry.concentration ? '·专注' : ''})`)
      .join('、');
    console.log(`  剩余 ${group.remaining.length}：${list}`);
  }
}
