// 标准 5e 条件规则 —— 条件包含图、闭包展开与能力标志推导
// 单一事实源：条件语义在这里维护，状态定义只负责展示与专属效果。

import type { ConditionRuleSpec } from '@/types/status';

export const STANDARD_CONDITION_IDS = [
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
  'exhaustion',
] as const;

export type StandardConditionId = typeof STANDARD_CONDITION_IDS[number];

const STANDARD_CONDITION_SET: ReadonlySet<string> = new Set(STANDARD_CONDITION_IDS);

/** 条件包含关系：被包含的条件由闭包派生，不物化实例 */
export const CONDITION_IMPLIES: Partial<Record<StandardConditionId, StandardConditionId[]>> = {
  paralyzed: ['incapacitated'],
  petrified: ['incapacitated'],
  stunned: ['incapacitated'],
  unconscious: ['incapacitated', 'prone'],
};

export const CONDITION_RULES: Record<StandardConditionId, ConditionRuleSpec> = {
  blinded: {
    blocks: {},
    attack: { ownDisadvantage: true, incomingAdvantage: true },
  },
  charmed: {
    blocks: {},
  },
  deafened: {
    blocks: {},
  },
  frightened: {
    blocks: {},
    attack: { ownDisadvantage: true },
  },
  grappled: {
    speed: 'zero',
  },
  incapacitated: {
    blocks: {
      action: true,
      bonusAction: true,
      reaction: true,
      concentration: true,
      somatic: true,
    },
  },
  invisible: {
    blocks: {},
    attack: { ownAdvantage: true, incomingDisadvantage: true },
  },
  paralyzed: {
    blocks: {
      action: true,
      bonusAction: true,
      reaction: true,
      speech: true,
      concentration: true,
      somatic: true,
    },
    autoFailSaves: ['strength', 'dexterity'],
    attack: { incomingAdvantage: true, autoCritWithin5ft: true },
    speed: 'zero',
  },
  petrified: {
    blocks: {
      action: true,
      bonusAction: true,
      reaction: true,
      speech: true,
      concentration: true,
      somatic: true,
    },
    autoFailSaves: ['strength', 'dexterity'],
    attack: { incomingAdvantage: true },
    speed: 'zero',
    damage: { resistanceAll: true },
  },
  poisoned: {
    blocks: {},
    attack: { ownDisadvantage: true },
  },
  prone: {
    blocks: {},
    attack: { ownDisadvantage: true, incomingAdvantage: true },
  },
  restrained: {
    blocks: {},
    autoFailSaves: [],
    attack: { ownDisadvantage: true, incomingAdvantage: true },
    speed: 'zero',
  },
  stunned: {
    blocks: {
      action: true,
      bonusAction: true,
      reaction: true,
      concentration: true,
      somatic: true,
    },
    autoFailSaves: ['strength', 'dexterity'],
    attack: { incomingAdvantage: true },
    speed: 'zero',
  },
  unconscious: {
    blocks: {
      action: true,
      bonusAction: true,
      reaction: true,
      speech: true,
      concentration: true,
      somatic: true,
    },
    autoFailSaves: ['strength', 'dexterity'],
    attack: { ownDisadvantage: true, incomingAdvantage: true, autoCritWithin5ft: true },
    speed: 'zero',
  },
  exhaustion: {
    exhaustion: { maxLevel: 6, lethalAt: 6 },
  },
};

export function isStandardConditionId(id: string): id is StandardConditionId {
  return STANDARD_CONDITION_SET.has(id);
}

export function getConditionRule(id: string): ConditionRuleSpec | undefined {
  return isStandardConditionId(id) ? CONDITION_RULES[id] : undefined;
}

/**
 * 展开条件闭包：输入活跃条件 ID，返回包含隐含条件的完整集合。
 * 使用 BFS，并对包含图做深度守卫，避免错误配置导致无限递归。
 */
