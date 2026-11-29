// 战斗外施法扣费纯函数：角色对象、成本快照进，更新后的角色与变更摘要出。
// 不读写数据库；审批端点在 D1 batch 中调用，冲突时由端点执行补偿。
import type { CharacterLike, EquipmentLike, SpellCastCost } from './_spellCost';

export interface SpellCostApplyResult {
  character: CharacterLike;
  changes: string[];
}

function cloneCharacter<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function equipmentId(item: EquipmentLike): string {
  return item.childId || item.id || '';
}

export function applySpellCost(
  character: CharacterLike,
  cost: SpellCastCost,
  options?: { waiveMaterials?: boolean },
): SpellCostApplyResult {
  const next = cloneCharacter(character);
  const changes: string[] = [];

  if (typeof cost.slotLevel === 'number' && cost.slotLevel > 0) {
    const key = `level${cost.slotLevel}`;
    const slot = next.spells?.spellSlots?.[key];
    if (slot) {
      const before = slot.used ?? 0;
      slot.used = Math.min(slot.max, before + 1);
      changes.push(`法术位 ${cost.slotLevel} 环 ${before}/${slot.max} → ${slot.used}/${slot.max}`);
    }
  }

  const waiveMaterials = options?.waiveMaterials === true;
  const inventory = Array.isArray(next.equipment) ? next.equipment : [];
  for (const consume of cost.consumption) {
    // 豁免只作用于材料；卷轴是施法凭证，仍按成本快照消耗。
    if (waiveMaterials && consume.childId !== cost.scrollChildId) continue;
    const id = consume.childId;
    if (!id) continue;
    const index = inventory.findIndex((item) => equipmentId(item) === id);
    if (index < 0) continue;
    const item = inventory[index];
    const quantity = Math.max(1, consume.quantity || 1);
    const nextQuantity = (item.quantity ?? 1) - quantity;
    changes.push(`消耗 ${item.name} x${quantity}`);
    if (nextQuantity <= 0) {
      inventory.splice(index, 1);
    } else {
      item.quantity = nextQuantity;
    }
  }
  if (waiveMaterials && cost.consumption.some((item) => item.childId !== cost.scrollChildId)) {
    changes.push('DM 豁免材料消耗');
  }
  next.equipment = inventory;

  return { character: next, changes };
}

export function summarizeSpellCast(cost: SpellCastCost): string {
  const parts: string[] = [];
  if (typeof cost.slotLevel === 'number' && cost.slotLevel > 0) parts.push(`${cost.slotLevel} 环法术位`);
  else if (cost.method === 'ritual') parts.push('仪式施法');
  else if (cost.method === 'scroll') parts.push(`卷轴「${cost.scrollName || '法术卷轴'}」`);
  else parts.push('戏法');
  if (cost.consumption.length > 0) parts.push(`消耗 ${cost.consumption.map((item) => item.name).join('、')}`);
  return parts.join('；');
}
