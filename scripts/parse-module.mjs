#!/usr/bin/env node
/**
 * 模组书怪物/NPC 属性块解析器（build-time，只读数据源）
 *
 * 数据源：data/DND5e_chm/模组/<module>/*.htm（GBK Word 导出 HTML，每文件一张卡）
 * 产出：NpcTemplate[]，可 --apply 合并进 src/data/npcTemplates.json（幂等，按 source 覆盖）
 *
 * 与 parse-monsters.mjs 的区别：模组卡字段标签是 AC/HP/生命/技能熟练/观察 等变体，
 * 属性块常为“单文件单卡”，故本脚本自带一套模块感知的字段解析，且不改动 MM 解析器。
 *
 * 用法：
 *   node scripts/parse-module.mjs <slug>              # 解析并打印报告 + 写 scripts/out/module-<slug>.json
 *   node scripts/parse-module.mjs <slug> --apply      # 额外合并进 src/data/npcTemplates.json
 *   node scripts/parse-module.mjs --list              # 列出已配置模组
 *
 * 零 npm 依赖：Node 内置 TextDecoder('gb18030') + 正则。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CHM = path.join(ROOT, 'data/DND5e_chm');
const SEED_JSON = path.join(ROOT, 'src/data/npcTemplates.json');
const OUT_DIR = path.join(__dirname, 'out');

/** 已配置模组：dir 相对 data/DND5e_chm；statDirs 为属性块所在子目录（空=模组根目录平铺） */
const MODULES = {
  lmop: {
    slug: 'lmop',
    label: '凡达林的失落矿坑',
    source: '凡达林的失落矿坑',
    dir: '模组/矿坑',
    statDirs: ['图鉴'],
    itemFiles: ['魔法物品.htm'],
    defaultCreatureType: 'humanoid',
  },
  saltmarsh: {
    slug: 'saltmarsh',
    label: '盐沼幽魂',
    source: '盐沼幽魂',
    dir: '模组/盐沼幽魂',
    statDirs: ['怪物与NPC'],
    itemFiles: ['魔法物品.htm'],
    defaultCreatureType: 'humanoid',
  },
};

const SIZE_WORDS = ['超巨型', '超大型', '微型', '小型', '中型', '中形', '大型', '巨型'];const SIZE_ENUM = { 微型: 0, 小型: 1, 中型: 2, 中形: 2, 大型: 3, 巨型: 4, 超巨型: 5, 超大型: 5 };
const TYPE_ENUM = {
  异怪: 'aberration', 野兽: 'beast', 天界生物: 'celestial', 天族: 'celestial', 构装生物: 'construct', 构装: 'construct',
  龙类: 'dragon', 元素生物: 'elemental', 元素: 'elemental', 精类: 'fey', 妖精: 'fey', 邪魔: 'fiend', 魔族: 'fiend',
  巨人: 'giant', 类人生物: 'humanoid', 类人: 'humanoid', 怪兽: 'monstrosity', 泥怪: 'ooze', 植物: 'plant',
  不死生物: 'undead', 亡灵: 'undead',
};
// 种类枚举 → 分片分组名（与 build-seed.mjs 的 CREATURE_TYPE_CN 保持一致）
const CREATURE_TYPE_CN = {
  humanoid: '类人', aberration: '异怪', monstrosity: '怪兽', dragon: '龙类',
  elemental: '元素生物', beast: '野兽', construct: '构装', fiend: '邪魔',
  plant: '植物', undead: '亡灵', ooze: '泥怪', fey: '妖精', giant: '巨人',
  celestial: '天族',
};
const ABILITY_CN = { 力量: 'strength', 敏捷: 'dexterity', 体质: 'constitution', 智力: 'intelligence', 感知: 'wisdom', 魅力: 'charisma' };
const ABILITY_KEYS = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
// 攻击行判据（容忍「近战 武器 攻击」「近战攻击」「法术攻击」「近战或远程武器攻击」等变体）
const ATK_RE = /(?:(?:近战或远程|近战|远程)\s*(?:武器|法术)?|武器|法术)\s*攻击/;
const CR_PB_TABLE = {
  '0': 2, '1/8': 2, '1/4': 2, '1/2': 2, '1': 2, '2': 2, '3': 2, '4': 2,
  '5': 3, '6': 3, '7': 3, '8': 3, '9': 4, '10': 4, '11': 4, '12': 4,
  '13': 5, '14': 5, '15': 5, '16': 5, '17': 6, '18': 6, '19': 6, '20': 6,
  '21': 7, '22': 7, '23': 7, '24': 7, '25': 8, '26': 8, '27': 8, '28': 8,
  '29': 9, '30': 9,
};

const report = { cards: 0, ok: 0, failed: 0, issues: [] };
const issue = (name, field, msg) => report.issues.push({ name, field, msg });

function decodeFile(filePath) {
  const buf = fs.readFileSync(filePath);
  return new TextDecoder('gb18030', { fatal: false }).decode(buf);
}

function stripHtml(raw) {
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<head[\s\S]*?<\/head>/gi, '\n')
    .replace(/<!--[\s\S]*?-->/g, '\n')
    .replace(/<br[^>]*>/gi, '\n')
    .replace(/<\/(P|TR|LI|H[1-6]|DIV|BLOCKQUOTE|TABLE|TD|TH)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    // 全角运算符归一：属性/伤害骰里常见「＋」「－」，不归一会被 [+\-] 漏掉
    .replace(/＋/g, '+')
    .replace(/－/g, '-')
    .replace(/．/g, '.')
    .split('\n')
    .map((l) => l.replace(/[ \t\u3000]+/g, ' ').trim())
    .filter(Boolean);
}

