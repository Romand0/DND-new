// 团组层拓展规则选集：CampaignContext 在切换团组时把 campaign.ruleVariants 注入这里；
// 引擎侧用 isRuleVariantEnabled(id) 查询是否启用，从而「覆盖 5e 默认」或「开启新玩法」。
// 与 libraryScope（只控可见性）不同：本模块决定机制是否生效。
//
// 语义：
//   - 注入 null/undefined = 尚未配置（离线/迁移前）→ 回落到 Catalog 的 defaultEnabled 集合；
//   - 注入数组（含空数组）= 已按团组配置，只有集合内规则生效。
// 这样迁移前的旧团组/公共页仍保持内嵌规则的默认行为，避免「火焰照明突然失效」之类回归。
import type { RuleVariant } from '@/types/ruleVariant';
import { RULE_VARIANTS, RULE_VARIANTS_BY_ID } from '@/data/ruleVariants';

const DEFAULT_ENABLED: Set<string> = new Set(
  RULE_VARIANTS.filter((r) => r.defaultEnabled).map((r) => r.id),
);

let configured = false;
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

/** 注入当前团组启用的规则 id 子集；null/undefined 表示未配置（回落默认）。 */
export function setRuleVariantScope(ids: string[] | null | undefined): void {
  if (ids == null) {
    configured = false;
    enabled = new Set();
  } else {
    configured = true;
    enabled = new Set(ids.filter((x) => typeof x === 'string' && x.length > 0));
  }
  notify();
}

export function getRuleVariantScope(): string[] {
  return [...enabled];
}

/** 引擎侧唯一查询入口：某条拓展规则在当前团组是否启用。 */
export function isRuleVariantEnabled(id: string): boolean {
  if (enabled.has(id)) return true;
  if (!configured) return DEFAULT_ENABLED.has(id);
  return false;
}

/** 已启用且目录可解析的规则条目（含未配置时的默认集合，过滤脏 id/未登记 id）。 */
export function getEnabledRuleVariants(): RuleVariant[] {
  const ids = configured ? [...enabled] : [...DEFAULT_ENABLED];
  const out: RuleVariant[] = [];
  for (const id of ids) {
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
