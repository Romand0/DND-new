import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateScript } from '@/utils/flow-editor/validation';
import { compileScriptToGraph } from '@/lib/flowScriptCompile';
import { ensureNodePositions } from '@/types/flow';
import type { FlowDefinition, FlowCategory } from '@/types/flow';
import type { FlowScript } from '@/types/flowScript';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src/data/flows');
const OUT_DATA = path.join(ROOT, 'public/flows-seed.json');
const OUT_MANIFEST = path.join(ROOT, 'public/flows-seed-manifest.json');
const SPELL_SEED_DIR = path.join(ROOT, 'public/seed/玩家手册2014/法术');
const LEVEL_DIRS: Record<string, number> = {
  戏法: 0, '1环': 1, '2环': 2, '3环': 3, '4环': 4,
  '5环': 5, '6环': 6, '7环': 7, '8环': 8, '9环': 9,
};

function loadSpellLevels(): Map<string, number> {
  const levels = new Map<string, number>();
  if (!fs.existsSync(SPELL_SEED_DIR)) return levels;
  for (const name of fs.readdirSync(SPELL_SEED_DIR)) {
    if (!name.endsWith('.json')) continue;
    const list = JSON.parse(fs.readFileSync(path.join(SPELL_SEED_DIR, name), 'utf8'));
    if (!Array.isArray(list)) continue;
    for (const spell of list) {
      if (typeof spell?.id === 'string' && Number.isInteger(spell.level)) {
        levels.set(spell.id, spell.level);
      }
    }
  }
  return levels;
}

interface SeedSource {
  id: string;
  name: string;
  category?: FlowCategory;
  spellId?: string;
  description?: string;
  tags?: string[];
  script: FlowScript;
}

interface SeedManifest {
  version: number;
  hash: string;
  count: number;
}

const DICE_RE = /^\d+d\d+([+-]\d+)?$/;
const NUMBER_RE = /^\d+$/;

/**
 * 骰式字面校验：schema 只校验字段存在，NaN/拼接错误（如 "11d4d4"、"NaNd4"）
 * 仍能编译成图并在运行期静默掷 0。此处在产物生成前拦下。
 */
function assertDiceExpr(rel: string, blockId: string, field: string, expr: unknown, allowFlat: boolean): void {
  if (expr === undefined || expr === null) return;
  const raw = String(expr).trim();
  if (raw === '') return;
  if (DICE_RE.test(raw) || (allowFlat && NUMBER_RE.test(raw))) return;
  throw new Error(`${rel}: 节点 ${blockId} 的 ${field} 骰式非法: "${raw}"（应为 NdM 或 NdM+K）`);
}

function validateDiceExpressions(rel: string, script: FlowScript): void {
  const walk = (blocks: unknown[]): void => {
    for (const b of blocks as Array<Record<string, any>>) {
      if (!b || typeof b !== 'object') continue;
      const cfg = b.config ?? {};
      if (b.nodeType === 'scaled_effect') {
        assertDiceExpr(rel, b.id, 'baseDice', cfg.baseDice, true);
        assertDiceExpr(rel, b.id, 'perLevelDice', cfg.perLevelDice, true);
        if (Array.isArray(cfg.tiers)) {
          cfg.tiers.forEach((t: any, i: number) =>
            assertDiceExpr(rel, b.id, `tiers[${i}].value`, t?.value, true));
        }
      }
      if (b.nodeType === 'apply_effect') {
        if (cfg.effectType === 'damage' || cfg.effectType === 'healing') {
          assertDiceExpr(rel, b.id, 'value', cfg.value, true);
        }
        if (cfg.effectType === 'check_modifier') {
          assertDiceExpr(rel, b.id, 'modifierDice', cfg.modifierDice, false);
        }
        if (cfg.effectType === 'weapon_buff') {
          assertDiceExpr(rel, b.id, 'weaponExtraDice', cfg.weaponExtraDice, false);
          assertDiceExpr(rel, b.id, 'weaponDiceOverride', cfg.weaponDiceOverride, false);
          assertDiceExpr(rel, b.id, 'weaponExtraDicePerLevel', cfg.weaponExtraDicePerLevel, false);
          const saveAbility = cfg.weaponSaveAbility;
          if (saveAbility !== undefined && saveAbility !== '') {
            const allowed = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
            if (!allowed.includes(String(saveAbility))) {
              throw new Error(`${rel}: 节点 ${b.id} 的 weaponSaveAbility 非法: "${saveAbility}"（可选 ${allowed.join('/')}）`);
            }
          }
        }
        if (Array.isArray(cfg.damageComponents)) {
          cfg.damageComponents.forEach((c: any, i: number) =>
            assertDiceExpr(rel, b.id, `damageComponents[${i}].value`, c?.value, false));
        }
        assertDiceExpr(rel, b.id, 'statusTickExpr', cfg.statusTickExpr, false);
        assertDiceExpr(rel, b.id, 'repeatActionExpr', cfg.repeatActionExpr, false);
        assertDiceExpr(rel, b.id, 'repeatActionPerLevelDice', cfg.repeatActionPerLevelDice, false);
      }
      if (Array.isArray(b.onTrue)) walk(b.onTrue);
      if (Array.isArray(b.onFalse)) walk(b.onFalse);
    }
  };
  walk(script.body);
}

function listFlowFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFlowFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.flow.json')) out.push(full);
  }
  return out.sort();
}