/** 单位换算：CR → PB（标准表，缺失按 +2 兜底并标记 derived） */
function crToPb(cr) {
  const v = CR_PB_TABLE[cr];
  return v === undefined ? { pb: 2, derived: true } : { pb: v, derived: false };
}

function parseTypeLine(line) {
  const sizeMatch = line.match(/^(超巨型|超大型|微型|小型|中型|中形|大型|巨型)/);
  const size = sizeMatch ? sizeMatch[1] : '';
  const alignPart = line.includes('，') ? line.slice(line.lastIndexOf('，') + 1).trim() : '';
  const typePart = line.slice(size.length, line.lastIndexOf('，') > 0 ? line.lastIndexOf('，') : undefined).trim();
  return { size, type: typePart, alignment: alignPart };
}

/** 种类 → 枚举：优先括号前主词，逐个前缀尝试 */
function resolveCreatureType(typePart, fallback) {
  const head = (typePart || '').split(/[（(]/)[0].trim();
  for (const cand of [head, typePart]) {
    for (const k of Object.keys(TYPE_ENUM)) {
      if (cand.startsWith(k)) return TYPE_ENUM[k];
    }
  }
  return fallback;
}

function parseAc(lines, startIdx) {
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    // 标签变体：「AC」「护甲等级」；冒号可省、可与空格混排（「AC ： 16」）
    let m = line.match(/^(?:AC|护甲等级)\s*[:：]?\s*(\d{1,2})\s*(.*)$/i);
    if (m) return { ac: parseInt(m[1], 10), acNote: m[2].trim(), end: i };
    if (/^(?:AC|护甲等级)\s*[:：]?\s*$/i.test(line)) {
      const nx = lines[i + 1] || '';
      const mm = nx.match(/^(\d{1,2})\s*(.*)$/);
      if (mm) return { ac: parseInt(mm[1], 10), acNote: mm[2].trim(), end: i + 1 };
    }
  }
  return null;
}

function parseHp(lines, startIdx) {
  for (let i = startIdx; i < lines.length; i++) {
    if (!/^(HP|生命值|生命)[:：]?/i.test(lines[i])) continue;
    // 值可能在同一行，也可能换行
    let text = lines[i].replace(/^(HP|生命值|生命)[:：]?\s*/i, '');
    let end = i;
    if (!text) { text = lines[i + 1] || ''; end = i + 1; }
    // 形态 A：22（5D8）  形态 B：6d8 (27)
    let m = text.match(/(\d{1,3})\s*[（(]\s*(\d+d\d+(?:\s*[+\-]\s*\d+)?)\s*[）)]/i);
    if (m) return { maxHp: parseInt(m[1], 10), hpDice: m[2].replace(/\s+/g, '').toLowerCase(), end };
    m = text.match(/(\d+d\d+(?:\s*[+\-]\s*\d+)?)\s*[（(]\s*(\d{1,3})\s*[）)]/i);
    if (m) return { maxHp: parseInt(m[2], 10), hpDice: m[1].replace(/\s+/g, '').toLowerCase(), end };
    // 兜底：纯数字
    const plain = text.match(/(\d{1,3})/);
    if (plain) return { maxHp: parseInt(plain[1], 10), hpDice: '', end };
  }
  return null;
}

function parseSpeed(lines, startIdx) {
  for (let i = startIdx; i < lines.length; i++) {
    const m = lines[i].match(/^速度[:：]?\s*(\d{1,3})\s*尺?\s*(.*)$/);
    if (m) return { speed: parseInt(m[1], 10), speedNotes: (m[2] || '').trim(), end: i };
  }
  return null;
}

function parseAbilities(lines, from, to) {
  const vals = {};
  const re = /(力量|敏捷|体质|智力|感知|魅力)\s*(\d{1,2})/g;
  for (let i = from; i < to; i++) {
    const l = lines[i];
    if (/^(豁免|技能|感官|观察|察觉|语言|挑战等级|动作)/.test(l)) continue;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(l))) {
      const key = ABILITY_CN[m[1]];
      if (key && vals[key] === undefined) vals[key] = parseInt(m[2], 10);
    }
    // 折行：标签在行尾、数值落到下一行行首（如「… 智力」/「5 （-3）」）
    const tail = l.match(/(力量|敏捷|体质|智力|感知|魅力)\s*$/);
    if (tail) {
      const key = ABILITY_CN[tail[1]];
      const nx = (lines[i + 1] || '').match(/^\s*(\d{1,2})(?:\s*[（(]|$)/);
      if (key && vals[key] === undefined && nx) vals[key] = parseInt(nx[1], 10);
    }
  }
  // 表格排版：六维标签各占一行，数值在紧随其后的行（如 幼体克拉肯/骸骨巨像）
  const LABELS = ['力量', '敏捷', '体质', '智力', '感知', '魅力'];
  for (let i = from; i < to; i++) {
    if (lines[i].trim() !== LABELS[0]) continue;
    let j = i, k = 0;
    while (k < LABELS.length && j < to && lines[j].trim() === LABELS[k]) { j++; k++; }
    if (k < 2) continue;
    const nums = [];
    for (let p = j; p < to && nums.length < k; p++) {
      const mm = lines[p].trim().match(/^(\d{1,2})(?:\s*[（(]|$)/);
      if (mm) nums.push(parseInt(mm[1], 10));
    }
    for (let q = 0; q < k; q++) {
      const key = ABILITY_CN[LABELS[q]];
      if (key && vals[key] === undefined && nums[q] !== undefined) vals[key] = nums[q];
    }
    break;
  }
  ABILITY_KEYS.forEach((k) => {
    if (vals[k] === undefined) { vals[k] = 10; issue('', `ability.${k}`, '缺失，按 10 兜底'); }
  });
  return vals;
}

