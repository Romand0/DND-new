import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const PROBE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(PROBE_DIR, '../..');
export const DEFAULT_MANIFEST_PATH = path.join(PROBE_DIR, 'probes.json');
export const DEFAULT_LEDGER_PATH = path.join(ROOT, '.monkeycode/probes/reliability.json');

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'data',
  '.wrangler',
  '.codegraph',
  '.cozeproj',
  'out',
]);

export function toPosix(p) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

export function normalizeChangedPath(p) {
  const normalized = toPosix(path.normalize(String(p)));
  return normalized.startsWith('/') ? normalized.slice(1) : normalized;
}

function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*';
        i++;
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
  }
  return new RegExp('^' + re + '$');
}

export function matchGlob(pattern, filePath) {
  return globToRegExp(toPosix(pattern)).test(normalizeChangedPath(filePath));
}

function walkFiles(dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(abs, out);
    else if (ent.isFile()) out.push(abs);
  }
}

function expandPattern(pattern) {
  const glob = toPosix(pattern);
  if (!/[*?[\]{}]/.test(glob)) {
    const abs = path.join(ROOT, glob);
    return fs.existsSync(abs) && fs.statSync(abs).isFile() ? [abs] : [];
  }
  const prefix = glob.split(/[*?[\]{}]/)[0];
  if (prefix.includes('/')) {
    const dirPrefix = prefix.endsWith('/') ? prefix.slice(0, -1) : path.posix.dirname(prefix);
    const rootDir = path.join(ROOT, dirPrefix);
    const files = [];
    if (prefix.endsWith('/')) {
      walkFiles(rootDir, files);
    } else if (fs.existsSync(rootDir) && fs.statSync(rootDir).isFile()) {
      files.push(rootDir);
    } else {
      walkFiles(rootDir, files);
    }
    return files.filter((abs) => matchGlob(glob, path.relative(ROOT, abs)));
  }
  const files = [];
  if (fs.existsSync(ROOT)) {
    for (const ent of fs.readdirSync(ROOT, { withFileTypes: true })) {
      if (ent.isFile()) files.push(path.join(ROOT, ent.name));
    }
  }
  return files.filter((abs) => matchGlob(glob, path.basename(abs)));
}

function sha256Parts(parts) {
  const h = crypto.createHash('sha256');
  for (const part of parts) h.update(part);
  return h.digest('hex');
}

export function loadManifest(manifestPath = DEFAULT_MANIFEST_PATH) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.schemaVersion !== 1) {
    throw new Error(`probes.json schemaVersion 不受支持: ${manifest.schemaVersion}`);
  }
  const listed = new Set();
  const probes = [];
  for (const [domainName, domain] of Object.entries(manifest.domains || {})) {
    if (!Array.isArray(domain.paths) || domain.paths.length === 0) {
      throw new Error(`领域 ${domainName} 缺少 paths`);
    }
    for (const [file, rawConfig] of Object.entries(domain.probes || {})) {
      if (listed.has(file)) throw new Error(`探针 ${file} 在多个领域重复登记`);
      listed.add(file);
      const config = typeof rawConfig === 'string' ? { kind: rawConfig } : rawConfig;
      probes.push({
        file,
        domain: domainName,
        kind: config.kind || 'data',
        cost: Number(config.cost || 1),
        needsServer: config.needsServer !== false,
        exemptible: config.exemptible ?? ['engine', 'data'].includes(config.kind || 'data'),
        covers: config.covers || domain.paths,
        description: config.description || '',
      });
    }
  }
  const actual = fs
    .readdirSync(PROBE_DIR)
    .filter((f) => /^probe-.*\.cjs$/.test(f))
    .sort();
  const missing = actual.filter((f) => !listed.has(f));
  const unknown = [...listed].filter(
    (f) => !actual.includes(f) && !fs.existsSync(path.join(PROBE_DIR, f)),
  );
  if (missing.length || unknown.length) {
    const lines = [];
    if (missing.length) lines.push(`probes.json 缺少登记: ${missing.join(', ')}`);
    if (unknown.length) lines.push(`probes.json 登记了不存在的探针: ${unknown.join(', ')}`);
    throw new Error(lines.join('；'));
  }
  return { ...manifest, _probes: probes, _probeMap: new Map(probes.map((p) => [p.file, p])) };
}