function readManifest(): SeedManifest | null {
  if (!fs.existsSync(OUT_MANIFEST)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(OUT_MANIFEST, 'utf8'));
    if (typeof raw?.hash === 'string' && typeof raw?.version === 'number') return raw;
  } catch {
    /* treat as missing */
  }
  return null;
}

export function main(check: boolean): void {
  const files = listFlowFiles(SRC_DIR);
  if (files.length === 0) {
    throw new Error(`未找到任何流程种子源文件: ${path.relative(ROOT, SRC_DIR)}/**/*.flow.json`);
  }

  const seenIds = new Map<string, string>();
  const seenSpellIds = new Map<string, string>();
  const spellLevels = loadSpellLevels();
  const seeds: FlowDefinition[] = [];

  for (const file of files) {
    const rel = path.relative(ROOT, file);
    let source: SeedSource;
    try {
      source = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      throw new Error(`${rel}: JSON 解析失败: ${(err as Error).message}`);
    }

    for (const field of ['id', 'name', 'spellId'] as const) {
      if (!source[field] || typeof source[field] !== 'string') {
        throw new Error(`${rel}: 缺少必填字段 "${field}"`);
      }
    }
    if (!source.script) {
      throw new Error(`${rel}: 缺少 script`);
    }
    validateDiceExpressions(rel, source.script);
    const expectedPrefix = 'spell:';
    if (!source.id.startsWith(expectedPrefix)) {
      throw new Error(`${rel}: id 必须以 "${expectedPrefix}" 开头，收到 "${source.id}"`);
    }
    if (source.category && source.category !== 'spell') {
      throw new Error(`${rel}: category 必须为 "spell"`);
    }
    const levelDir = path.basename(path.dirname(file));
    const expectedLevel = LEVEL_DIRS[levelDir];
    if (expectedLevel === undefined) {
      throw new Error(`${rel}: 法术流程必须放在环阶目录下（戏法/1环…9环），当前目录 "${levelDir}"`);
    }
    const spellLevel = spellLevels.get(source.spellId!);
    if (spellLevel !== undefined && spellLevel !== expectedLevel) {
      throw new Error(
        `${rel}: 目录环阶与法术等级不一致：目录 ${levelDir}(${expectedLevel})，法术 ${source.spellId} 为 ${spellLevel} 环`
      );
    }

    if (seenIds.has(source.id)) {
      throw new Error(`${rel}: id "${source.id}" 与 ${seenIds.get(source.id)} 重复`);
    }
    seenIds.set(source.id, rel);
    if (seenSpellIds.has(source.spellId!)) {
      throw new Error(`${rel}: spellId "${source.spellId}" 与 ${seenSpellIds.get(source.spellId!)} 重复`);
    }
    seenSpellIds.set(source.spellId!, rel);

    const errors = validateScript(source.script);
    if (errors.length > 0) {
      const detail = errors
        .map(e => `  - [${e.type}${e.id ? `:${e.id}` : ''}] ${e.message}`)
        .join('\n');
      throw new Error(`${rel}: 脚本校验失败:\n${detail}`);
    }

    let compiled;
    try {
      compiled = compileScriptToGraph(structuredClone(source.script));
    } catch (err) {
      throw new Error(`${rel}: 编译失败: ${(err as Error).message}`);
    }

    const base: FlowDefinition = {
      id: source.id,
      name: source.name,
      description: source.description,
      category: 'spell',
      spellId: source.spellId,
      tags: source.tags,
      script: source.script,
      status: 'published',
      version: 0,
      publishedVersion: 0,
      publishedAt: null,
      createdAt: 0,
      updatedAt: 0,
      nodes: compiled.nodes,
      edges: compiled.edges,
    };

    seeds.push(ensureNodePositions(base));
  }

  seeds.sort((a, b) => a.id.localeCompare(b.id));

  const dataText = JSON.stringify(seeds, null, 2) + '\n';
  const hash = crypto.createHash('sha256').update(dataText).digest('hex').slice(0, 16);
  const oldManifest = readManifest();
  const version = oldManifest && oldManifest.hash === hash ? oldManifest.version : (oldManifest?.version ?? 0) + 1;
  const manifest: SeedManifest = { version, hash, count: seeds.length };
  const manifestText = JSON.stringify(manifest, null, 2) + '\n';

  const existingData = fs.existsSync(OUT_DATA) ? fs.readFileSync(OUT_DATA, 'utf8') : '';
  const existingManifest = fs.existsSync(OUT_MANIFEST) ? fs.readFileSync(OUT_MANIFEST, 'utf8') : '';
  const stale = existingData !== dataText || existingManifest !== manifestText;

  if (check) {
    if (stale) {
      throw new Error(
        `流程种子产物过期，请运行 "npm run flow-seed" 重新生成。\n` +
          `  源文件: ${files.length} 条，期望产物 hash ${hash}（v${version}）`
      );
    }
    console.log(`[flow-seed] 校验通过：${seeds.length} 条，v${version}，hash ${hash}`);
    return;
  }

  fs.mkdirSync(path.dirname(OUT_DATA), { recursive: true });
  fs.writeFileSync(OUT_DATA, dataText, 'utf8');
  fs.writeFileSync(OUT_MANIFEST, manifestText, 'utf8');
  console.log(`[flow-seed] 已生成：${seeds.length} 条 -> ${path.relative(ROOT, OUT_DATA)}（v${version}，hash ${hash}）`);
}