function findLine(lines, re, from = 0) {
  for (let i = from; i < lines.length; i++) if (re.test(lines[i])) return i;
  return -1;
}

function parseSaves(line) {
  if (!line || !/^豁免[:：\s]/.test(line)) return [];
  const out = [];
  const re = /(力量|敏捷|体质|智力|感知|魅力)\s*[+\-]\d+/g;
  let m;
  while ((m = re.exec(line))) out.push(ABILITY_CN[m[1]]);
  return out;
}

function parseSkills(line) {
  if (!line) return [];
  const body = line.replace(/^技能(熟练|熟练项)?[:：]?\s*/, '');
  const out = [];
  const re = /([\u4e00-\u9fa5]{2,6})\s*([+\-]\d{1,2})/g;
  let m;
  while ((m = re.exec(body))) out.push({ name: m[1], bonus: parseInt(m[2], 10) });
  return out;
}

function parseCr(lines, startIdx) {
  for (let i = startIdx; i < lines.length; i++) {
    // 标签变体：「挑战等级」「CR」（模组书早期译本常用缩写）
    if (!/^(?:挑战等级|CR)\s*[:：]?\s*/i.test(lines[i])) continue;
    let text = lines[i].replace(/^(?:挑战等级|CR)\s*[:：]?\s*/i, '');
    let end = i;
    if (!/XP/i.test(text)) { text += ' ' + (lines[i + 1] || ''); end = i + 1; }
    const cr = (text.match(/([0-9]+(?:\/[0-9]+)?)/) || [])[1];
    const xp = (text.match(/([\d,]+)\s*XP/i) || [])[1];
    if (!cr) return null;
    const { pb, derived } = crToPb(cr);
    return { cr, xp: xp ? parseInt(xp.replace(/,/g, ''), 10) : undefined, pb, pbDerived: derived || undefined, end };
  }
  return null;
}

/** 把连续行分组成「名称。正文」条目；startName(line) 返回条目名或 null（续行并入上一条） */
function groupEntries(lines, startName) {
  const out = [];
  let cur = null;
  for (const line of lines) {
    const name = startName(line);
    if (name) {
      if (cur) out.push(cur);
      const idx = line.indexOf('。');
      cur = { name: name.trim(), text: idx >= 0 ? line.slice(idx + 1).trim() : '' };
    } else if (cur) {
      cur.text = (cur.text ? cur.text + ' ' : '') + line.trim();
    }
  }
  if (cur) out.push(cur);
  return out;
}

function parseAttack(entry) {
  const name = entry.name.replace(/[。.]+$/, '').trim();
  const text = entry.text;
  // 命中加值顺序不定：「命中 +5」或「+6 命中」
  const abm = text.match(/命中\s*([+\-]\s*\d{1,2})/) || text.match(/([+\-]\s*\d{1,2})\s*命中/);
  const ab = abm ? abm[1].replace(/\s+/g, '') : '';
  let normalRange, maxRange, range = '';
  let rm = text.match(/触及\s*(\d{1,3})\s*尺/) || text.match(/(\d{1,3})\s*尺\s*触及/);
  if (rm) { normalRange = maxRange = parseInt(rm[1], 10); range = `触及${rm[1]}尺`; }
  else if ((rm = text.match(/射程\s*(\d{1,3})(?:\s*\/\s*(\d{1,3}))?\s*尺/))) {
    normalRange = parseInt(rm[1], 10);
    maxRange = rm[2] ? parseInt(rm[2], 10) : normalRange;
    range = rm[2] ? `射程${rm[1]}/${rm[2]}尺` : `射程${rm[1]}尺`;
  }
  // 伤害骰：命中：3（1d8 -1）…；伤害类型单列已知词表捕获（「的穿刺」等前缀不误判）
  let damage = '', damageType = '', note = '';
  const dm = text.match(/命中[:：]\s*(\d+)\s*[（(]\s*(\d+d\d+(?:\s*[+\-]\s*\d+)?)\s*[）)]/i);
  if (dm) {
    damage = dm[2].replace(/\s+/g, '').toLowerCase();
    note = text.slice(text.indexOf(dm[0]) + dm[0].length).trim();
  } else {
    const simple = text.match(/命中[:：]\s*(\d+)/);
    if (simple) note = `命中 ${simple[1]}`;
  }
  const dts = text.match(/(穿刺|挥砍|钝击|火焰|冷冻|寒冷|闪电|强酸|毒素|黯蚀|暗蚀|光耀|雷鸣|力场|心灵)伤害/);
  if (dts) damageType = dts[1];
  if (note && damageType) {
    note = note.replace(new RegExp('^的?' + damageType + '伤害'), '').replace(/^[，,。；;\s]+/, '').trim();
  }
  return {
    name,
    attackBonus: ab,
    damage,
    damageType,
    range,
    properties: [],
    normalRange,
    maxRange,
    note: note || undefined,
  };
}

