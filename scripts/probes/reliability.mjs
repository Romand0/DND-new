#!/usr/bin/env node
import path from 'node:path';
import {
  DEFAULT_MANIFEST_PATH,
  DEFAULT_LEDGER_PATH,
  loadManifest,
  computeBaseHash,
  computeDomainBundleHash,
  loadLedger,
  saveLedger,
  evaluateReliability,
  markEscape,
} from './lib.mjs';

const HELP = `可靠度账本管理

用法:
  node scripts/probes/reliability.mjs status [--task-type <type>] [--domain <domain>] [--ledger <path>]
  node scripts/probes/reliability.mjs escape --task-type <type> --domain <domain> [--note <text>] [--ledger <path>]

说明:
  status 按当前基础层 hash 与领域 bundle hash 计算样本量、Wilson 95% 下界、ENV_INVALID 率与是否可豁免。
  escape 用于缺陷逃逸：立即清空该 task-type × domain 历史样本并撤销豁免，需重新累计样本。`;

function parse(argv) {
  const out = {
    command: argv[0] && !argv[0].startsWith('-') ? argv.shift() : 'status',
    taskType: null,
    domain: null,
    note: '',
    ledgerPath: DEFAULT_LEDGER_PATH,
    manifestPath: DEFAULT_MANIFEST_PATH,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) {
        console.error(`错误: ${arg} 缺少参数`);
        process.exit(1);
      }
      return argv[++i];
    };
    if (arg === '--task-type') out.taskType = next();
    else if (arg === '--domain') out.domain = next();
    else if (arg === '--note') out.note = next();
    else if (arg === '--ledger') out.ledgerPath = path.resolve(next());
    else if (arg === '--manifest') out.manifestPath = path.resolve(next());
    else if (arg === '--json') out.json = true;
    else if (arg === '--help' || arg === '-h') out.help = true;
    else {
      console.error(`错误: 未知参数 ${arg}`);
      process.exit(1);
    }
  }
  return out;
}

function main() {
  const opts = parse(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return;
  }
  const manifest = loadManifest(opts.manifestPath);
  const ledger = loadLedger(opts.ledgerPath);

  if (opts.command === 'escape') {
    if (!opts.taskType || !opts.domain) {
      console.error('错误: escape 需要 --task-type 与 --domain');
      process.exit(1);
    }
    if (!manifest.domains[opts.domain]) {
      console.error(`错误: 未知领域 ${opts.domain}`);
      process.exit(1);
    }
    markEscape(ledger, {
      taskType: opts.taskType,
      domain: opts.domain,
      note: opts.note,
    });
    saveLedger(ledger, opts.ledgerPath);
    console.log(`已记录逃逸并撤销豁免: ${opts.taskType}|${opts.domain}${opts.note ? `（${opts.note}）` : ''}`);
    return;
  }

  if (opts.command !== 'status') {
    console.error(`错误: 未知命令 ${opts.command}（可用: status, escape）`);
    process.exit(1);
  }

  const baseInfo = computeBaseHash(manifest);
  const rows = [];
  for (const [key, entry] of Object.entries(ledger.keys || {})) {
    if (opts.taskType && entry.taskType !== opts.taskType) continue;
    if (opts.domain && entry.domain !== opts.domain) continue;
    if (!manifest.domains[entry.domain]) continue;
    const bundleHash = computeDomainBundleHash(manifest, entry.domain, baseInfo.hash);
    const stats = evaluateReliability(entry, bundleHash, manifest.reliability);
    rows.push({
      key,
      taskType: entry.taskType,
      domain: entry.domain,
      escapes: (entry.escapes || []).length,
      ...stats,
    });
  }
  rows.sort((a, b) => a.key.localeCompare(b.key));
  if (opts.json) {
    console.log(JSON.stringify({ baseHash: baseInfo.hash, rows }, null, 2));
    return;
  }
  if (!rows.length) {
    console.log('暂无可靠度记录');
    return;
  }
  for (const row of rows) {
    console.log(
      `${row.key}: 样本 ${row.samples}，通过 ${row.pass}/${row.samples}（${(row.passRate * 100).toFixed(1)}%），Wilson下界 ${row.wilsonLower.toFixed(3)}，ENV_INVALID ${row.envInvalid}/${row.total}（${(row.envRate * 100).toFixed(1)}%），逃逸 ${row.escapes} → ${row.eligible ? '可豁免' : `不可豁免（${row.reasons.join('；')}）`}`,
    );
  }
}

main();
