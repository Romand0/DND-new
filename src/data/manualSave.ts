// 手动记录的豁免判定：目标 d20（含优/劣势两颗）+ 豁免加值 vs DC → 成功/失败 → 豁免后伤害（纯函数）
//
// 与 aoe_save 通道（data/aoeSaveEngine.applyAoeSave）保持同一语义：
// 总值 ≥ DC 为成功；成功时默认减半（floor），可关闭「成功减半」；失败全额。
// 伤害的抗性/易伤/免疫与致命击倒由调用方（useManualRecord.applyManualDamageOutcome）在
// 本函数返回的 damage 之上继续结算，保证与攻击/施法链同源。
import type { ManualMode } from '@/types/combat';

export interface ManualSaveInput {
  /** 骰值：[单骰] 或 [两颗]（配合 mode 取高/取低） */
  d20: number[];
  saveBonus: number;
  dc: number;
  mode: ManualMode;
  /** 豁免判定的原始伤害总量（已掷出/已填入，未取半） */
  rawDamage: number;
  /** 成功是否减半（false = 成功免伤，即闪避/反射定身类） */
  halfOnSave: boolean;
}

export interface ManualSaveResult {
  /** 生效骰（优/劣势为取高/取低后的值） */
  d20: number;
  total: number;
  success: boolean;
  /** 豁免后进入伤害结算的原始值（成功且免半 → 0；成功且半伤 → floor(raw/2)；失败 → raw） */
  damage: number;
}

export function resolveManualSave(input: ManualSaveInput): ManualSaveResult {
  const dice = input.d20.filter(n => Number.isFinite(n));
  let d20: number;
  if (input.mode === 'advantage') d20 = Math.max(...dice);
  else if (input.mode === 'disadvantage') d20 = Math.min(...dice);
  else d20 = dice[0] ?? 0;

  const bonus = Number.isFinite(input.saveBonus) ? input.saveBonus : 0;
  const total = d20 + bonus;
  const success = total >= input.dc;
  const raw = Math.max(0, Math.floor(Number.isFinite(input.rawDamage) ? input.rawDamage : 0));
  const damage = success ? (input.halfOnSave ? Math.floor(raw / 2) : 0) : raw;
  return { d20, total, success, damage };
}