export function computeBaseHash(manifest) {
  const files = new Set();
  for (const pattern of manifest.basePaths || []) {
    for (const abs of expandPattern(pattern)) files.add(abs);
  }
  const sorted = [...files].sort();
  const parts = [];
  for (const abs of sorted) {
    parts.push(toPosix(path.relative(ROOT, abs)), '\0', fs.readFileSync(abs), '\0');
  }
  return { hash: sha256Parts(parts.length ? parts : ['empty']), files: sorted.length };
}

export function computeDomainBundleHash(manifest, domainName, baseHash) {
  const domain = manifest.domains[domainName];
  const probeFiles = Object.keys(domain.probes || {}).sort();
  const parts = [baseHash, domainName, JSON.stringify(domain)];
  for (const file of probeFiles) {
    const abs = path.join(PROBE_DIR, file);
    parts.push(file, '\0', fs.existsSync(abs) ? fs.readFileSync(abs) : 'missing', '\0');
  }
  return sha256Parts(parts);
}

export function computeBundleHashes(manifest, baseHash) {
  const out = {};
  for (const domainName of Object.keys(manifest.domains)) {
    out[domainName] = computeDomainBundleHash(manifest, domainName, baseHash);
  }
  return out;
}

export function loadLedger(ledgerPath = DEFAULT_LEDGER_PATH) {
  try {
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.keys) return parsed;
  } catch {
    // 首次运行或账本损坏时重建
  }
  return { schemaVersion: 1, keys: {} };
}

export function saveLedger(ledger, ledgerPath = DEFAULT_LEDGER_PATH) {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  ledger.schemaVersion = 1;
  ledger.updatedAt = new Date().toISOString();
  fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n');
}

export function ledgerKey(taskType, domain) {
  return `${taskType}|${domain}`;
}

export function wilsonLower(successes, n, z = 1.96) {
  if (!n) return 0;
  const phat = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = phat + (z * z) / (2 * n);
  const margin = z * Math.sqrt((phat * (1 - phat) + (z * z) / (4 * n)) / n);
  return Math.max(0, (centre - margin) / denom);
}

export function evaluateReliability(entry, bundleHash, config) {
  const records = ((entry && entry.records) || []).filter((r) => r.bundleHash === bundleHash);
  const pass = records.filter((r) => r.status === 'PASS').length;
  const assertFail = records.filter((r) => r.status === 'ASSERT_FAIL').length;
  const envInvalid = records.filter((r) => r.status === 'ENV_INVALID').length;
  const samples = pass + assertFail;
  const total = records.length;
  const passRate = samples ? pass / samples : 0;
  const lower = wilsonLower(pass, samples, config.wilsonZ);
  const envRate = total ? envInvalid / total : 0;
  const reasons = [];
  if (samples < config.minSamples) reasons.push(`样本 ${samples}/${config.minSamples}`);
  if (lower < config.minWilsonLower) {
    reasons.push(`Wilson下界 ${lower.toFixed(3)}<${config.minWilsonLower}`);
  }
  if (envRate >= config.maxEnvInvalidRate) {
    reasons.push(`ENV_INVALID率 ${(envRate * 100).toFixed(1)}%>=${config.maxEnvInvalidRate * 100}%`);
  }
  return {
    eligible: reasons.length === 0,
    samples,
    pass,
    assertFail,
    envInvalid,
    passRate,
    wilsonLower: lower,
    envRate,
    total,
    reasons,
  };
}

export function recordProbeResult(ledger, { taskType, domain, probe, status, bundleHash }, config) {
  const key = ledgerKey(taskType, domain);
  const entry = (ledger.keys[key] ||= {
    taskType,
    domain,
    records: [],
    escapes: [],
  });
  entry.records.push({
    probe,
    status,
    bundleHash,
    at: new Date().toISOString(),
  });
  const max = config.maxRecordsPerKey || 500;
  if (entry.records.length > max) entry.records.splice(0, entry.records.length - max);
  return entry;
}

export function markEscape(ledger, { taskType, domain, note }) {
  const key = ledgerKey(taskType, domain);
  const entry = (ledger.keys[key] ||= {
    taskType,
    domain,
    records: [],
    escapes: [],
  });
  entry.escapes.push({ at: new Date().toISOString(), note: note || '' });
  entry.records = [];
  return entry;
}
