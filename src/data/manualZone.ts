// 区域施法的手动落地区：把「形状+尺寸+朝向 → 几何格子集 → BattlegroundZone 规格」抽成纯函数，
// 供 useManualRecord 与探针共用（几何单一事实源仍是 computeAoeCells）。伤害结算留给 zoneRules
// 在进入/回合结束时触发，本模块只产出区域规格。
import { computeAoeCells, describeAoeSpec, type AoeShape, type AoeSpec } from '@/data/aoeShapes';
import type { Bearing } from '@/data/battleGeometry';
import { normalizeDamageType } from '@/data/damageRules';
import {
  GRID_PRESETS,
  ZONE_PRESETS,
  type BattlegroundZone,
  type GridSize,
  type ZoneType,
} from '@/types/battleground';
import type { AbilityKey } from '@/types/character';

export interface ManualZoneInput {
  shape: AoeShape;
  /** 尺：球/柱=半径，锥/线=长度，立方=边长 */
  sizeFt: number;
  direction: Bearing;
  /** 施法者所在格 */
  origin: { col: number; row: number };
  grid: GridSize;
  zoneType: ZoneType;
  /** 每次触发伤害（0 = 无伤害） */
  amount: number;
  /** 原始伤害类型文本（兼容中/英），空则按区域预设 */
  damageType: string;
  magical: boolean;
  saveAbility: AbilityKey;
  /** <= 0 = 不设豁免 */
  saveDc: number;
  /** 豁免成功减半（false = 免伤） */
  halfOnSave: boolean;
  durationRounds: number;
  movable: boolean;
  source: string;
  isPlayback: boolean;
  castRound: number;
}

export type BuildManualZoneResult =
  | {
      ok: true;
      zone: Omit<BattlegroundZone, 'id'>;
      cells: string[];
      spec: AoeSpec;
      summary: string;
    }
  | { ok: false; error: string };

/** 形状 + 尺寸 → AoeSpec（球/柱取半径，锥/线取长度，立方取边长；线宽固定 5 尺） */
export function manualZoneSpec(shape: AoeShape, sizeFt: number): AoeSpec {
  if (shape === 'cube') return { shape: 'cube', sideFt: sizeFt };
  if (shape === 'line') return { shape: 'line', lengthFt: sizeFt, widthFt: 5 };
  if (shape === 'cone') return { shape: 'cone', lengthFt: sizeFt };
  return { shape, radiusFt: sizeFt };
}

export function buildManualZone(input: ManualZoneInput): BuildManualZoneResult {
  if (!Number.isFinite(input.sizeFt) || input.sizeFt <= 0) {
    return { ok: false, error: '请输入有效的区域尺寸（正整数尺）' };
  }
  const spec = manualZoneSpec(input.shape, input.sizeFt);
  const grid = GRID_PRESETS[input.grid];
  const result = computeAoeCells({
    spec,
    origin: input.origin,
    direction: input.direction,
    selfOriginated: true,
    bounds: { cols: grid.cols, rows: grid.rows },
  }, 'template');
  if (result.cells.length === 0) {
    return { ok: false, error: '区域未覆盖任何格子（可能越界），请调整尺寸或位置' };
  }
  const preset = ZONE_PRESETS[input.zoneType];
  const cells = result.cells.map(c => `${c.col},${c.row}`);
  const amount = Math.max(0, Math.floor(input.amount) || 0);
  const hasSave = Number.isFinite(input.saveDc) && input.saveDc > 0;
  const damageType = normalizeDamageType(input.damageType) ?? preset.damage?.damageType ?? '火焰';
  const duration = Math.max(0, Math.floor(input.durationRounds) || 0);
  const zone: Omit<BattlegroundZone, 'id'> = {
    type: input.zoneType,
    label: preset.label,
    cells,
    color: preset.color,
    damage: amount > 0
      ? {
          amount,
          damageType,
          magical: input.magical,
          ...(hasSave
            ? { save: { ability: input.saveAbility, dc: Math.floor(input.saveDc), onSuccess: input.halfOnSave ? 'half' : 'none' } }
            : {}),
        }
      : undefined,
    movable: input.movable,
    createdRound: input.isPlayback ? input.castRound : 0,
    durationRounds: duration,
    ...(input.isPlayback && duration > 0 ? { expireRound: input.castRound + duration - 1 } : {}),
    source: input.source,
    hitRounds: {},
  };
  const dmgTag = amount > 0 ? `，每次 ${amount} 点${damageType}伤害` : '';
  const saveTag = hasSave ? `，DC${Math.floor(input.saveDc)} 豁免${input.halfOnSave ? '半伤' : '免伤'}` : '';
  const summary = `生成${describeAoeSpec(spec)}区域（${cells.length} 格${duration > 0 ? `，持续${duration}轮` : '，永久'}${dmgTag}${saveTag}）`;
  return { ok: true, zone, cells, spec, summary };
}
