// 法术流程绑定解析：把「云端 spell_flow_bindings」与「种子 spellId 自绑定」
// 合成统一的只读绑定视图。种子流程随仓库分发、不进 D1 flows 表，因此不能靠
// spell_flow_bindings 表达绑定；此前只有战斗施法弹窗做了自绑定回退，绑定管理/
// 计数/流程侧视图都只读云端绑定，表现为「种子流程未绑定」。此处提供单一事实源。

import type { FlowDefinition } from '@/types/flow';
import type { Spell } from '@/types/spell';
import type { EffectLanding } from '@/types/combat';
import { bindingStore } from '@/data/bindingStore';
import flowStore from '@/data/flowStore';
import { spellStore } from '@/data/spellStore';
import { getSeedFlow, getSeedFlowBySpellId } from '@/data/flowSeed';

export type BindingSource = 'cloud' | 'seed';

export interface ResolvedSpellBinding {
  /** 稳定 key，供 React 列表使用 */
  key: string;
  spellId: string;
  flowId: string;
  source: BindingSource;
  /** 云端绑定行 ID；种子自绑定为空 */
  bindingId?: string;
  flow: FlowDefinition;
  /** 绑定级效果落地路由（缺省按「有 flow = auto」推导） */
  effectLanding?: EffectLanding;
}

export interface ResolvedFlowBinding {
  key: string;
  spellId: string;
  flowId: string;
  source: BindingSource;
  bindingId?: string;
  spell: Spell;
  /** 绑定级效果落地路由（缺省按「有 flow = auto」推导） */
  effectLanding?: EffectLanding;
}

/** 种子流程且尚未发布到 D1（本地镜像无同 id 行）：只能通过 spellId 自绑定 */
export function isSeedOnlyFlow(flowId: string): boolean {
  return getSeedFlow(flowId) !== null && !flowStore.hasLocalMirror(flowId);
}

function publishedSeedFlowForSpell(spellId: string): FlowDefinition | null {
  const seed = getSeedFlowBySpellId(spellId);
  if (!seed) return null;
  const flow = flowStore.getPublished(seed.id) ?? seed;
  return flow && flow.publishedVersion && flow.publishedVersion > 0 ? flow : null;
}

/** 法术侧：云端绑定 + 种子自绑定，按 flowId 去重（云端优先） */
export function resolveSpellBindings(spellId: string): ResolvedSpellBinding[] {
  if (!spellId) return [];
  const out: ResolvedSpellBinding[] = [];
  const seen = new Set<string>();

  for (const binding of bindingStore.getBySpellId(spellId)) {
    const flow = flowStore.getById(binding.flow_id);
    if (!flow || seen.has(flow.id)) continue;
    seen.add(flow.id);
    out.push({
      key: `cloud:${binding.id}`,
      spellId,
      flowId: flow.id,
      source: 'cloud',
      bindingId: binding.id,
      flow,
      effectLanding: flow.effectLanding,
    });
  }

  const seedFlow = publishedSeedFlowForSpell(spellId);
  if (seedFlow && !seen.has(seedFlow.id)) {
    seen.add(seedFlow.id);
    out.push({
      key: `seed:${seedFlow.id}`,
      spellId,
      flowId: seedFlow.id,
      source: 'seed',
      flow: seedFlow,
      effectLanding: seedFlow.effectLanding,
    });
  }

  return out;
}

/** 流程侧：云端绑定 + 种子自绑定（种子流程的 spellId），按 spellId 去重 */
export function resolveFlowBindings(flowId: string): ResolvedFlowBinding[] {
  if (!flowId) return [];
  const out: ResolvedFlowBinding[] = [];
  const seen = new Set<string>();

  for (const binding of bindingStore.getByFlowId(flowId)) {
    const spell = spellStore.getById(binding.spell_id);
    if (!spell || seen.has(spell.id)) continue;
    seen.add(spell.id);
    out.push({
      key: `cloud:${binding.id}`,
      spellId: spell.id,
      flowId,
      source: 'cloud',
      bindingId: binding.id,
      spell,
      effectLanding: flowStore.getById(flowId)?.effectLanding,
    });
  }

  const seed = getSeedFlow(flowId);
  if (seed?.spellId && !seen.has(seed.spellId)) {
    const spell = spellStore.getById(seed.spellId);
    if (spell) {
      seen.add(spell.id);
      out.push({
        key: `seed:${flowId}:${spell.id}`,
        spellId: spell.id,
        flowId,
        source: 'seed',
        spell,
        effectLanding: seed.effectLanding,
      });
    }
  }

  return out;
}

export function countSpellBindings(spellId: string): number {
  return resolveSpellBindings(spellId).length;
}

/**
 * 法术的默认效果落地路由：
 *  - 本地显式覆盖优先（SPELL_LANDING_OVERRIDES）
 *  - 有可用绑定（云端/种子）→ 绑定显式 effectLanding 优先，否则 auto
 *  - 无绑定 → dm（无 flow 只能由 DM 落地）
 */
const SPELL_LANDING_OVERRIDES: Record<string, EffectLanding> = {
  // v1 试点：圣火（有 flow，伤害）→ 引擎草稿 + DM 确认
  'sacred-flame': 'hybrid',
};

export function resolveSpellEffectLanding(spellId: string): EffectLanding {
  const override = SPELL_LANDING_OVERRIDES[spellId];
  if (override) return override;
  const bindings = resolveSpellBindings(spellId);
  if (bindings.length === 0) return 'dm';
  const explicit = bindings.map((b) => b.effectLanding).find((v): v is EffectLanding => Boolean(v));
  return explicit ?? 'auto';
}

export function countFlowBindings(flowId: string): number {
  return resolveFlowBindings(flowId).length;
}