/**
 * 动作区 → 攻击条目。兼容两种排版：
 *   A（LMoP）：名称与「…武器攻击」同一行，中文句号分隔；
 *   B（盐沼）：名称独占一行（中/英混排），下一行才是「…武器攻击：…」。
 * 判据：本行或下一行出现「武器攻击/法术攻击」即视为新攻击入口；多重攻击行跳过。
 */
function actionAttackEntries(sectionLines) {
  const nameOf = (line) => {
    const m = line.match(/^[\u4e00-\u9fa5·]{1,12}/);
    return m ? m[0] : line.split(/[（(。.]/)[0].trim();
  };
  // 布局 B 的「名称行」是裸名（无数字/命中/伤害/攻击），其下一行才是攻击描述行
  const isBareName = (line) => line.length <= 30 && !/命中|伤害|攻击|\d|尺/.test(line);

  const starts = [];
  const names = [];
  for (let i = 0; i < sectionLines.length; i++) {
    const line = sectionLines[i];
    if (/多重攻击|多次攻击|Multiattack/i.test(line)) continue;
    // 伤害/命中续行（「命中：5（1d6+2）…发动近战攻击时…」）里的「近战攻击」不是攻击入口
    const self = ATK_RE.test(line) && !/^\s*(命中|伤害|\d)/.test(line);
    const viaNext = isBareName(line) && ATK_RE.test(sectionLines[i + 1] || '');
    if (!self && !viaNext) continue;
    const nm = nameOf(line);
    // 无名称锚点（整行就是「近战武器攻击：…」）→ 不作入口，并入上一块，避免截断与幻影攻击
    if (!nm || /攻击/.test(nm)) continue;
    starts.push(i);
    names.push(nm);
  }

  const out = [];
  for (let s = 0; s < starts.length; s++) {
    const from = starts[s];
    const to = s + 1 < starts.length ? starts[s + 1] : sectionLines.length;
    const block = sectionLines.slice(from, to);
    const first = block[0];
    const atkPos = first.search(ATK_RE);
    const head = atkPos > 0 ? first.slice(atkPos) : '';
    const text = [head, ...block.slice(1)].join(' ').trim();
    out.push({ name: names[s], text });
  }
  return out;
}

function parseCard(lines, cardLines, name, module, nameIndex) {
  const typeLine = cardLines[0];
  const typeInfo = parseTypeLine(typeLine);
  const ac = parseAc(cardLines, 1);
  const hp = parseHp(cardLines, 1);
  const speed = parseSpeed(cardLines, 1);
  if (!ac) { issue(name, 'ac', '未解析'); return null; }
  if (!hp) { issue(name, 'hp', '未解析'); return null; }
  if (!speed) { issue(name, 'speed', '未解析'); return null; }

  const savesIdx = findLine(cardLines, /^豁免([:：\s]|$)/);
  const skillsIdx = findLine(cardLines, /^技能/);
  const sensesIdx = findLine(cardLines, /^(感官|观察|察觉)[:：]?/);
  const langIdx = findLine(cardLines, /^语言[:：]?/);
  const cr = parseCr(cardLines, 1);
  const actIdx = findLine(cardLines, /^动作\s*(?:[（(]?\s*Actions?\s*[）)]?)?\s*[.。:：]?\s*$/i);
  if (!cr) { issue(name, 'cr', '未解析'); return null; }
  // 动作区终点：遇到 反应/附赠动作/传奇动作/额外动作 即截止，避免把反应段并入最后一击
  let actionEnd = cardLines.length;
  if (actIdx >= 0) {
    const after = findLine(cardLines, /^(?:反应|附赠动作|传奇动作|额外动作)/, actIdx + 1);
    if (after >= 0) actionEnd = after;
  }

  const abilities = parseAbilities(cardLines, 1, Math.min(...[savesIdx, skillsIdx, sensesIdx, langIdx, cr.end + 1].filter((x) => x > 0)));
  let savesLine = savesIdx >= 0 ? cardLines[savesIdx] : '';
  if (savesIdx >= 0 && !/[+\-]\d/.test(savesLine) && cardLines[savesIdx + 1]) {
    savesLine += ' ' + cardLines[savesIdx + 1];
  }
  const saves = parseSaves(savesLine);
  const skills = parseSkills(skillsIdx >= 0 ? cardLines[skillsIdx] : '');
  let senses = sensesIdx >= 0 ? cardLines[sensesIdx].replace(/^(感官|观察|察觉)[:：]?\s*/, '').trim() : '';
  if (senses && /[，,]$/.test(senses) && cardLines[sensesIdx + 1]) {
    senses = `${senses} ${cardLines[sensesIdx + 1].trim()}`;
  }
  senses = senses.replace(/[，,]\s*$/, '').trim();
  const languages = langIdx >= 0 ? cardLines[langIdx].replace(/^语言[:：]?\s*/, '').trim() : '';

  const traitLines = cardLines.slice(cr.end + 1, actIdx >= 0 ? actIdx : cardLines.length);
  const traits = groupEntries(traitLines, (line) => {
    const m = line.match(/^([^。，,]{1,16})。/);
    return m ? m[1] : null;
  }).filter((t) => t.name);
  const attackLines = actIdx >= 0 ? cardLines.slice(actIdx + 1, actionEnd) : [];
  const attacks = actionAttackEntries(attackLines).map(parseAttack);

  // 描述：卡标题之前的段落（用传入的标题行下标定位，剔除短标题/字体噪声）
  const descLines = (typeof nameIndex === 'number' ? lines.slice(0, nameIndex) : [])
    .filter((l) => l !== name && l.length > 15 && !/font-family|Arial|Helvetica/.test(l));
  const description = descLines.join(' ').slice(0, 300) || undefined;

  const creatureType = resolveCreatureType(typeInfo.type, module.defaultCreatureType);
  const baseName = name.replace(/[“”"']/g, '').trim();
  const typename = typeInfo.type;

  return {
    campaignId: null,
    templateId: `${module.slug}-${baseName}`,
    name: baseName,
    cr: cr.cr,
    xp: cr.xp,
    proficiencyBonus: cr.pb,
    pbDerived: cr.pbDerived,
    size: typeInfo.size,
    type: typename,
    alignment: typeInfo.alignment,
    ac: ac.ac,
    acNote: ac.acNote || undefined,
    maxHp: hp.maxHp,
    hpDice: hp.hpDice,
    speed: speed.speed,
    speedNotes: speed.speedNotes || undefined,
    ...abilities,
    savingThrows: saves,
    skills,
    senses,
    languages,
    traits,
    attacks: attacks.map((a) => ({ ...a, note: a.note || undefined })),
    description,
    source: module.source,
    sourceDir: module.dir,
    creatureSize: SIZE_ENUM[typeInfo.size],
    creatureType,
  };
}

function parseFile(filePath, module) {
  const text = decodeFile(filePath);
  const lines = stripHtml(text);
  // 锚点：以体型词开头且后接中文种类（排除六维/攻击行）
  const anchors = [];
  lines.forEach((line, i) => {
    if (/^(超巨型|超大型|微型|小型|中型|中形|大型|巨型)[\u4e00-\u9fa5]/.test(line) && i > 0) anchors.push(i);
  });
  const out = [];
  for (let k = 0; k < anchors.length; k++) {
    const aIdx = anchors[k];
    const end = k + 1 < anchors.length ? anchors[k + 1] : lines.length;
    const nameIndex = aIdx - 1;
    const nameRaw = (lines[nameIndex] || '').trim();
    // 标题行常是「中文 English」混排（有时无空格，如「多利先生Mr.Dory」），剥掉尾部英文得纯中文名
    const name = nameRaw.replace(/[A-Za-z][A-Za-z\s'’.\-]*$/, '').trim() || nameRaw;
    const cardLines = lines.slice(aIdx, end);
    report.cards++;
    const card = parseCard(lines, cardLines, name, module, nameIndex);
    if (card) { out.push(card); report.ok++; }
    else report.failed++;
  }
  return out;
}

function collectFiles(module) {
  const base = path.join(CHM, module.dir);
  const files = [];
  for (const sd of module.statDirs.length ? module.statDirs : ['']) {
    const dir = sd ? path.join(base, sd) : base;
    if (!fs.existsSync(dir)) { issue(module.slug, 'dir', `目录不存在: ${path.relative(ROOT, dir)}`); continue; }
    for (const f of fs.readdirSync(dir)) {
      if (!/\.(htm|html)$/i.test(f)) continue;
      // 平铺模式排除索引/目录页
      if (!sd && /^(图鉴|目录|索引)/.test(f)) continue;
      files.push(path.join(dir, f));
    }
  }
  return files.sort();
}

// ===================== 魔法物品（装备库）解析 =====================
// 复用 parse-magic-items.mjs 的类别/稀有度/同调判定，但 id 加书前缀防跨书撞名，
// 并对 LMoP「名称+描述」清单模式（无类型行）按名称后缀兜底推断类别/子类。
const ITEM_CATEGORY_MAP = {
  '武器': '武器', '护甲': '护甲', '药水': '药水', '卷轴': '卷轴',
  '权杖': '法器', '法杖': '法器', '魔杖': '法器',
  '戒指': '杂物', '奇物': '杂物',
};
const ITEM_CATS = '(武器|护甲|药水|戒指|权杖|卷轴|法杖|魔杖|奇物)';
const ITEM_TYPE_FULL = new RegExp(`^${ITEM_CATS}(（[^（）]*）)?，(.+)$`);
const ITEM_TYPE_SPACE = new RegExp(`^${ITEM_CATS}(（[^（）]*）)?\\s+(.+)$`);
const ITEM_RARITY_WORDS = ['多种稀有度', '非普通', '极珍稀', '普通', '珍稀', '传说', '特殊'];

function extractItemRarities(rest) {
  const found = [];
  let s = rest;
  for (const w of ITEM_RARITY_WORDS) {
    if (s.includes(w)) { found.push(w); s = s.split(w).join(''); }
  }
  return found;
}

function parseItemPrereq(attGroup) {
  if (!attGroup) return null;
  const inner = attGroup.slice(2, -3);
  return inner === '' ? '' : inner;
}

// 类型行 → { type, subtype, rarity, attune, prereq }；容忍「类别，稀有度」与「类别 稀有度」两种排版
function parseItemTypeLine(line) {
  if (!line || line.length > 48 || line.includes('。')) return null;
  let m = line.match(ITEM_TYPE_FULL);
  if (!m) {
    const sp = line.match(ITEM_TYPE_SPACE);
    if (sp && extractItemRarities(sp[3]).length > 0) m = sp;
  }
  if (!m) return null;
  let rest = m[3];
  const attMatch = rest.match(/（需[^（）]*同调）/);
  const attune = !!attMatch;
  const prereq = attMatch ? parseItemPrereq(attMatch[0]) : null;
  if (attMatch) rest = rest.replace(attMatch[0], '');
  if (/（\+\d）/.test(rest)) return { type: m[1], subtype: m[2] ? m[2].slice(1, -1) : null, rarity: null, attune, prereq };
  const rarities = extractItemRarities(rest);
  const rarity = rarities.length === 0
    ? (/依.*而不同/.test(rest) ? '多种稀有度' : null)
    : rarities.length === 1 ? rarities[0] : '多种稀有度';
  return { type: m[1], subtype: m[2] ? m[2].slice(1, -1) : null, rarity, attune, prereq };
}

// 名称行 → { zh, en }（同 parse-magic-items）
function splitItemName(nameLines) {
  const joined = nameLines.join(' ').replace(/\s+/g, ' ').trim();
  if (!joined) return { zh: '', en: '' };
  const m = joined.match(/^(.*?[\u4e00-\u9fff）)])\s*([A-Za-z].*)$/);
  if (m) return { zh: m[1].trim(), en: m[2].trim() };
  return { zh: joined, en: '' };
}

// 名称清单兜底：无类型行时按后缀推类别/子类（LMoP 精简格式）
function inferItemCategory(zh) {
  const rules = [
    [/药水/, '药水', '药水'], [/卷轴/, '卷轴', '卷轴'],
    [/法杖/, '法器', '法杖'], [/魔杖/, '法器', '魔杖'], [/权杖/, '法器', '权杖'],
    [/护甲/, '护甲', '护甲'], [/武器/, '武器', '武器'],
    [/戒指/, '杂物', '戒指'],
    [/靴|护手|手套|斗篷|披风|头盔|护符|腰带|护腕|项链/, '杂物', '奇物'],
  ];
  for (const [re, category, subtype] of rules) if (re.test(zh)) return { category, subtype };
  return { category: '杂物', subtype: '奇物' };
}

function extractItemMagicBonus(desc, category) {
  if (!['武器', '护甲', '法器'].includes(category)) return 0;
  // Word 导出常把「护甲等级获得+1」与「加值」拆到两行，先拼回整段再按句匹配
  const norm = desc.replace(/\n+/g, '');
  if (category === '护甲') {
    const m = norm.match(/(?:AC|护甲等级)[^。]{0,20}?[+＋+](\d)\s*加值/);
    if (m && !/对抗|针对|若|如果/.test(m[0])) return parseInt(m[1], 10);
    return 0;
  }
  const atk = norm.match(/攻击检定[^。]{0,40}?[+＋+](\d)/);
  const dmg = norm.match(/伤害[^。]{0,40}?[+＋+](\d)/);
  if (atk && dmg && atk[1] === dmg[1]) return parseInt(atk[1], 10);
  return 0;
}

function buildEquipmentItem(parsed, module) {
  const { zh, en } = splitItemName(parsed.nameLines);
  if (!zh) return null;
  const inferred = parsed.type ? null : inferItemCategory(zh);
  const category = inferred ? inferred.category : ITEM_CATEGORY_MAP[parsed.type];
  const subtype = inferred ? inferred.subtype : (parsed.subtype || parsed.type);
  const rarity = parsed.rarity ?? null;
  const desc = parsed.desc.join('\n').trim();
  if (!desc) { issue(zh, 'description', '空描述，已跳过'); return null; }
  const chargeMatch = desc.match(/(\d+)\s*发充能/);
  const regenMatch = desc.match(/(每天黎明|每[\u4e00-\u9fff]{1,4}黎明|每周|[\d]+天)[^\n]{0,30}?充能/);
  const idBase = zh.replace(/[·、，。！？：；\s()（）]/g, '');
  return {
    id: `${module.slug}-magic-${idBase}`,
    name: zh,
    nameEn: en || undefined,
    category,
    subtype,
    weight: 0,
    price: { amount: 0, unit: 'gp' },
    description: desc,
    properties: [],
    isCustom: false,
    tags: [],
    source: module.source,
    dataResource: '5E不全书',
    campaignId: null,
    magicCategory: '魔法物品',
    tradeCategory: rarity === '传说' || rarity === '极珍稀' ? '贵重物品' : '冒险物品',
    rarity,
    attunement: parsed.attune,
    attunePrereq: parsed.prereq || '',
    magicBonus: extractItemMagicBonus(desc, category),
    charges: chargeMatch ? parseInt(chargeMatch[1], 10) : 0,
    chargeRegen: regenMatch ? regenMatch[0] : '',
    cursed: /诅咒\s*Curse/.test(desc),
    activation: '',
  };
}

// 单个条目的正文 HTML → { nameLines, type..., desc }
function parseItemBody(bodyHtml, nameLines) {
  const bodyLines = stripHtml(bodyHtml);
  let tp = null;
  let typeIdx = -1;
  // 类型行可能跨两行（如「奇物」+「普通」），逐行及相邻两行合并尝试匹配
  for (let i = 0; i < bodyLines.length && i < 4; i++) {
    let p = parseItemTypeLine(bodyLines[i]);
    if (!p && i + 1 < bodyLines.length) {
      p = parseItemTypeLine(`${bodyLines[i]} ${bodyLines[i + 1]}`);
      if (p) { tp = p; typeIdx = i + 1; break; }
    }
    if (p) { tp = p; typeIdx = i; break; }
  }
  if (!tp) {
    const em = bodyHtml.match(/<EM>([\s\S]*?)<\/EM>/i);
    if (em) {
      const emLine = stripHtml(em[1]).join(' ');
      const p = parseItemTypeLine(emLine);
      if (p) {
        tp = p;
        typeIdx = bodyLines.findIndex((l) => l === emLine || emLine.includes(l) || l.includes(emLine));
        if (typeIdx < 0) typeIdx = 0;
      }
    }
  }
  const desc = tp ? bodyLines.slice(typeIdx + 1) : bodyLines;
  return { nameLines, type: tp?.type ?? null, subtype: tp?.subtype ?? null, rarity: tp?.rarity ?? null, attune: tp?.attune ?? false, prereq: tp?.prereq ?? null, desc };
}

function parseItemFile(filePath) {
  const html = decodeFile(filePath);
  const parsed = [];
  // 标题式：<h6>名称</h6>（盐沼幽魂等城主指南式排版）
  const h6 = [...html.matchAll(/<h6[^>]*>([\s\S]*?)<\/h6>/gi)];
  if (h6.length) {
    for (let i = 0; i < h6.length; i++) {
      const start = h6[i].index + h6[i][0].length;
      const end = i + 1 < h6.length ? h6[i + 1].index : html.length;
      parsed.push(parseItemBody(html.slice(start, end), stripHtml(h6[i][1])));
    }
    return parsed;
  }
  // 段落式：<P><STRONG><FONT color=#800000>名称</FONT></STRONG>...（LMoP 精简清单）
  const parts = html.split(/<P>\s*<STRONG>\s*<FONT[^>]*>([\s\S]*?)<\/FONT>\s*<\/STRONG>/i);
  for (let i = 1; i < parts.length; i += 2) {
    const nameLines = stripHtml(parts[i]);
    const bodyHtml = parts[i + 1] ?? '';
    parsed.push(parseItemBody(bodyHtml, nameLines));
  }
  return parsed;
}

function collectItemFiles(module) {
  if (!module.itemFiles || module.itemFiles.length === 0) return [];
  const base = path.join(CHM, module.dir);
  return module.itemFiles
    .map((rel) => path.join(base, rel))
    .filter((p) => {
      if (!fs.existsSync(p)) { issue(module.slug, 'itemDir', `物品文件不存在: ${path.relative(ROOT, p)}`); return false; }
      return true;
    });
}

/** 把模块装备写成 public/seed 分片，并外科式更新索引 kinds.equipments（只动本模块分片与计数）。 */
function applyItemSeed(module, items) {
  const SEED_DIR = path.join(ROOT, 'public/seed');
  const INDEX = path.join(SEED_DIR, '索引.json');
  const KIND_DIR = '装备';
  const book = module.source;

  const groups = new Map();
  for (const it of items) {
    const group = it.category || '未分类';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(it);
  }

  const newShards = [];
  for (const [group, list] of groups) {
    list.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const rel = path.posix.join(book, KIND_DIR, `${group}.json`);
    const abs = path.join(SEED_DIR, rel);
    const json = JSON.stringify(list, null, 2) + '\n';
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, json, 'utf8');
    newShards.push({
      book, group, path: rel, count: list.length,
      bytes: Buffer.byteLength(json), gzip: zlib.gzipSync(Buffer.from(json)).length,
    });
  }

  const index = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  const meta = index.kinds.equipments;
  const kept = meta.shards.filter((s) => s.book !== book);
  meta.shards = [...kept, ...newShards].sort(
    (a, b) => a.book.localeCompare(b.book, 'zh') || a.group.localeCompare(b.group, 'zh'),
  );
  meta.count = meta.shards.reduce((n, s) => n + (s.count || 0), 0);

  const sources = new Set(index.sources || []);
  sources.add(book);
  index.sources = [...sources].sort((a, b) => a.localeCompare(b, 'zh'));
  index.version = `${new Date().toISOString().slice(0, 10)}.1`;
  index.versionNote = `${index.versionNote ? index.versionNote + '；' : ''}接入模组装备：${book}`;

  fs.writeFileSync(INDEX, JSON.stringify(index, null, 2) + '\n', 'utf8');
  console.log(`已写入装备分片：${newShards.map((s) => `${s.path}(${s.count})`).join(', ')}`);
  console.log(`索引装备分片：${meta.shards.length}，总数：${meta.count}，version=${index.version}`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list') || args.length === 0) {
    console.log('已配置模组：');
    for (const m of Object.values(MODULES)) console.log(`  ${m.slug}  ${m.label}  (${m.dir})`);
    return;
  }
  const slug = args.find((a) => !a.startsWith('--'));
  const module = MODULES[slug];
  if (!module) { console.error(`未知模组 slug: ${slug}（用 --list 查看）`); process.exit(1); }
  if (!fs.existsSync(path.join(CHM, module.dir))) {
    console.error(`数据源不存在: ${path.relative(ROOT, path.join(CHM, module.dir))}（先按 skills/不全书搜索 同步 DND5e_chm）`);
    process.exit(1);
  }

  const all = [];
  for (const file of collectFiles(module)) {
    try { all.push(...parseFile(file, module)); }
    catch (e) { report.failed++; issue(path.basename(file), 'exception', e.message); }
  }
  all.sort((a, b) => a.templateId.localeCompare(b.templateId));

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outFile = path.join(OUT_DIR, `module-${module.slug}.json`);
  fs.writeFileSync(outFile, JSON.stringify(all, null, 2) + '\n', 'utf8');

  console.log(`== ${module.label} (${module.slug}) ==`);
  console.log(`数据卡：${report.cards}  成功：${report.ok}  失败：${report.failed}`);
  for (const t of all) {
    console.log(`  - ${t.name}  CR${t.cr} AC${t.ac} HP${t.maxHp} [${t.size} ${t.type}] ${t.creatureType}  攻击${t.attacks.length} 特质${t.traits.length}`);
  }
  if (report.issues.length) {
    console.log('字段提示：');
    for (const it of report.issues) console.log(`  ! ${it.name || '-'} ${it.field}: ${it.msg}`);
  }
  console.log(`产出：${path.relative(ROOT, outFile)}`);

  // 魔法物品（装备库）
  const items = [];
  for (const file of collectItemFiles(module)) {
    try {
      for (const parsed of parseItemFile(file)) {
        const item = buildEquipmentItem(parsed, module);
        if (item) items.push(item);
      }
    } catch (e) { report.failed++; issue(path.basename(file), 'item-exception', e.message); }
  }
  items.sort((a, b) => a.id.localeCompare(b.id));
  const itemOutFile = path.join(OUT_DIR, `module-${module.slug}-items.json`);
  fs.writeFileSync(itemOutFile, JSON.stringify(items, null, 2) + '\n', 'utf8');
  console.log(`装备条目：${items.length}，产出：${path.relative(ROOT, itemOutFile)}`);
  for (const it of items) {
    console.log(`  + ${it.name}  [${it.category}${it.subtype && it.subtype !== it.category ? '/' + it.subtype : ''}] ${it.rarity || '(无稀有度)'}${it.attunement ? ' 同调' : ''}${it.charges ? ' 充能' + it.charges : ''}`);
  }

  if (args.includes('--apply')) {
    const existing = JSON.parse(fs.readFileSync(SEED_JSON, 'utf8'));
    const kept = existing.filter((m) => m.source !== module.source);
    const merged = [...kept, ...all].sort((a, b) => String(a.templateId).localeCompare(String(b.templateId)));
    fs.writeFileSync(SEED_JSON, JSON.stringify(merged, null, 2) + '\n', 'utf8');
    console.log(`已合并进 ${path.relative(ROOT, SEED_JSON)}：${existing.length} → ${merged.length}（+${all.length} 模块条目）`);
  }

  if (args.includes('--seed')) { applySeed(module, all); applyItemSeed(module, items); }
}

/**
 * 把模块怪物写成 public/seed 分片，并外科式更新 索引.json（只动本模块的怪物分片与相关计数）。
 * 不触碰既有其它书源分片。注意：build-seed.mjs 全量重建会以其快照为准；正式化时需把模块怪物
 * 纳入导出快照再走 build-seed，本函数用于单模块试点即时可见。
 */
function applySeed(module, all) {
  const SEED_DIR = path.join(ROOT, 'public/seed');
  const INDEX = path.join(SEED_DIR, '索引.json');
  const KIND_DIR = '怪物';
  const book = module.source;

  const groups = new Map();
  for (const t of all) {
    const group = CREATURE_TYPE_CN[t.creatureType] || '未分类';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(t);
  }

  const newShards = [];
  for (const [group, items] of groups) {
    items.sort((a, b) => String(a.templateId).localeCompare(String(b.templateId)));
    const rel = path.posix.join(book, KIND_DIR, `${group}.json`);
    const abs = path.join(SEED_DIR, rel);
    const json = JSON.stringify(items, null, 2) + '\n';
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, json, 'utf8');
    newShards.push({
      book, group, path: rel, count: items.length,
      bytes: Buffer.byteLength(json), gzip: zlib.gzipSync(Buffer.from(json)).length,
    });
  }

  const index = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  const meta = index.kinds.monsters;
  // 移除本模块旧分片，再并入新分片；按 book/group 中文序排列（与 build-seed 一致）
  const kept = meta.shards.filter((s) => s.book !== book);
  meta.shards = [...kept, ...newShards].sort(
    (a, b) => a.book.localeCompare(b.book, 'zh') || a.group.localeCompare(b.group, 'zh'),
  );
  meta.count = meta.shards.reduce((n, s) => n + (s.count || 0), 0);

  const sources = new Set(index.sources || []);
  sources.add(book);
  index.sources = [...sources].sort((a, b) => a.localeCompare(b, 'zh'));
  index.version = `${new Date().toISOString().slice(0, 10)}.1`;
  index.versionNote = `${index.versionNote ? index.versionNote + '；' : ''}接入模组：${book}`;

  fs.writeFileSync(INDEX, JSON.stringify(index, null, 2) + '\n', 'utf8');
  console.log(`已写入 public/seed：${newShards.map((s) => `${s.path}(${s.count})`).join(', ')}`);
  console.log(`索引怪物分片：${meta.shards.length}，总数：${meta.count}，version=${index.version}`);
}

main();
