// 特殊规则分区与状态：把 ruleVariants 目录按「三宝书补丁 / 拓展 / 其他出版物」归类，
// 供「特殊规则」管理界面分区渲染与整本接入计算。纯函数，无 store/DOM 依赖。
import type { RuleVariant } from '@/types/ruleVariant';

export type RuleSectionKey = 'core' | 'expansion' | 'other';

/** 单条规则的接入状态：常开 / 可挂载 / 待接入引擎 */
export type RuleMountStatus = 'always' | 'mountable' | 'planned';

export interface RuleGroup {
  source: string;
  rules: RuleVariant[];
  /** 该来源下可挂载（implemented && mountable）的规则 id，用于「整本接入/移除」 */
  mountableIds: string[];
}

export interface RuleSection {
  key: RuleSectionKey;
  groups: RuleGroup[];
}

export const RULE_SECTION_LABEL: Record<RuleSectionKey, string> = {
  core: '三宝书内置补丁',
  expansion: '拓展规则书',
  other: '其他出版物',
};

// 三宝书内的可选/补丁规则，按来源名识别（含 2014 与 2024 两版）
const CORE_SOURCE_RE = /玩家手册|城主指南|怪物图鉴/;

export function classifyRuleSource(source: string, expansionSources: Set<string>): RuleSectionKey {
  if (CORE_SOURCE_RE.test(source)) return 'core';
  if (expansionSources.has(source)) return 'expansion';
  return 'other';
}

export function ruleMountStatus(r: RuleVariant): RuleMountStatus {
  if (!r.implemented) return 'planned';
  if (r.mountable) return 'mountable';
  return 'always';
}

export function mountableIdsOf(rules: RuleVariant[]): string[] {
  return rules.filter((r) => r.implemented && r.mountable).map((r) => r.id);
}

const SECTION_ORDER: RuleSectionKey[] = ['core', 'expansion', 'other'];

/** 把规则按 分区 → 来源书 归类；空分区不输出。 */
export function buildRuleSections(rules: RuleVariant[], expansionSources: Set<string>): RuleSection[] {
  const buckets = new Map<RuleSectionKey, Map<string, RuleVariant[]>>();
  for (const key of SECTION_ORDER) buckets.set(key, new Map());

  for (const r of rules) {
    const key = classifyRuleSource(r.source, expansionSources);
    const groups = buckets.get(key)!;
    const arr = groups.get(r.source) ?? [];
    arr.push(r);
    groups.set(r.source, arr);
  }

  return SECTION_ORDER.map((key) => ({
    key,
    groups: [...buckets.get(key)!.entries()].map(([source, rs]) => ({
      source,
      rules: rs,
      mountableIds: mountableIdsOf(rs),
    })),
  })).filter((s) => s.groups.length > 0);
}
