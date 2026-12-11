// 拓展规则目录（provenance 单一事实源）：每条规则都带来源书名、分类与「覆盖了哪条 5e 默认」。
// 未接入引擎的条目照常可展示、可标源（implemented=false），接入后由引擎侧 isRuleVariantEnabled 分流。
// 新增拓展机制时在此登记，不要把 provenance 散落在各引擎注释里。
import type { RuleVariant, RuleVariantDomain } from '@/types/ruleVariant';

export const RULE_VARIANTS: RuleVariant[] = [
  {
    id: 'tce-bladesong',
    name: '剑歌',
    nameEn: 'Bladesong',
    source: '塔莎的万事坩埚',
    category: 'grafted',
    domain: 'combat',
    summary: '法师剑咏以附赠动作进入剑歌：AC 加智力调整值（至少 +1），并附带速度/特技/专注加值。',
    overrides: '默认 AC 公式（无甲/护甲基础之上再叠加智力调整值）',
    implemented: true,
    defaultEnabled: false,
  },
  {
    id: 'dmg-flanking',
    name: '夹击',
    nameEn: 'Flanking',
    source: '城主指南 2014',
    category: 'optional',
    domain: 'combat',
    summary: '近战攻击时若目标被两名及以上敌对生物夹在两侧，攻击者获得优势。',
    overrides: '默认：站位不提供优势',
    implemented: false,
    defaultEnabled: false,
  },
  {
    id: 'dmg-massive-damage',
    name: '重伤',
    nameEn: 'Massive Damage',
    source: '城主指南 2014',
    category: 'optional',
    domain: 'combat',
    summary: '单次受到至少最大生命值一半的伤害时，需通过 DC 15 体质豁免，否则重伤。',
    overrides: '默认：单次高额伤害无额外惩罚',
    implemented: false,
    defaultEnabled: false,
  },
  {
    id: 'dmg-lingering-injuries',
    name: '血与伤',
    nameEn: 'Lingering Injuries',
    source: '城主指南 2014',
    category: 'subsystem',
    domain: 'combat',
    summary: '重伤、濒死或重击时掷血与伤表，获得持久伤势（断肢/内伤/疤痕等）。',
    overrides: '默认：受伤仅结算生命值',
    implemented: false,
    defaultEnabled: false,
  },
  {
    id: 'dmg-spell-points',
    name: '法术点',
    nameEn: 'Spell Points',
    source: '城主指南 2014',
    category: 'variant',
    domain: 'spellcasting',
    summary: '以法术点池替代逐环法术位，点数可自由换取不同环阶法术。',
    overrides: '默认：逐环法术位施法',
    implemented: false,
    defaultEnabled: false,
  },
  {
    id: 'xge-tool-proficiencies',
    name: '工具熟练',
    nameEn: 'Tool Proficiencies',
    source: '珊娜萨的万事指南',
    category: 'variant',
    domain: 'checks',
    summary: '把工具熟练与属性检定结合，允许以工具加值参与相关检定。',
    overrides: '默认：工具熟练仅用于特定操作，不参与常规检定',
    implemented: false,
    defaultEnabled: false,
  },
  {
    id: 'xge-simultaneous-effects',
    name: '同时效应',
    nameEn: 'Simultaneous Effects',
    source: '珊娜萨的万事指南',
    category: 'variant',
    domain: 'combat',
    summary: '多个效应在同一时点触发时，由当前回合生物决定结算顺序。',
    overrides: '默认：按声明顺序即时结算',
    implemented: false,
    defaultEnabled: false,
  },
];

export const RULE_VARIANTS_BY_ID = new Map(RULE_VARIANTS.map((r) => [r.id, r]));

export function resolveRuleVariant(id: string): RuleVariant | undefined {
  return RULE_VARIANTS_BY_ID.get(id);
}

/** 按来源书名分组（UI「特殊规则」按书分区渲染）。 */
export function listRuleVariantsBySource(): Map<string, RuleVariant[]> {
  const groups = new Map<string, RuleVariant[]>();
  for (const r of RULE_VARIANTS) {
    const arr = groups.get(r.source) ?? [];
    arr.push(r);
    groups.set(r.source, arr);
  }
  return groups;
}

const DOMAIN_ORDER: RuleVariantDomain[] = ['combat', 'checks', 'spellcasting', 'exploration', 'character'];
export function domainRank(domain: RuleVariantDomain): number {
  const i = DOMAIN_ORDER.indexOf(domain);
  return i < 0 ? DOMAIN_ORDER.length : i;
}