export function expandConditionClosure(ids: Iterable<string>): Set<string> {
  const closure = new Set<string>();
  const queue: string[] = [];

  for (const id of ids) {
    if (!closure.has(id)) {
      closure.add(id);
      queue.push(id);
    }
  }

  let guard = 0;
  const limit = Math.max(64, closure.size * 8);
  while (queue.length > 0) {
    if (++guard > limit) {
      throw new Error(`Condition implication graph appears cyclic near: ${queue[0]}`);
    }
    const current = queue.shift()!;
    const implied = isStandardConditionId(current) ? CONDITION_IMPLIES[current] : undefined;
    if (!implied) continue;
    for (const next of implied) {
      if (!closure.has(next)) {
        closure.add(next);
        queue.push(next);
      }
    }
  }

  return closure;
}

/** 注册期/探针启动时校验包含图无环 */
export function assertConditionGraphAcyclic(): void {
  for (const id of STANDARD_CONDITION_IDS) {
    expandConditionClosure([id]);
  }
}

export type ConditionAbility = NonNullable<ConditionRuleSpec['autoFailSaves']>[number];

/** 从条件闭包汇总自动失败豁免属性（力量/敏捷等） */
export function deriveAutoFailSaveAbilities(closure: ReadonlySet<string>): Set<ConditionAbility> {
  const abilities = new Set<ConditionAbility>();
  for (const id of closure) {
    const rule = getConditionRule(id);
    if (!rule?.autoFailSaves) continue;
    for (const ability of rule.autoFailSaves) abilities.add(ability);
  }
  return abilities;
}

export interface ConditionAttackFlags {
  ownAdvantage: boolean;
  ownDisadvantage: boolean;
  incomingAdvantage: boolean;
  incomingDisadvantage: boolean;
  autoCritWithin5ft: boolean;
}

/** 从条件闭包汇总攻击判定修正（方向已分开，autoCrit 仅在 5 尺内触发） */
export function deriveAttackFlags(closure: ReadonlySet<string>): ConditionAttackFlags {
  const flags: ConditionAttackFlags = {
    ownAdvantage: false,
    ownDisadvantage: false,
    incomingAdvantage: false,
    incomingDisadvantage: false,
    autoCritWithin5ft: false,
  };
  for (const id of closure) {
    const attack = getConditionRule(id)?.attack;
    if (!attack) continue;
    if (attack.ownAdvantage) flags.ownAdvantage = true;
    if (attack.ownDisadvantage) flags.ownDisadvantage = true;
    if (attack.incomingAdvantage) flags.incomingAdvantage = true;
    if (attack.incomingDisadvantage) flags.incomingDisadvantage = true;
    if (attack.autoCritWithin5ft) flags.autoCritWithin5ft = true;
  }
  return flags;
}

/** 从条件闭包汇总速度限制；'zero' 优先于 'half' */
export function deriveSpeedRestriction(closure: ReadonlySet<string>): 'zero' | 'half' | null {
  let half = false;
  for (const id of closure) {
    const speed = getConditionRule(id)?.speed;
    if (speed === 'zero') return 'zero';
    if (speed === 'half') half = true;
  }
  return half ? 'half' : null;
}

export interface ConditionFlags {
  isIncapacitated: boolean;
  canSpeak: boolean;
  canGesticulate: boolean;
  concentrationBroken: boolean;
}

/** 从条件闭包推导动作/言语/手势/专注标志（保持与既有 CombatantStatusFlags 语义一致） */
export function deriveConditionFlags(closure: ReadonlySet<string>): ConditionFlags {
  let blocksAction = false;
  let blocksSpeech = false;
  let blocksSomatic = false;
  let blocksConcentration = false;

  for (const id of closure) {
    const rule = getConditionRule(id);
    if (!rule?.blocks) continue;
    if (rule.blocks.action) blocksAction = true;
    if (rule.blocks.speech) blocksSpeech = true;
    if (rule.blocks.somatic) blocksSomatic = true;
    if (rule.blocks.concentration) blocksConcentration = true;
  }

  const isIncapacitated = blocksAction;
  return {
    isIncapacitated,
    canSpeak: !blocksSpeech,
    canGesticulate: !blocksSomatic,
    concentrationBroken: isIncapacitated || blocksConcentration,
  };
}
