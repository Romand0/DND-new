// 探针：NPC 图鉴模板 → Feature[] 适配（npcTemplateFeatures）
// 校验 traits 映射、features 原文回退、role/activation 派生、id 稳定、空模板兜底。
// 运行：QUIET=1 node scripts/probes/probe-npc-features.cjs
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

function tpl(over) {
  return {
    id: 'tpl-1', templateId: 'goblin', name: '哥布林',
    strength: 8, dexterity: 14, constitution: 10, intelligence: 10, wisdom: 8, charisma: 8,
    maxHp: 7, speed: 30, ac: 15, attacks: [], createdAt: 0, updatedAt: 0,
    ...over,
  };
}

async function main() {
  const { npcTemplateFeatures } = await jiti.import('@/data/npcFeatures');

  // ---- traits 映射 ----
  const withTraits = npcTemplateFeatures(tpl({
    traits: [
      { name: '敏锐嗅觉Keen Smell', text: '熊依赖嗅觉进行的感知检定具有优势。' },
      { name: '迅捷逃逸Nimble Escape', text: '地精可在自己的回合，以一个附赠动作来执行撤离或躲藏动作。' },
    ],
  }));
  check('traits 数量正确', withTraits.length === 2, withTraits.length);
  check('名称保留图鉴原文', withTraits[0].name === '敏锐嗅觉Keen Smell', withTraits[0].name);
  check('描述取自 text', withTraits[0].description === '熊依赖嗅觉进行的感知检定具有优势。', withTraits[0].description);
  check('分类为怪物特性', withTraits[0].category === '怪物特性', withTraits[0].category);
  check('id 稳定且含 templateId', withTraits[0].id === 'npc-feat-goblin-0', withTraits[0].id);
  check('被动特性 role=passive', withTraits[0].role === 'passive', withTraits[0].role);
  check('附赠动作特性 role=active', withTraits[1].role === 'active', withTraits[1].role);
  check('附赠动作特性 activation=bonus', withTraits[1].activation === 'bonus', withTraits[1].activation);

  // ---- traits 缺失回退 features 原文 ----
  const rawOnly = npcTemplateFeatures(tpl({ traits: [], features: '  特殊能力原文  ' }));
  check('features 回退为单条', rawOnly.length === 1, rawOnly.length);
  check('features 回退用模板名', rawOnly[0].name === '哥布林', rawOnly[0].name);
  check('features 回退去首尾空白', rawOnly[0].description === '特殊能力原文', rawOnly[0].description);
  check('features 回退 id 为 features 后缀', rawOnly[0].id === 'npc-feat-goblin-features', rawOnly[0].id);

  // ---- 空模板 ----
  check('无 traits/features → []', npcTemplateFeatures(tpl({ traits: [] })).length === 0, 'not empty');
  check('null 模板 → []', npcTemplateFeatures(null).length === 0, 'not empty');
  check('undefined 模板 → []', npcTemplateFeatures(undefined).length === 0, 'not empty');

  // ---- 名称全空白的 traits 被过滤 ----
  const blank = npcTemplateFeatures(tpl({ traits: [{ name: '   ', text: 'x' }, { name: '有效', text: 'y' }] }));
  check('空白名被过滤', blank.length === 1 && blank[0].name === '有效', blank.map(t => t.name));

  console.log(`=== NPC 特性解析探针: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) { console.log('FAILED: ' + failures.join(' | ')); process.exit(1); }
}

main().catch(err => { console.error(err); process.exit(1); });
