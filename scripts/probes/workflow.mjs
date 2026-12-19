#!/usr/bin/env node
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import {
  PROBE_DIR,
  ROOT,
  DEFAULT_MANIFEST_PATH,
  DEFAULT_LEDGER_PATH,
  normalizeChangedPath,
  matchGlob,
  loadManifest,
  computeBaseHash,
  computeDomainBundleHash,
  loadLedger,
  saveLedger,
  evaluateReliability,
  recordProbeResult,
} from './lib.mjs';

const HELP = `探针工作流：按变更领域路由、三态结果、可靠度豁免

用法:
  node scripts/probes/workflow.mjs [选项] [变更文件...]

选项:
  --all                    运行全部探针（默认无参数时也是全量）
  --changed <file...>      显式指定变更文件（可重复 / 也可直接用位置参数）
  --diff <ref>             通过 git diff 取变更文件（含未跟踪文件）
  --domain <name>          强制运行指定领域（可重复或逗号分隔）
  --task-type <type>       任务类型，用于记录可靠度（如 engine-logic / seed-content）
  --exempt                 仅当单领域路由时跳过该领域已获可靠度豁免的 engine/data 探针
  --no-record              本次不写入可靠度账本
  --ledger <path>          可靠度账本路径（默认 .monkeycode/probes/reliability.json）
  --plan                   只输出路由计划，不执行探针
  --json                   配合 --plan 输出 JSON
  --list-domains           列出领域与探针数
  --base-url <url>         dev server 地址（默认继承 BASE_URL 或 http://localhost:5174）
  --timeout <ms>           单个探针超时（默认 120000）
  --verbose                输出每个探针的 PASS 行
  --quiet                  只输出失败与汇总（默认开启）
  --help                   显示帮助

退出码: 0 全部通过/豁免；1 存在 ASSERT_FAIL；2 仅存在 ENV_INVALID（冷重启后重跑）`;

