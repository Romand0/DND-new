// 团组层拓展规则选集：CampaignContext 在切换团组时把 campaign.ruleVariants 注入这里；
// 引擎侧用 isRuleVariantEnabled(id) 查询是否启用，从而「覆盖 5e 默认」或「开启新玩法」。
// 与 libraryScope（只控可见性）不同：本模块决定机制是否生效。默认空集 = 全部按 5e 默认行为。
import type { RuleVariant } from '@/types/ruleVariant';
import { RULE_VARIANTS_BY_ID } from '@/data/ruleVariants';

let enabled: Set<string> = new Set();
const listeners: (() => void)[] = [];

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // 单个订阅者异常不影响其它订阅者
    }
  }
}

/** 注入当前团组启用的规则 id 子集（换团组/清存储时调用；null 视作空集）。 */
export function setRuleVariantScope(ids: string[] | null | undefined): void {
  enabled = new Set(Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && x.length > 0) : []);
  notify();
}

export function getRuleVariantScope(): string[] {
  return [...enabled];
}

/** 引擎侧唯一查询入口：某条拓展规则在当前团组是否启用。 */
export function isRuleVariantEnabled(id: string): boolean {
  return enabled.has(id);
}

/** 已启用且目录可解析的规则条目（过滤脏 id/未登记 id）。 */
export function getEnabledRuleVariants(): RuleVariant[] {
  const out: RuleVariant[] = [];
  for (const id of enabled) {
    const r = RULE_VARIANTS_BY_ID.get(id);
    if (r) out.push(r);
  }
  return out;
}

export function subscribeRuleVariantScope(fn: () => void): () => void {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}