function fail(message) {
  console.error(`错误: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = {
    all: false,
    changed: [],
    domains: [],
    diff: null,
    taskType: null,
    exempt: false,
    noRecord: false,
    ledgerPath: DEFAULT_LEDGER_PATH,
    manifestPath: DEFAULT_MANIFEST_PATH,
    plan: false,
    json: false,
    listDomains: false,
    baseUrl: process.env.BASE_URL || 'http://localhost:5174',
    timeoutMs: 120000,
    verbose: false,
    quiet: true,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) fail(`${arg} 缺少参数`);
      return argv[++i];
    };
    if (arg === '--all') options.all = true;
    else if (arg === '--changed') options.changed.push(next());
    else if (arg === '--diff') options.diff = next();
    else if (arg === '--domain') {
      options.domains.push(...next().split(',').map((s) => s.trim()).filter(Boolean));
    } else if (arg === '--task-type') options.taskType = next();
    else if (arg === '--exempt') options.exempt = true;
    else if (arg === '--no-record') options.noRecord = true;
    else if (arg === '--ledger') options.ledgerPath = path.resolve(next());
    else if (arg === '--manifest') options.manifestPath = path.resolve(next());
    else if (arg === '--plan' || arg === '--dry-run') options.plan = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--list-domains') options.listDomains = true;
    else if (arg === '--base-url') options.baseUrl = next();
    else if (arg === '--timeout') options.timeoutMs = Number(next());
    else if (arg === '--verbose') {
      options.verbose = true;
      options.quiet = false;
    } else if (arg === '--quiet') options.quiet = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('-')) fail(`未知选项 ${arg}`);
    else options.changed.push(arg);
  }
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    fail('--timeout 必须是正数');
  }
  if (options.exempt && !options.taskType) fail('--exempt 需要同时提供 --task-type');
  return options;
}

function gitChangedFiles(ref) {
  try {
    const tracked = execFileSync(
      'git',
      ['-C', ROOT, 'diff', '--name-only', ref, '--'],
      { encoding: 'utf8' },
    );
    const untracked = execFileSync(
      'git',
      ['-C', ROOT, 'ls-files', '--others', '--exclude-standard'],
      { encoding: 'utf8' },
    );
    return [...tracked.split('\n'), ...untracked.split('\n')]
      .map((s) => s.trim())
      .filter(Boolean);
  } catch (err) {
    fail(`git diff ${ref} 失败: ${err.message}`);
  }
}

function selectProbes(manifest, options, changedFromDiff) {
  const changed = [...options.changed, ...changedFromDiff].map(normalizeChangedPath);
  const domainNames = Object.keys(manifest.domains);
  for (const domain of options.domains) {
    if (!manifest.domains[domain]) fail(`未知领域 ${domain}（可用: ${domainNames.join(', ')}）`);
  }
  if (options.all || (!changed.length && !options.domains.length)) {
    return {
      full: true,
      reason: options.all ? '显式 --all' : '未限定范围，默认全量',
      domains: domainNames,
      changed,
      probes: manifest._probes,
      baseHits: [],
      unmatched: [],
    };
  }

  const baseHits = [];
  const unmatched = [];
  const matchedDomains = new Set(options.domains);
  for (const file of changed) {
    if ((manifest.basePaths || []).some((pattern) => matchGlob(pattern, file))) {
      baseHits.push(file);
      continue;
    }
    let hit = false;
    for (const domainName of domainNames) {
      if (manifest.domains[domainName].paths.some((pattern) => matchGlob(pattern, file))) {
        matchedDomains.add(domainName);
        hit = true;
      }
    }
    if (file.startsWith('scripts/probes/')) {
      const probe = manifest._probeMap.get(file.slice('scripts/probes/'.length));
      if (probe) {
        matchedDomains.add(probe.domain);
        hit = true;
      }
    }
    if (!hit) unmatched.push(file);
  }

  if (baseHits.length || unmatched.length) {
    const parts = [];
    if (baseHits.length) parts.push(`基础层变更 ${baseHits.join(', ')}`);
    if (unmatched.length) parts.push(`未归属路径 ${unmatched.join(', ')}`);
    return {
      full: true,
      reason: `${parts.join('；')} → 升级全量`,
      domains: domainNames,
      changed,
      probes: manifest._probes,
      baseHits,
      unmatched,
    };
  }

  const domains = domainNames.filter((d) => matchedDomains.has(d));
  if (!domains.length) {
    return {
      full: true,
      reason: '未匹配到任何领域 → 升级全量',
      domains: domainNames,
      changed,
      probes: manifest._probes,
      baseHits,
      unmatched,
    };
  }
  const probes = manifest._probes.filter((p) => matchedDomains.has(p.domain));
  return {
    full: false,
    reason: `领域路由: ${domains.join(', ')}`,
    domains,
    changed,
    probes,
    baseHits,
    unmatched,
  };
}

function applyExemption(manifest, selection, options, baseHash) {
  const result = {
    applied: false,
    bypassReason: null,
    eligibility: {},
    skipped: new Set(),
  };
  if (!options.exempt) return result;
  if (selection.full) {
    result.bypassReason = '全量/基础层/未归属路径升级，绕过豁免';
    return result;
  }
  if (selection.domains.length !== 1) {
    result.bypassReason = '跨领域改动，绕过豁免';
    return result;
  }
  const domain = selection.domains[0];
  const ledger = loadLedger(options.ledgerPath);
  const bundleHash = computeDomainBundleHash(manifest, domain, baseHash.hash);
  const stats = evaluateReliability(
    ledger.keys[`${options.taskType}|${domain}`],
    bundleHash,
    manifest.reliability,
  );
  result.applied = true;
  result.eligibility[domain] = stats;
  if (!stats.eligible) return result;
  for (const probe of selection.probes) {
    if (probe.domain === domain && probe.exemptible) result.skipped.add(probe.file);
  }
  return result;
}

function resolveNpmRoot() {
  try {
    return execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function classifyResult(code, output, manifest) {
  if (code === 0) return { status: 'PASS', detail: '' };
  const lower = output.toLowerCase();
  for (const pattern of manifest.envInvalidPatterns || []) {
    if (lower.includes(String(pattern).toLowerCase())) {
      return { status: 'ENV_INVALID', detail: `环境异常匹配: ${pattern}` };
    }
  }
  return { status: 'ASSERT_FAIL', detail: '' };
}

function printOutputTail(output, maxLines = 80) {
  const lines = output.split('\n');
  const tail = lines.slice(-maxLines);
  if (lines.length > maxLines) {
    console.log(`...(前 ${lines.length - maxLines} 行省略)`);
  }
  console.log(tail.join('\n'));
}

function printPlan(manifest, selection, exemption, options) {
  if (options.json) {
    console.log(
      JSON.stringify(
        {
          full: selection.full,
          reason: selection.reason,
          domains: selection.domains,
          changed: selection.changed,
          exemption: {
            applied: exemption.applied,
            bypassReason: exemption.bypassReason,
            eligibility: exemption.eligibility,
          },
          probes: selection.probes.map((p) => ({
            file: p.file,
            domain: p.domain,
            kind: p.kind,
            cost: p.cost,
            needsServer: p.needsServer,
            exemptible: p.exemptible,
            action: exemption.skipped.has(p.file) ? 'EXEMPT' : 'RUN',
          })),
        },
        null,
        2,
      ),
    );
    return;
  }
  console.log(`模式: ${selection.full ? '全量' : '领域路由'}`);
  console.log(`原因: ${selection.reason}`);
  if (selection.changed.length) console.log(`变更: ${selection.changed.join(', ')}`);
  if (exemption.bypassReason) console.log(`豁免: 绕过（${exemption.bypassReason}）`);
  for (const domain of selection.domains) {
    const stats = exemption.eligibility[domain];
    if (stats) {
      console.log(
        `可靠度[${options.taskType}|${domain}]: 样本 ${stats.samples}，通过率 ${(stats.passRate * 100).toFixed(1)}%，Wilson下界 ${stats.wilsonLower.toFixed(3)}，ENV_INVALID率 ${(stats.envRate * 100).toFixed(1)}% → ${stats.eligible ? '可豁免' : `不可豁免（${stats.reasons.join('；')}）`}`,
      );
    }
  }
  for (const probe of selection.probes) {
    const action = exemption.skipped.has(probe.file) ? 'EXEMPT' : 'RUN';
    console.log(`${action} ${probe.file} [${probe.domain}/${probe.kind}/cost=${probe.cost}]`);
  }
  console.log(`合计: ${selection.probes.length} 个探针，跳过 ${exemption.skipped.size} 个`);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  const manifest = loadManifest(options.manifestPath);
  if (options.listDomains) {
    for (const [name, domain] of Object.entries(manifest.domains)) {
      const probes = Object.keys(domain.probes || {});
      console.log(`${name} (${probes.length}): ${domain.description}`);
    }
    return;
  }

  const changedFromDiff = options.diff ? gitChangedFiles(options.diff) : [];
  const selection = selectProbes(manifest, options, changedFromDiff);
  const baseInfo = computeBaseHash(manifest);
  const exemption = applyExemption(manifest, selection, options, baseInfo);

  if (options.plan) {
    printPlan(manifest, selection, exemption, options);
    return;
  }

  const ledger = loadLedger(options.ledgerPath);
  const bundleHashes = {};
  for (const domain of selection.domains) {
    bundleHashes[domain] = computeDomainBundleHash(manifest, domain, baseInfo.hash);
  }

  const env = { ...process.env, BASE_URL: options.baseUrl, QUIET: '1' };
  const npmRoot = resolveNpmRoot();
  if (npmRoot) {
    env.NODE_PATH = env.NODE_PATH ? `${npmRoot}${path.delimiter}${env.NODE_PATH}` : npmRoot;
  }

  console.log(`探针工作流: ${selection.reason}`);
  if (exemption.bypassReason) console.log(`豁免绕过: ${exemption.bypassReason}`);
  if (exemption.applied) {
    for (const [domain, stats] of Object.entries(exemption.eligibility)) {
      console.log(
        `豁免判定[${options.taskType}|${domain}]: ${stats.eligible ? '可豁免' : `不可豁免（${stats.reasons.join('；')}）`}`,
      );
    }
  }

  const counts = { PASS: 0, ASSERT_FAIL: 0, ENV_INVALID: 0, EXEMPT: 0 };
  const failedOutputs = [];
  for (const probe of selection.probes) {
    if (exemption.skipped.has(probe.file)) {
      counts.EXEMPT++;
      if (options.verbose) console.log(`EXEMPT ${probe.file}`);
      continue;
    }
    const abs = path.join(PROBE_DIR, probe.file);
    const started = Date.now();
    const result = spawnSync(process.execPath, [abs], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
      timeout: options.timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    });
    const elapsed = Date.now() - started;
    const output = [result.stdout || '', result.stderr || ''].filter(Boolean).join('\n');
    let code = result.status;
    let timedOut = false;
    if (result.error && result.error.code === 'ETIMEDOUT') {
      timedOut = true;
      code = 1;
    }
    const classification = timedOut
      ? { status: 'ASSERT_FAIL', detail: `超时 ${options.timeoutMs}ms` }
      : classifyResult(code, output, manifest);
    counts[classification.status]++;
    if (options.verbose || classification.status !== 'PASS') {
      const detail = classification.detail ? ` ${classification.detail}` : '';
      console.log(
        `${classification.status} ${probe.file} (${probe.domain}, ${elapsed}ms)${detail}`,
      );
    }
    if (classification.status !== 'PASS') {
      failedOutputs.push({ probe: probe.file, status: classification.status, output });
    }
    if (options.taskType && !options.noRecord) {
      recordProbeResult(
        ledger,
        {
          taskType: options.taskType,
          domain: probe.domain,
          probe: probe.file,
          status: classification.status,
          bundleHash: bundleHashes[probe.domain],
        },
        manifest.reliability,
      );
    }
  }

  if (options.taskType && !options.noRecord) {
    saveLedger(ledger, options.ledgerPath);
  }

  for (const failed of failedOutputs) {
    console.log(`--- ${failed.probe} ${failed.status} ---`);
    if (failed.output.trim()) printOutputTail(failed.output);
  }

  console.log(
    `汇总: PASS ${counts.PASS} / ASSERT_FAIL ${counts.ASSERT_FAIL} / ENV_INVALID ${counts.ENV_INVALID} / EXEMPT ${counts.EXEMPT}`,
  );
  if (counts.ENV_INVALID > 0) {
    console.log(
      'ENV_INVALID 不计入可靠度：请先冷重启 dev server（npm run dev -- --force 或换端口）后重跑。',
    );
  }
  if (options.taskType && !options.noRecord) {
    for (const domain of selection.domains) {
      const stats = evaluateReliability(
        ledger.keys[`${options.taskType}|${domain}`],
        bundleHashes[domain],
        manifest.reliability,
      );
      console.log(
        `可靠度[${options.taskType}|${domain}]: 样本 ${stats.samples}，Wilson下界 ${stats.wilsonLower.toFixed(3)}，ENV_INVALID率 ${(stats.envRate * 100).toFixed(1)}%`,
      );
    }
  }

  if (counts.ASSERT_FAIL > 0) process.exit(1);
  if (counts.ENV_INVALID > 0) process.exit(2);
}

main();
