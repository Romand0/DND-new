// 网格沙盘组件 —— 展示参战者位置与移动，支持三种大小预设
import { useState, useEffect, useMemo, useRef } from 'react';
import { Grid3x3, Eraser, Trash2, ZoomIn, ZoomOut, Undo2, X, Swords, BookOpen, MoreHorizontal, Package, Pencil, PenTool, ArrowUp, ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import battlegroundStore from '@/data/battlegroundStore';
import { buildFireLightMap, getEffectiveTierAt, getLightTierAt } from '@/data/visionRules';
import { GRID_PRESETS, ZONE_PRESETS, LIGHT_OVERLAY } from '@/types/battleground';
import type { Battleground as BG, GridSize, ItemToken, BattlegroundZone, ZoneType } from '@/types/battleground';
import type { Combatant, CombatRecord, EquipmentChanges, CombatantSenses } from '@/types/combat';
import type { Character, Equipment, Feature } from '@/types/character';
import CombatantInfoPanel from './CombatantInfoPanel';

interface Props {
  sessionId: string;
  combatants: Combatant[];
  // 战斗按钮触发：交由 main（CombatSession）处理攻击检定弹窗
  onRequestAttack?: (attacker: Combatant, target: Combatant) => void;
  // 法术按钮触发：交由 main（CombatSession）处理法术施放弹窗
  onRequestSpell?: (caster: Combatant, target: Combatant) => void;
  /** 拾起掉落物品：交由 main 处理（体型/智力检查 + 加入背包 + 移除 token） */
  onPickupItem?: (itemToken: ItemToken, picker: Combatant) => void;
  /** 放映模式：禁用所有沙盘操作（移动、放置、删除、橡皮） */
  readOnly?: boolean;
  /**
   * 棋子锁定（如放映暂停）：禁止一切棋子操作（选中/移动/拖拽/拾取/删除），
   * 但棋盘本身（平移缩放、橡皮涂改边界/区域）与棋子信息面板（双击）仍可用，
   * 便于暂停期间改手持/状态等不影响先攻表的操作。
   */
  tokensLocked?: boolean;
  /** 当前回合角色 ID（放映模式高亮） */
  activeTurnCombatantId?: string | null;
  /**
   * 放映模式下：仅该角色可以操作沙盘（移动/选中/攻击），
   * 其他角色不可操作。未指定时所有角色都可操作。
   * 单独传递以区别于 readOnly（readOnly 仍可控制全局锁定）。
   */
  playbackOnlyMovableId?: string | null;
  /** 战斗背包（外部传入，key 为 combatantId）—— 信息面板 / 手持选择等将优先读取它 */
  combatInventories?: Record<string, Equipment[]>;
  /** 从战斗背包删除物品（通过变更信息漏斗） */
  onRemoveItem?: (combatantId: string, item: Equipment) => void;
  /** 各参战者的装备变更信息（漏斗），key 为 combatantId */
  equipmentChangesMap?: Record<string, EquipmentChanges>;
  /** 直接更新某参战者的变更信息（变更信息编辑弹窗用） */
  onUpdateChanges?: (combatantId: string, changes: EquipmentChanges) => void;
  /** 双击棋子信息面板：协助动作（交由 main 打开协助弹窗） */
  onPanelHelpClick?: (combatant: Combatant) => void;
  /** 双击棋子信息面板：攻击动作（交由 main 打开攻击检定弹窗） */
  onPanelAttackClick?: (combatant: Combatant) => void;
  /** 双击棋子信息面板：施法动作（交由 main 打开施法弹窗） */
  onPanelCastClick?: (combatant: Combatant) => void;
  /** 双击棋子信息面板：疾走动作（交由 main 结算移动力） */
  onPanelDashClick?: (combatant: Combatant) => void;
  onPanelDodgeClick?: (combatant: Combatant) => void;
  /** 双击棋子信息面板：撤离动作（交由 main 挂 disengaging 状态） */
  onPanelDisengageClick?: (combatant: Combatant) => void;
  onPanelHideClick?: (combatant: Combatant) => void;
  /** 双击棋子信息面板：搜索动作（交由 main 录入察觉 d20 并结算 hidden 对抗） */
  onPanelSearchClick?: (combatant: Combatant) => void;
  /** 双击棋子信息面板：强制位移按钮（交由 main 打开 ForcedMoveDialog） */
  onPanelForcedMoveClick?: (combatant: Combatant) => void;
  /** 双击棋子信息面板：主动技能按钮（交由 main 走 handleFeatureUse 扣池扣动作链路；漏传则面板降级为提示） */
  onPanelFeatureClick?: (combatant: Combatant, feature: Feature, poolInfo: { poolKey: string | null; available: number | null; max: number | null; cost: number }) => void;
  /** 多重攻击序列进行中的队列状态（key 为 combatantId；信息面板据此显示进度 chip 与结束序列） */
  multiattackProgress?: Record<string, { queue: string[]; pos: number; actionConsumed?: boolean }>;
  /** 双击棋子信息面板：开启多重攻击序列（交由 main 展开配方队列并入第一击） */
  onPanelMultiattackStart?: (combatant: Combatant) => void;
  /** 双击棋子信息面板：多重攻击序列中途放弃剩余击 */
  onPanelMultiattackEnd?: (combatantId: string) => void;
  /** 双击棋子信息面板：试验场标记（仪表盘 tab / 状态附加面板 / 法术全库的开关） */
  isProvingGround?: boolean;
  /** 双击棋子信息面板：试验场记录引用（ProvingDashboard 数据源） */
  provingRecord?: CombatRecord | null;
  /** 战斗模式：'simulation' 模拟模式（无回合，动作无限），'playback' 放映模式（有回合，动作有限） */
  mode?: 'simulation' | 'playback';
  /** 是否处于有效放映回合（放映中且未暂停）；移动消耗判定依赖此值 */
  playbackActive?: boolean;
  /** 各参战者当前可用动作数，key 为 combatantId（仅放映模式使用） */
  actionsMap?: Record<string, number>;
  /** 各参战者剩余移动力（尺），key 为 combatantId；沙盘展示范围 / 合法性校验均以它为准 */
  remainingMovementMap?: Record<string, number>;
  /** 父层移动限制（如恐惧不能自愿靠近恐惧源）；返回原因字符串时阻止移动 */
  validateMove?: (combatantId: string, to: { col: number; row: number }) => string | null;
  /** 某次移动实际生效后：要求父层扣掉 movementUsed（放映中按 D&D 5e 扣减，模拟/暂停不扣）。
   *  返回 true 表示允许本次移动，false 表示移动力不足要拒绝。 */
  onConsumeMovement?: (combatantId: string, feet: number) => boolean;
  /** 撤回上一次移动时：把对应距离还给参战者 movementUsed。距离根据本组件内部栈读取。 */
  onRefundMovement?: (combatantId: string, feet: number) => void;
  /** 选中参战者变更（沙盘单击棋子触发）—— 父层用它同步左上角 HUD */
  onSelectionChange?: (combatantId: string | null) => void;
  /** 棋子移动到新格子后触发（父层结算地形区域「进入区域」伤害） */
  onTokenMoved?: (combatantId: string, pos: { col: number; row: number }, from?: { col: number; row: number }) => void;
  /**
   * 投影模式（玩家端观战）：沙盘数据由外部只读快照提供，本组件不读写 battlegroundStore，
   * 破坏性操作（橡皮/撤回/清空/放置/删除/回收）全部关闭，移动只通过 onRequestMoveToken 上报。
   * 传 undefined = DM 端常规模式（行为不变）。
   */
  bgData?: BG | null;
  /** 投影模式下：请求把某参战者移动到目标格（宿主转成 move op；不传则不可移动） */
  onRequestMoveToken?: (combatantId: string, to: { col: number; row: number }) => void;
  /** 投影模式下：棋盘坐标系内的覆盖层（动画特效），cell 为当前格子像素尺寸 */
  projectionOverlay?: (cellSize: number) => React.ReactNode;
  /** 投影模式下：参战者对应的角色卡（本地 store 无卡时供信息面板读取） */
  panelCharacters?: Record<string, Character | null>;
  /** 投影模式下：参战者法术位只读视图（key 为 combatantId） */
  panelSpellSlots?: Record<string, { level: number; label: string; used: number; max: number }[]>;
  /**
   * 投影模式下：观看者感官（玩家端按自己角色的黑暗视觉等降档渲染光照外观）。
   * 不传 = DM 端原始光照（DM 看到真实明暗）。
   */
  viewerSenses?: CombatantSenses | null;
  /** 投影模式下：信息面板的手持变更请求（宿主转成 ready-item op） */
  onRequestHandChange?: (combatantId: string, side: 'left' | 'right', item: Equipment | null) => void;
  /** 投影模式下：信息面板的手持状态变更（宿主转成 hand-state op） */
  onRequestHandState?: (combatantId: string, side: 'left' | 'right', state: 'ready' | 'action' | 'unavailable') => void;
  /** 投影模式下：信息面板主动停止专注（宿主转成 stop-concentration op） */
  onRequestStopConcentration?: (combatantId: string) => void;
}

// 8 方向 BFS：从 from 出发、绕开边界墙（paintedCells），返回到各格的步数（含起点 0）。
// 8 方向等权 = 无墙时步数等于切比雪夫距离，保持原有距离口径。
function bfsStepMap(
  from: { col: number; row: number },
  cols: number,
  rows: number,
  blocked: Set<string>,
  maxSteps: number,
): Map<string, number> {
  const key = (c: number, r: number) => `${c},${r}`;
  const startKey = key(from.col, from.row);
  const dist = new Map<string, number>([[startKey, 0]]);
  const queue: Array<{ col: number; row: number; d: number }> = [{ col: from.col, row: from.row, d: 0 }];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur.d >= maxSteps) continue;
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (dc === 0 && dr === 0) continue;
        const nc = cur.col + dc;
        const nr = cur.row + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nk = key(nc, nr);
        if (dist.has(nk) || blocked.has(nk)) continue;
        const nd = cur.d + 1;
        dist.set(nk, nd);
        queue.push({ col: nc, row: nr, d: nd });
      }
    }
  }
  return dist;
}

// 只读期棋子悬浮信息：PC 显示生命值，怪物只显示名称
function tokenInspectLabel(c: Combatant): string {
  if (!c.isPc) return c.name;
  const hp = `HP ${c.currentHp ?? 0}/${c.maxHp ?? 0}${c.tempHp ? ` +${c.tempHp}` : ''}`;
  return `${c.name}（${hp}）`;
}

export default function Battleground({ sessionId, combatants, onRequestAttack, onRequestSpell, onPickupItem, readOnly = false, tokensLocked = false, activeTurnCombatantId = null, playbackOnlyMovableId = null, combatInventories, onRemoveItem, equipmentChangesMap, onUpdateChanges, mode = 'simulation', playbackActive = false, actionsMap = {}, remainingMovementMap = {}, validateMove, onConsumeMovement, onRefundMovement, onSelectionChange, onPanelHelpClick, onPanelAttackClick, onPanelCastClick, onPanelDashClick, onPanelDodgeClick, onPanelDisengageClick, onPanelHideClick, onPanelSearchClick, onPanelForcedMoveClick, onPanelFeatureClick, multiattackProgress, onPanelMultiattackStart, onPanelMultiattackEnd, isProvingGround = false, provingRecord = null, onTokenMoved, bgData, onRequestMoveToken, projectionOverlay, panelCharacters, panelSpellSlots, viewerSenses = null, onRequestHandChange, onRequestHandState, onRequestStopConcentration }: Props) {
  const navigate = useNavigate();
  // 投影模式：数据来自外部快照，禁止一切写库操作
  const projectionMode = bgData !== undefined;
  // 只读/暂停时允许查看棋子情报（玩家端非自身回合）
  const inspectEnabled = projectionMode && (readOnly || tokensLocked);
  const [storeBg, setStoreBg] = useState<BG | null>(null);
  const bg = bgData !== undefined ? bgData : storeBg;
  const [selectedCombatantId, setSelectedCombatantId] = useState<string | null>(null);
  // 棋子锁定时清除已选中，避免残留选中态继续触发移动/动作面板
  useEffect(() => {
    if (tokensLocked) setSelectedCombatantId(null);
  }, [tokensLocked]);
  // 恢复可操作后关闭只读情报卡，避免下次进入只读时残留
  useEffect(() => {
    if (!inspectEnabled) {
      setHoverInspectId(null);
      setPinnedInspectId(null);
    }
  }, [inspectEnabled]);
  // 同步选中状态到父层
  useEffect(() => {
    onSelectionChange?.(selectedCombatantId);
  }, [selectedCombatantId, onSelectionChange]);
  // 记录每次成功 placeToken 的位移距离（与 sandbox moveHistory 对齐，最多 5 条），用于撤回时 onRefundMovement 回退
  const lastMoveDistanceStack = useRef<Array<{ combatantId: string; feet: number }>>([]);
  const [eraserMode, setEraserMode] = useState(false);
  // 双击弹窗
  const [doubleClickedCombatant, setDoubleClickedCombatant] = useState<Combatant | null>(null);
  // 只读期棋子情报：悬停临时查看 + 点按固定查看
  const [hoverInspectId, setHoverInspectId] = useState<string | null>(null);
  const [pinnedInspectId, setPinnedInspectId] = useState<string | null>(null);
  // 缩放与平移状态
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });

  // 长按拖拽锁定状态
  const [dragLock, setDragLock] = useState<{
    sourceId: string;          // 发起长按的棋子
    pointerX: number;          // 当前指针屏幕坐标
    pointerY: number;
    hoveredTargetId: string | null;   // 当前接触的目标棋子
    hoveredItemTokenId: string | null; // 当前接触的掉落物品 token
    hoveredEllipsisCell: string | null; // 当前接触的多实体格 "..."（"col,row"）
  } | null>(null);
  // 锁定选中状态（长按拖拽松手后选中）
  const [lockedTargetId, setLockedTargetId] = useState<string | null>(null);
  // 锁定选中时记录发起者（攻击者），用于战斗按钮
  const [lockedSourceId, setLockedSourceId] = useState<string | null>(null);

  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const dragLockRef = useRef<typeof dragLock>(null);
  dragLockRef.current = dragLock;
  // 拖拽圆框位置用 ref + 直接 DOM 更新，避免每帧 setState 导致卡顿
  const dragCircleRef = useRef<HTMLDivElement | null>(null);

  const touchState = useRef<{
    pointers: Map<number, { x: number; y: number }>;
    startPoints: Map<number, { x: number; y: number }>;
    startTranslate: { x: number; y: number };
    startScale: number;
    startDist: number;
    // 双指按下时的中点（屏幕坐标）和对应的容器内坐标，
    // 用于以双指中心为锚点缩放（而非默认的左上角）
    startMidScreen: { x: number; y: number };
    moved: boolean;
  }>({
    pointers: new Map(),
    startPoints: new Map(),
    startTranslate: { x: 0, y: 0 },
    startScale: 1,
    startDist: 0,
    startMidScreen: { x: 0, y: 0 },
    moved: false,
  });
  const gridWrapRef = useRef<HTMLDivElement | null>(null);
  // 同步最新 translate/scale 到 ref，避免 pointerup 闭包拿到陈旧的 state
  // （双指→单指切换时若用旧 startTranslate，会导致剩余手指突然跳变）
  const latestTranslate = useRef(translate);
  latestTranslate.current = translate;
  const PAN_MARGIN = 150;
  const updateTranslate = (next: { x: number; y: number }) => {
    const rect = gridWrapRef.current?.getBoundingClientRect();
    if (!rect || !bg) {
      latestTranslate.current = next;
      setTranslate(next);
      return;
    }
    const gridW = preset.cols * cellSize * scale;
    const gridH = preset.rows * cellSize * scale;
    const containerW = rect.width;
    const containerH = rect.height;

    let minX: number, maxX: number;
    if (gridW > containerW) {
      minX = containerW - gridW - PAN_MARGIN;
      maxX = PAN_MARGIN;
    } else {
      minX = -PAN_MARGIN;
      maxX = containerW - gridW + PAN_MARGIN;
    }

    let minY: number, maxY: number;
    if (gridH > containerH) {
      minY = containerH - gridH - PAN_MARGIN;
      maxY = PAN_MARGIN;
    } else {
      minY = -PAN_MARGIN;
      maxY = containerH - gridH + PAN_MARGIN;
    }

    const clamped = {
      x: Math.max(minX, Math.min(maxX, next.x)),
      y: Math.max(minY, Math.min(maxY, next.y)),
    };
    latestTranslate.current = clamped;
    setTranslate(clamped);
  };

  useEffect(() => {
    if (bgData !== undefined) return;
    setStoreBg(battlegroundStore.getOrCreate(sessionId));
    const unsub = battlegroundStore.subscribe(() => {
      setStoreBg(battlegroundStore.get(sessionId));
    });
    return unsub;
  }, [sessionId, bgData === undefined]);

  // 参战者地图，便于查名称/PC标记
  const combatantMap = useMemo(() => {
    const m = new Map<string, Combatant>();
    combatants.forEach((c) => m.set(c.id, c));
    return m;
  }, [combatants]);

  // 棋子坐标索引：combatantId -> token
  const tokenMap = useMemo(() => {
    const m = new Map<string, { col: number; row: number }>();
    bg?.tokens.forEach((t) => m.set(t.combatantId, { col: t.col, row: t.row }));
    return m;
  }, [bg?.tokens]);

  // 格子 -> 棋子 反向索引
  const cellToken = useMemo(() => {
    const m = new Map<string, string>(); // "col,row" -> combatantId
    bg?.tokens.forEach((t) => m.set(`${t.col},${t.row}`, t.combatantId));
    return m;
  }, [bg?.tokens]);

  const inspectCombatant = useMemo(() => {
    const id = hoverInspectId ?? pinnedInspectId;
    return id ? combatantMap.get(id) ?? null : null;
  }, [hoverInspectId, pinnedInspectId, combatantMap]);

  const paintedSet = useMemo(() => {
    return new Set(bg?.paintedCells || []);
  }, [bg?.paintedCells]);

  // 光照/地域索引与着火照明：光照档位统一由 visionRules 解析
  // 全图环境档位 + 着火照明由 getLightTierAt 统一解析（见 visionRules），这里只预计算火焰照明表
  const fireLightMap = useMemo(() => buildFireLightMap(bg?.zones), [bg?.zones]);

  // 地形区域索引："col,row" -> 区域列表（支持同一格多个区域叠加）
  // 全量版供擦除/伤害结算等数据操作使用；显示版按激活图层过滤
  const zoneCellMap = useMemo(() => {
    const m = new Map<string, BattlegroundZone[]>();
    (bg?.zones ?? []).forEach((z) => {
      z.cells.forEach((key) => {
        const arr = m.get(key) || [];
        arr.push(z);
        m.set(key, arr);
      });
    });
    return m;
  }, [bg?.zones]);

  // 图层切换：'all' = 全部地形涂色（默认，火焰/毒云等创建后立即可见）；
  // 'none' = 隐藏全部地形涂色；某类型 = 只看该类型。边界墙 paintedCells 常显，不受图层影响。
  const [activeLayer, setActiveLayer] = useState<ZoneType | 'all' | 'none'>('all');
  const displayedZoneCellMap = useMemo(() => {
    const m = new Map<string, BattlegroundZone[]>();
    if (activeLayer === 'none') return m;
    (bg?.zones ?? []).forEach((z) => {
      if (activeLayer !== 'all' && z.type !== activeLayer) return;
      z.cells.forEach((key) => {
        const arr = m.get(key) || [];
        arr.push(z);
        m.set(key, arr);
      });
    });
    return m;
  }, [bg?.zones, activeLayer]);
  // 出现过的区域类型（图层按钮只列实际存在的类型）
  const presentZoneTypes = useMemo(() => {
    const set: ZoneType[] = [];
    (bg?.zones ?? []).forEach((z) => {
      if (!set.includes(z.type)) set.push(z.type);
    });
    return set;
  }, [bg?.zones]);

  // 边界墙（涂白格）：任何模式下都不可放置/穿越棋子
  const isCellBlocked = (col: number, row: number): boolean => {
    return paintedSet.has(`${col},${row}`);
  };

  // 格子 -> 掉落物品 token 列表 反向索引
  const cellItemTokens = useMemo(() => {
    const m = new Map<string, ItemToken[]>(); // "col,row" -> ItemToken[]
    (bg?.itemTokens || []).forEach((t) => {
      const key = `${t.col},${t.row}`;
      const arr = m.get(key) || [];
      arr.push(t);
      m.set(key, arr);
    });
    return m;
  }, [bg?.itemTokens]);

  // 锁定的物品 token id（光圈选中物品时）
  const [lockedItemTokenId, setLockedItemTokenId] = useState<string | null>(null);

  // 白圈悬浮"..."格时展开的掉落物对话框。
  // 仅由白圈（拖拽长按）触发；只展示掉落物词条，不含同格角色。
  // 悬浮词条时生成第二白圈框选该词条，松手即选中该掉落物。
  const dropDialogCell = dragLock?.hoveredEllipsisCell ?? null;
  // 对话框内掉落物词条的 DOM ref（用于白圈接触检测）
  const dialogItemRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const setDialogItemRef = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) dialogItemRefs.current.set(id, el);
    else dialogItemRefs.current.delete(id);
  };
  // 掉落物对话框容器 ref（用于白圈"保持展开"区域检测）
  const dropDialogRef = useRef<HTMLDivElement | null>(null);

  // 选中棋子的剩余移动力（用于悬浮标签 / 移动范围覆盖）
  // 注意：这里不再限制在固有速度内，因为疾走会增加 dashExtraMovement，
  // 总可用移动力 = battleSpeed + dashExtraMovement，应该完整显示
  const selectedRemainingMovement = useMemo(() => {
    if (!selectedCombatantId) return null;
    const remaining = remainingMovementMap?.[selectedCombatantId];
    return typeof remaining === 'number' ? Math.max(0, remaining) : null;
  }, [selectedCombatantId, remainingMovementMap]);

  // 选中棋子的最大移动范围（沿可通行格 BFS，边界墙不可穿越；5尺/格）
  const moveRangeSet = useMemo(() => {
    if (!bg || !selectedCombatantId || tokensLocked) return new Set<string>();
    const token = tokenMap.get(selectedCombatantId);
    const combatant = combatantMap.get(selectedCombatantId);
    if (!token || !combatant) return new Set<string>();
    const remaining = selectedRemainingMovement ?? combatant.speed ?? 0;
    const range = Math.floor(remaining / 5);
    if (range <= 0) return new Set<string>();
    const preset = GRID_PRESETS[bg.size];
    const dist = bfsStepMap(token, preset.cols, preset.rows, paintedSet, range);
    const set = new Set<string>();
    dist.forEach((d, k) => {
      if (d > 0) set.add(k);
    });
    return set;
  }, [selectedCombatantId, tokenMap, combatantMap, bg?.size, bg?.paintedCells, selectedRemainingMovement, paintedSet, tokensLocked]);

  if (!bg) return null;

  const preset = GRID_PRESETS[bg.size];

  const handleSizeChange = (size: GridSize) => {
    if (projectionMode) return;
    battlegroundStore.setSize(sessionId, size);
  };

  const handleClear = () => {
    if (projectionMode) return;
    if (confirm('确定清空所有棋子吗？')) battlegroundStore.clearTokens(sessionId);
  };

  // —— 手势处理：单指拖拽平移、双指捏合缩放 ——
  const getDistance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);

  const handlePointerDown = (e: React.PointerEvent) => {
    const ts = touchState.current;
    const pt = { x: e.clientX, y: e.clientY };
    ts.pointers.set(e.pointerId, pt);
    ts.startPoints.set(e.pointerId, pt);
    ts.moved = false;
    if (ts.pointers.size === 1) {
      ts.startTranslate = { ...translate };
    }
    if (ts.pointers.size === 2) {
      const pts = Array.from(ts.pointers.values());
      ts.startDist = getDistance(pts[0], pts[1]);
      ts.startScale = scale;
      // 记录双指中点（屏幕坐标），作为缩放锚点
      ts.startMidScreen = {
        x: (pts[0].x + pts[1].x) / 2,
        y: (pts[0].y + pts[1].y) / 2,
      };
    }
    // 指针捕获改为惰性（见 handlePointerMove 顶部）：此处立即捕获会把 pointerup 重定向到容器，
    // 浏览器据此把 click 派发到容器而非被点的格子，桌面端"点击选中/放置"整条路径失效。
    // 进入拖拽锁定模式时禁止网格平移
    if (dragLockRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const ts = touchState.current;
    if (!ts.pointers.has(e.pointerId)) return;
    ts.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 惰性指针捕获：静止点击不捕获，让 click 事件正常落在被点的格子/棋子上；
    // 一旦开始真实拖拽（白圈拖拽，或位移超过移动阈值）才捕获，
    // 保证拖拽过程中指针移出容器仍能收到 move/up。
    // 阈值取 4px（与下方单指平移的 moved 判定一致）：超过即视为拖拽，此后 click 本就该被抑制。
    const wrap = e.currentTarget as HTMLElement;
    if (wrap.setPointerCapture && !wrap.hasPointerCapture(e.pointerId)) {
      const startPt = ts.startPoints.get(e.pointerId);
      if (
        dragLockRef.current ||
        (startPt && (Math.abs(e.clientX - startPt.x) > 4 || Math.abs(e.clientY - startPt.y) > 4))
      ) {
        wrap.setPointerCapture(e.pointerId);
      }
    }

    // 拖拽锁定模式：直接操作 DOM 更新圆框位置，避免每帧 setState
    if (dragLockRef.current) {
      e.preventDefault();
      const px = e.clientX;
      const py = e.clientY;

      // 直接更新圆框 DOM 位置（流畅，无 React 重渲染）
      if (dragCircleRef.current) {
        const rect = gridWrapRef.current?.getBoundingClientRect();
        if (rect) {
          const size = cellSize * scale * 2;
          dragCircleRef.current.style.left = `${px - rect.left - size / 2}px`;
          dragCircleRef.current.style.top = `${py - rect.top - size / 2}px`;
        }
      }

      // 检测接触的实体（仅在必要时 setState）
      let hoveredId: string | null = null;
      let hoveredItemId: string | null = null;
      let hoveredEllipsisCell: string | null = null;
      const gridEl = gridWrapRef.current;
      if (gridEl) {
        const rect = gridEl.getBoundingClientRect();
        // 识别半径与白圈本身一样大（2 倍棋子尺寸的一半）
        const detectRadius = cellSize * scale;
        // 对话框保持区域：白圈当前在对话框内时，保持该对话框展开（避免移到词条上就闪退）
        const currentDialogCell = dragLockRef.current.hoveredEllipsisCell;
        if (currentDialogCell) {
          const dialogEl = dropDialogRef.current;
          if (dialogEl) {
            const dr = dialogEl.getBoundingClientRect();
            if (
              px >= dr.left - 12 && px <= dr.right + 12 &&
              py >= dr.top - 12 && py <= dr.bottom + 12
            ) {
              hoveredEllipsisCell = currentDialogCell;
            }
          }
        }
        // 根据发起者类型决定检测顺序
        const fromItem = !dragLockRef.current.sourceId; // sourceId 为空表示从物品发起
        if (fromItem) {
          // 从物品发起：优先检测角色棋子
          for (const token of bg.tokens) {
            const cellX = rect.left + translate.x + (token.col + 0.5) * cellSize * scale;
            const cellY = rect.top + translate.y + (token.row + 0.5) * cellSize * scale;
            const dist = Math.hypot(px - cellX, py - cellY);
            if (dist < detectRadius) {
              hoveredId = token.combatantId;
              break;
            }
          }
          // 若未接触角色，则检测其他物品
          if (!hoveredId) {
            for (const itemToken of bg.itemTokens || []) {
              if (itemToken.id === dragLockRef.current.hoveredItemTokenId) continue; // 跳过自身
              const cellX = rect.left + translate.x + (itemToken.col + 0.5) * cellSize * scale;
              const cellY = rect.top + translate.y + (itemToken.row + 0.5) * cellSize * scale;
              const dist = Math.hypot(px - cellX, py - cellY);
              if (dist < detectRadius) {
                hoveredItemId = itemToken.id;
                break;
              }
            }
          }
        } else {
          // 从角色发起：优先检测多实体格的 "..."（白圈悬浮时展开掉落物对话框）
          for (const token of bg.tokens) {
            if (token.combatantId === dragLockRef.current.sourceId) continue;
            const key = `${token.col},${token.row}`;
            // 仅多实体格（角色 + 掉落物 或 多角色共存）有 "..." 指示
            const combatantsHere = 1;
            const itemsHere = cellItemTokens.get(key)?.length || 0;
            const multiHere = combatantsHere + itemsHere > 1;
            if (!multiHere) continue;
            const cellX = rect.left + translate.x + (token.col + 0.5) * cellSize * scale;
            const cellY = rect.top + translate.y + (token.row + 0.5) * cellSize * scale;
            // "..." 在单元格右上角外侧，检测圆心偏向右上角
            const ex = cellX + cellSize * scale * 0.35;
            const ey = cellY - cellSize * scale * 0.35;
            const dist = Math.hypot(px - ex, py - ey);
            if (dist < detectRadius * 0.8) {
              hoveredEllipsisCell = key;
              break;
            }
          }
          // 若未接触 "..."，则检测角色棋子
          if (!hoveredEllipsisCell) {
            for (const token of bg.tokens) {
              if (token.combatantId === dragLockRef.current.sourceId) continue;
              const cellX = rect.left + translate.x + (token.col + 0.5) * cellSize * scale;
              const cellY = rect.top + translate.y + (token.row + 0.5) * cellSize * scale;
              const dist = Math.hypot(px - cellX, py - cellY);
              if (dist < detectRadius) {
                hoveredId = token.combatantId;
                break;
              }
            }
          }
          // 若未接触角色，则检测掉落物品
          if (!hoveredId && !hoveredEllipsisCell) {
            for (const itemToken of bg.itemTokens || []) {
              const cellX = rect.left + translate.x + (itemToken.col + 0.5) * cellSize * scale;
              const cellY = rect.top + translate.y + (itemToken.row + 0.5) * cellSize * scale;
              const dist = Math.hypot(px - cellX, py - cellY);
              if (dist < detectRadius) {
                hoveredItemId = itemToken.id;
                break;
              }
            }
          }
        }
      }
      // 白圈接触 "..." 时展开掉落物对话框，且词条接触检测优先于普通实体
      if (hoveredEllipsisCell) {
        // 检测对话框内掉落物词条（在对话框展开时）
        const dialogItems = cellItemTokens.get(hoveredEllipsisCell) || [];
        if (dialogItems.length > 0) {
          let hoveredDialogItemId: string | null = null;
          for (const itemToken of dialogItems) {
            const el = dialogItemRefs.current.get(itemToken.id);
            if (!el) continue;
            const r = el.getBoundingClientRect();
            // 词条中心
            const itemCx = r.left + r.width / 2;
            const itemCy = r.top + r.height / 2;
            const dist = Math.hypot(px - itemCx, py - itemCy);
            // 词条较小，用更小的半径（词条半高）进行检测
            if (dist < Math.max(12, Math.min(r.width, r.height) * 0.6)) {
              hoveredDialogItemId = itemToken.id;
              break;
            }
          }
          if (hoveredDialogItemId) {
            hoveredItemId = hoveredDialogItemId;
            hoveredId = null;
          }
        }
      }
      // 仅当 hovered 对象变化时才 setState，避免每帧重渲染
      if (
        hoveredId !== dragLockRef.current.hoveredTargetId ||
        hoveredItemId !== dragLockRef.current.hoveredItemTokenId ||
        hoveredEllipsisCell !== dragLockRef.current.hoveredEllipsisCell
      ) {
        // 切换半选中对象时震动
        if ((hoveredId || hoveredItemId || hoveredEllipsisCell) && navigator.vibrate) navigator.vibrate(10);
        setDragLock(prev => prev ? {
          ...prev,
          hoveredTargetId: hoveredId,
          hoveredItemTokenId: hoveredItemId,
          hoveredEllipsisCell: hoveredEllipsisCell,
        } : null);
      }
      ts.moved = true;
      return;
    }

    // 长按等待中：移动超过阈值则取消长按，继续执行平移
    if (longPressTimer.current && longPressStartRef.current) {
      const dx = e.clientX - longPressStartRef.current.x;
      const dy = e.clientY - longPressStartRef.current.y;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
        clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
        // 重置平移起始点，从当前位置开始平移
        ts.startPoints.set(e.pointerId, { x: e.clientX, y: e.clientY });
        ts.startTranslate = { ...translate };
      } else {
        return; // 未超过阈值，不触发任何操作
      }
    }

    if (ts.pointers.size === 1) {
      // 单指平移：用按下时记录的起始位置做参照
      const start = ts.startPoints.get(e.pointerId);
      if (!start) return;
      const deltaX = e.clientX - start.x;
      const deltaY = e.clientY - start.y;
      if (Math.abs(deltaX) > 4 || Math.abs(deltaY) > 4) ts.moved = true;
      updateTranslate({
        x: ts.startTranslate.x + deltaX,
        y: ts.startTranslate.y + deltaY,
      });
    }
    if (ts.pointers.size === 2) {
      // 双指缩放：以实时双指中点为锚点（而非默认的左上角），
      // 这样滑动两指时，"指头下面的那块地图"始终在指头下面。
      ts.moved = true;
      const pts = Array.from(ts.pointers.values());
      const dist = getDistance(pts[0], pts[1]);
      if (ts.startDist > 0) {
        const newScale = Math.max(0.5, Math.min(3, ts.startScale * (dist / ts.startDist)));
        // 实时双指中点（屏幕坐标）相对于容器左上角的偏移
        const rect = gridWrapRef.current?.getBoundingClientRect();
        if (rect) {
          // 用按下时的中点做锚点参照，确保缩放手势中锚点不抖动：
          //   按下时锚点屏幕位置 = rect.left + startTranslate + startScale * startMidOffset
          //   令 newTranslate 使按下时的锚点屏幕位置 = rect.left + newTranslate + newScale * startMidOffset
          //   → newTranslate = startTranslate + (startScale - newScale) * startMidOffset
          // 同时叠加按下后双指中点的移动量（startMid → 当前 mid），实现"跟着指头走"
          const startMidX = ts.startMidScreen.x - rect.left;
          const startMidY = ts.startMidScreen.y - rect.top;
          const curMidX = ((pts[0].x + pts[1].x) / 2) - rect.left;
          const curMidY = ((pts[0].y + pts[1].y) / 2) - rect.top;
          const midDeltaX = curMidX - startMidX;
          const midDeltaY = curMidY - startMidY;
          const ratio = ts.startScale - newScale;
          updateTranslate({
            x: ts.startTranslate.x + ratio * startMidX + midDeltaX,
            y: ts.startTranslate.y + ratio * startMidY + midDeltaY,
          });
        }
        setScale(newScale);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    // 清除长按计时器
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    // 拖拽锁定模式松手：确定目标
    if (dragLockRef.current) {
      const source = dragLockRef.current.sourceId;
      const target = dragLockRef.current.hoveredTargetId;
      const hoveredItem = dragLockRef.current.hoveredItemTokenId;
      const hoveredEllipsis = dragLockRef.current.hoveredEllipsisCell;
      const fromItem = !source; // 从物品发起
      // 标记本次长按是否"落空"（没锁定到任何目标）
      // 落空时需重置 moved，否则后续 click 会被 handleCellClick 的 moved 检查吞掉，
      // 导致多实体格"长按超时 → 点击无法选中棋子移动"的问题。
      let dragLockMissed = false;

      if (hoveredEllipsis) {
        // 白圈悬浮 "..."（多实体格）：
        // - 若悬浮了对话框内的掉落物词条 → 选中该掉落物，弹出拾起按钮
        // - 否则视为落空（白圈仅是"路过"该格，不锁定任何实体）
        if (hoveredItem) {
          setLockedItemTokenId(hoveredItem);
          setLockedTargetId(null);
          setLockedSourceId(source || null); // 保留发起者作为拾取者
        } else {
          dragLockMissed = true;
        }
      } else if (fromItem) {
        // 从物品发起的白圈：
        // - 若 hover 到角色：锁定角色（但无攻击者 sourceId）
        // - 若未 hover：锁定物品自己（用于拾起）
        if (target) {
          setLockedTargetId(target);
          setLockedSourceId(null); // 无攻击者
          setLockedItemTokenId(null);
        } else if (hoveredItem) {
          // 锁定物品自己
          setLockedItemTokenId(dragLockRef.current.hoveredItemTokenId);
          setLockedTargetId(null);
          setLockedSourceId(null);
        } else {
          dragLockMissed = true;
        }
      } else {
        // 从角色发起的白圈（原逻辑）
        if (target) {
          setLockedTargetId(target);
          setLockedSourceId(source);
          setLockedItemTokenId(null);
        } else if (hoveredItem) {
          // 选中掉落物：锁定物品 token，保留发起者作为拾取者
          setLockedItemTokenId(hoveredItem);
          setLockedTargetId(null);
          setLockedSourceId(source); // 关键：保留发起者 ID，用于拾取时确定 picker
        } else {
          dragLockMissed = true;
        }
      }
      setDragLock(null);
      dragLockRef.current = null;
      const ts = touchState.current;
      ts.pointers.delete(e.pointerId);
      ts.startPoints.delete(e.pointerId);
      // 成功落子：标记 moved，抑制拖拽后浏览器补发的 click
      //（无捕获时该 click 会正常落在格子上，若不抑制会把刚拖完的棋子再选中/移动一次）；
      // 长按落空：重置 moved，让随后的 click 能正常进入 handleCellClick 选中棋子
      ts.moved = !dragLockMissed;
      return;
    }
    const ts = touchState.current;
    ts.pointers.delete(e.pointerId);
    ts.startPoints.delete(e.pointerId);
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    // 双指 → 单指切换的关键修复：
    //   双指捏合过程中 ts.startTranslate / ts.startPoints 一直停留在"双指按下瞬间"的值，
    //   若不重置，松开一指后剩余手指继续移动会按"按下时的旧起点"计算 delta，
    //   导致画面突然跳变（动作越快、单指位移越大，跳变越明显）。
    //   修复：把剩余那根手指的 startPoints 重置为"当前"位置，
    //   并把 startTranslate 同步为"当前"实际 translate（通过 ref 取最新值，避免闭包陈旧）。
    if (ts.pointers.size === 1) {
      const remainingId = Array.from(ts.pointers.keys())[0];
      const cur = ts.pointers.get(remainingId);
      if (cur) {
        ts.startPoints.set(remainingId, { x: cur.x, y: cur.y });
        ts.startTranslate = { ...latestTranslate.current };
      }
    }
  };

  // pointer 被取消（pointercancel）：手势作废，仅清理状态，与 handlePointerUp 的区别是绝不落子
  //（桌面端原生拖拽、浏览器手势接管等场景会发出 cancel，此时 hover 目标是残留值，落子会放错位置）
  const handlePointerCancel = (e: React.PointerEvent) => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    setDragLock(null);
    dragLockRef.current = null;
    const ts = touchState.current;
    ts.pointers.delete(e.pointerId);
    ts.startPoints.delete(e.pointerId);
    ts.moved = false;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  /**
   * 移动棋子并通知父层（父层结算地形区域「进入区域」伤害）。
   * 只有真正换了格子才通知：初次放置（无旧坐标）不触发，避免摆放阶段被区域误伤。
   */
  const moveToken = (combatantId: string, col: number, row: number) => {
    const from = tokenMap.get(combatantId);
    // 投影模式：只上报移动意图（转成 ops），不写本地沙盘，位置由 DM 端 delta 回显
    if (onRequestMoveToken) {
      onRequestMoveToken(combatantId, { col, row });
      return;
    }
    battlegroundStore.placeToken(sessionId, { combatantId, col, row });
    if (from && (from.col !== col || from.row !== row)) {
      onTokenMoved?.(combatantId, { col, row }, { col: from.col, row: from.row });
    }
  };

  // 点击格子：只有未发生拖拽时才触发
  const handleCellClick = (col: number, row: number) => {
    if (inspectEnabled) {
      const cid = cellToken.get(`${col},${row}`) ?? null;
      setHoverInspectId(null);
      setPinnedInspectId(prev => (prev === cid ? null : cid));
      return;
    }
    if (readOnly) return;
    if (touchState.current.moved) {
      touchState.current.moved = false;
      return;
    }
    const existingCombatantId = cellToken.get(`${col},${row}`);
    if (eraserMode && !projectionMode) {
      const key = `${col},${row}`;
      if (existingCombatantId && !tokensLocked) {
        battlegroundStore.removeToken(sessionId, existingCombatantId);
      }
      if (paintedSet.has(key)) {
        battlegroundStore.togglePaintedCell(sessionId, key);
      }
      // 地形区域擦除：该格从所属区域的格子集合里移除，区域空了则整块删除
      const zonesHere = zoneCellMap.get(key) ?? [];
      zonesHere.forEach(z => {
        const cells = z.cells.filter(c => c !== key);
        if (cells.length === 0) battlegroundStore.removeZone(sessionId, z.id);
        else battlegroundStore.updateZone(sessionId, z.id, { cells });
      });
      return;
    }
    // 棋子锁定（放映暂停）：棋盘编辑（橡皮）已在上面处理，这里拦截所有棋子操作
    if (tokensLocked) return;
    // 公共：执行移动前的移动力合法性校验 + 消耗回调。返回 true 允许执行 placeToken
    const attemptMove = (moverId: string, from: { col: number; row: number }, to: { col: number; row: number }): boolean => {
      const stepMap = bfsStepMap(from, preset.cols, preset.rows, paintedSet, preset.cols + preset.rows);
      const toKey = `${to.col},${to.row}`;
      const distCells = stepMap.get(toKey);
      if (distCells === undefined) {
        alert('边界墙阻挡了通往该格的路径');
        return false;
      }
      if (distCells <= 0) {
        return true; // 原地不动：允许（当作选中操作）
      }
      const feet = distCells * 5;
      const blocked = validateMove?.(moverId, to);
      if (blocked) {
        alert(blocked);
        return false;
      }
      const combatant = combatantMap.get(moverId);
      const speed = combatant?.speed ?? 0;
      // 剩余移动力不足：禁止（仅当我们确实追踪剩余力时才禁止；未传 remainingMovementMap 则允许）
      if (Object.keys(remainingMovementMap || {}).length > 0 && speed > 0) {
        const remaining = remainingMovementMap?.[moverId] ?? speed;
        if (remaining < feet) {
          alert(`移动力不足：需要 ${feet} 尺，但只剩 ${remaining} 尺`);
          return false;
        }
      }
      const allow = onConsumeMovement ? onConsumeMovement(moverId, feet) : true;
      if (allow) {
        // 记录到撤回栈（最多 5 条）
        lastMoveDistanceStack.current.push({ combatantId: moverId, feet });
        if (lastMoveDistanceStack.current.length > 5) lastMoveDistanceStack.current.shift();
      }
      return allow;
    };
    // 放映模式：检查是否只允许某个角色可操作
    if (playbackOnlyMovableId) {
      // 已选中参战者
      if (selectedCombatantId) {
        // 只有选中的就是允许的角色时，才能移动
        if (selectedCombatantId !== playbackOnlyMovableId) {
          setSelectedCombatantId(null);
          return;
        }
        if (existingCombatantId === selectedCombatantId) {
          setSelectedCombatantId(null);
          return;
        }
        if (existingCombatantId) {
          // 占用其他格子：允许切换选择（只能切换到允许的角色）
          if (existingCombatantId !== playbackOnlyMovableId) {
            return; // 不可选中其他角色
          }
          setSelectedCombatantId(existingCombatantId);
          return;
        }
        // 空格 → 移动到该格（昏迷/死亡角色不能移动）
        const selCombatant = combatantMap.get(selectedCombatantId);
        if (selCombatant?.isUnconscious || selCombatant?.isDead || selCombatant?.isIncapacitated) {
          setSelectedCombatantId(null);
          return;
        }
        const src = tokenMap.get(selectedCombatantId);
        if (isCellBlocked(col, row)) {
          alert('不能将棋子放置在边界格上');
          return;
        }
        if (src && !attemptMove(selectedCombatantId, src, { col, row })) return;
        moveToken(selectedCombatantId, col, row);
        setSelectedCombatantId(null);
        return;
      }
      // 未选中：只能选中允许的角色
      if (existingCombatantId === playbackOnlyMovableId) {
        setSelectedCombatantId(existingCombatantId);
      }
      return;
    }
    // 已选中参战者（非放映模式）
    if (selectedCombatantId) {
      // 昏迷/死亡角色不能移动
      const selCombatant2 = combatantMap.get(selectedCombatantId);
      if (selCombatant2?.isUnconscious || selCombatant2?.isDead || selCombatant2?.isIncapacitated) {
        setSelectedCombatantId(null);
        return;
      }
      if (existingCombatantId === selectedCombatantId) {
        // 点击的就是当前选中的棋子 → 取消选中
        setSelectedCombatantId(null);
        return;
      }
      if (existingCombatantId) {
        // 目标格有其他棋子 → 选中那个棋子（不覆盖）
        setSelectedCombatantId(existingCombatantId);
        return;
      }
      // 目标格为空 → 移动/放置到该格
      if (isCellBlocked(col, row)) {
        alert('不能将棋子放置在边界格上');
        return;
      }
      const src = tokenMap.get(selectedCombatantId);
      if (src && !attemptMove(selectedCombatantId, src, { col, row })) return;
      moveToken(selectedCombatantId, col, row);
      setSelectedCombatantId(null);
      return;
    }
    // 未选中参战者：点击有棋子的格 → 选中该棋子
    if (existingCombatantId) {
      setSelectedCombatantId(existingCombatantId);
    }
  };

  // 缩放按钮
  const handleZoom = (delta: number) => {
    setScale((s) => Math.max(0.5, Math.min(3, s + delta)));
  };
  const handleResetView = () => {
    setScale(1);
    updateTranslate({ x: 0, y: 0 });
  };

  const handleUndo = () => {
    const ok = battlegroundStore.undoMove(sessionId);
    if (ok) {
      const last = lastMoveDistanceStack.current.pop();
      if (last) onRefundMovement?.(last.combatantId, last.feet);
    }
    setSelectedCombatantId(null);
  };

  const undoCount = bg?.moveHistory?.length ?? 0;

  // 未放置的参战者（用于列表选择）
  const unplaced = combatants.filter((c) => !tokenMap.has(c.id));
  // 已放置的参战者（用于回收框展示）
  const placed = combatants.filter((c) => tokenMap.has(c.id));

  // 沙盘操作提示语（按模式优先级显示）
  const modeHint = playbackOnlyMovableId
    ? `放映模式：仅 ${combatantMap.get(playbackOnlyMovableId)?.name ?? '当前角色'} 可操作沙盘`
    : eraserMode
    ? '橡皮模式：点击棋子移除，点击边界格擦除'
    : selectedCombatantId
    ? '点击沙盘上的格子放置选中棋子'
    : '点击沙盘上的棋子选中，点击未放置的参战者后到沙盘放置';

  // 单元格尺寸：根据大小预设调整，保证整体可见
  const cellSize = bg.size === 'small' ? 28 : bg.size === 'medium' ? 22 : 18;

  return (
    <div className="rounded-lg border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light p-3 sm:p-4 space-y-3">
      {/* 标题与工具栏 */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Grid3x3 className="w-5 h-5 text-primary shrink-0" />
          <h2 className="text-base sm:text-lg font-bold dark:text-text-dark light:text-text-light">
            战斗沙盘
          </h2>
          <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0">
            {preset.cols}×{preset.rows}
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* 大小切换（投影模式由 DM 端控制） */}
          {!projectionMode && (
          <div className="flex rounded-lg border dark:border-border-dark light:border-border-light overflow-hidden">
            {(Object.keys(GRID_PRESETS) as GridSize[]).map((s) => (
              <button
                key={s}
                onClick={() => handleSizeChange(s)}
                className={`px-2 py-1 text-xs transition-colors ${
                  bg.size === s
                    ? 'bg-primary text-white'
                    : 'dark:text-text-dark light:text-text-light hover:bg-white/5 light:hover:bg-bg-light-3'
                }`}
              >
                {s === 'small' ? '小' : s === 'medium' ? '中' : '大'}
              </button>
            ))}
          </div>
          )}
          {!projectionMode && (
          <>
          <button
            onClick={() => {
              if (playbackOnlyMovableId) return; // 放映模式禁用橡皮
              setEraserMode((v) => !v);
              setSelectedCombatantId(null);
            }}
            disabled={!!playbackOnlyMovableId}
            className={`px-2 py-1 text-xs rounded-lg border flex items-center gap-1 transition-colors ${
              eraserMode
                ? 'bg-danger text-white border-danger'
                : 'dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-white/5 light:hover:bg-bg-light-3'
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <Eraser className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">橡皮</span>
          </button>
          <button
            onClick={() => {
              if (playbackOnlyMovableId || tokensLocked) return; // 放映/暂停禁用撤回
              handleUndo();
            }}
            disabled={!!playbackOnlyMovableId || tokensLocked || undoCount === 0}
            className="px-2 py-1 text-xs rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-primary/10 hover:text-primary transition-colors flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-inherit"
            title={`撤回（${undoCount}/5）`}
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">撤回{undoCount > 0 ? ` (${undoCount})` : ''}</span>
          </button>
          <button
            onClick={() => {
              if (playbackOnlyMovableId || tokensLocked) return; // 放映/暂停禁用清空
              handleClear();
            }}
            disabled={!!playbackOnlyMovableId || tokensLocked}
            className="px-2 py-1 text-xs rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-danger/10 hover:text-danger transition-colors flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">清空</span>
          </button>
          </>
          )}
          {/* 缩放控制 */}
          <div className="flex items-center gap-1 ml-1">
            <button
              onClick={() => handleZoom(-0.2)}
              className="px-1.5 py-1 text-xs rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-white/5 transition-colors light:hover:bg-bg-light-3"
              title="缩小"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleResetView}
              className="px-1.5 py-1 text-xs rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-white/5 transition-colors min-w-[2.5rem] text-center light:hover:bg-bg-light-3"
              title="重置视图"
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              onClick={() => handleZoom(0.2)}
              className="px-1.5 py-1 text-xs rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-white/5 transition-colors light:hover:bg-bg-light-3"
              title="放大"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
          {/* 绘图模式入口（投影模式无绘图权限） */}
          {!projectionMode && (
          <button
            onClick={() => navigate(`/combat/${sessionId}/battleground-editor`)}
            className="px-2 py-1 text-xs rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-primary/10 hover:text-primary transition-colors flex items-center gap-1"
            title="进入绘图模式"
          >
            <PenTool className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">绘图</span>
          </button>
          )}
        </div>
      </div>

      {/* 参战者选择条 —— 已放置（回收框）+ 未放置 */}
      <div className="space-y-1.5">
        {/* 已放置：回收框，点击选中的棋子可收回 */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0 w-10">
            沙盘上
          </span>
          {placed.length === 0 && (
            <span className="text-xs italic dark:text-text-dark-muted light:text-text-light-muted">
              无
            </span>
          )}
          {placed.map((c) => {
            // 放映模式下：仅当前回合角色可被选中
            const selectable = !tokensLocked && (!playbackOnlyMovableId || c.id === playbackOnlyMovableId);
            return (
            <button
              key={c.id}
              onClick={() => {
                if (eraserMode) return;
                if (!selectable) return;
                if (selectedCombatantId === c.id) {
                  // 已选中 → 点击回收框收回（投影模式只取消选中，不删 token）
                  if (!projectionMode) battlegroundStore.removeToken(sessionId, c.id);
                  setSelectedCombatantId(null);
                } else {
                  setSelectedCombatantId(c.id);
                }
              }}
              className={`px-2 py-1 text-xs rounded-full border transition-colors ${
                selectedCombatantId === c.id
                  ? 'bg-primary text-white border-primary animate-pulse'
                  : c.isPc
                  ? 'border-info/50 text-info hover:bg-info/10'
                  : 'border-danger/50 text-danger hover:bg-danger/10'
              } ${eraserMode ? 'opacity-40 cursor-not-allowed' : !selectable ? 'opacity-30 cursor-not-allowed' : ''}`}
            >
              {c.name}
            </button>
            );
          })}
        </div>
        {/* 未放置：点击选中后到沙盘放置（投影模式全部由 DM 摆放，不显示） */}
        {!projectionMode && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0 w-10">
            未放置
          </span>
          {unplaced.length === 0 && !selectedCombatantId && !eraserMode && (
            <span className="text-xs italic dark:text-text-dark-muted light:text-text-light-muted">
              所有参战者已放置
            </span>
          )}
          {unplaced.map((c) => {
            const selectable = !tokensLocked && (!playbackOnlyMovableId || c.id === playbackOnlyMovableId);
            return (
            <button
              key={c.id}
              onClick={() => {
                if (!selectable) return;
                setSelectedCombatantId(c.id === selectedCombatantId ? null : c.id);
                setEraserMode(false);
              }}
              className={`px-2 py-1 text-xs rounded-full border transition-colors ${
                selectedCombatantId === c.id
                  ? 'bg-primary text-white border-primary'
                  : c.isPc
                  ? 'border-info/50 text-info hover:bg-info/10'
                  : 'border-danger/50 text-danger hover:bg-danger/10'
              } ${!selectable ? 'opacity-30 cursor-not-allowed' : ''}`}
            >
              {c.name}
            </button>
            );
          })}
        </div>
        )}
        {/* 提示语 —— 固定双行高度，避免选中状态切换导致沙盘整体位移 */}
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted min-h-[2rem] leading-4">
          {modeHint}
        </div>
        {/* 地形区域清单：DM 可手动移除（油瓶烧完、法术解除） */}
        {(bg?.zones?.length ?? 0) > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted shrink-0 w-10">
              区域
            </span>
            {/* 图层切换：默认全部显示（区域创建后立即可见）；可隐藏或只看某类型。清单始终全显供管理 */}
            {presentZoneTypes.length > 0 && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => setActiveLayer('all')}
                  className={`px-2 py-0.5 text-xs rounded-full border transition-colors ${
                    activeLayer === 'all'
                      ? 'bg-primary text-white border-primary'
                      : 'dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:bg-primary/10'
                  }`}
                  title="显示所有地形涂色"
                >
                  全部
                </button>
                <button
                  onClick={() => setActiveLayer('none')}
                  className={`px-2 py-0.5 text-xs rounded-full border transition-colors ${
                    activeLayer === 'none'
                      ? 'bg-primary text-white border-primary'
                      : 'dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:bg-primary/10'
                  }`}
                  title="隐藏所有地形涂色（保留边界墙）"
                >
                  隐藏
                </button>
                {presentZoneTypes.map(type => (
                  <button
                    key={type}
                    onClick={() => setActiveLayer(activeLayer === type ? 'all' : type)}
                    className={`px-2 py-0.5 text-xs rounded-full border transition-colors ${
                      activeLayer === type
                        ? 'bg-primary text-white border-primary'
                        : 'dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:bg-primary/10'
                    }`}
                  >
                    {ZONE_PRESETS[type].label}
                  </button>
                ))}
              </div>
            )}
            {(bg?.zones ?? []).map((z) => (
              <span
                key={z.id}
                className="px-2 py-1 text-xs rounded-full border flex items-center gap-1.5 dark:border-border-dark light:border-border-light"
                title={z.damage
                  ? `${z.damage.dice ?? z.damage.amount} ${z.damage.damageType}伤害${z.damage.save ? `（DC${z.damage.save.dc} ${z.damage.save.ability} 豁免${z.damage.save.onSuccess === 'half' ? '半伤' : '免伤'}）` : ''}`
                  : '无伤害'}
              >
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: z.color }} />
                <span>{z.label}</span>
                <span className="opacity-60">
                  {z.cells.length}格
                  {z.damage ? ` · ${z.damage.dice ?? z.damage.amount}${z.damage.damageType}` : ''}
                  {typeof z.expireRound === 'number' ? ` · 至第${z.expireRound + 1}轮` : ''}
                </span>
                {z.movable && !readOnly && !playbackOnlyMovableId && !projectionMode && (
                  <span className="flex items-center">
                    <button onClick={() => battlegroundStore.moveZone(sessionId, z.id, 0, -1)} className="text-primary/80 hover:text-primary" title="向上移动 5 尺"><ArrowUp className="w-3 h-3" /></button>
                    <button onClick={() => battlegroundStore.moveZone(sessionId, z.id, 0, 1)} className="text-primary/80 hover:text-primary" title="向下移动 5 尺"><ArrowDown className="w-3 h-3" /></button>
                    <button onClick={() => battlegroundStore.moveZone(sessionId, z.id, -1, 0)} className="text-primary/80 hover:text-primary" title="向左移动 5 尺"><ArrowLeft className="w-3 h-3" /></button>
                    <button onClick={() => battlegroundStore.moveZone(sessionId, z.id, 1, 0)} className="text-primary/80 hover:text-primary" title="向右移动 5 尺"><ArrowRight className="w-3 h-3" /></button>
                  </span>
                )}
                {!readOnly && !playbackOnlyMovableId && !projectionMode && (
                  <button
                    onClick={() => battlegroundStore.removeZone(sessionId, z.id)}
                    className="text-danger hover:text-danger/80"
                    title="移除该区域"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 网格 —— 手势平移与缩放 */}
      <div
        ref={gridWrapRef}
        className="relative overflow-hidden max-h-[70vh] rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light-2 touch-none select-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        // 桌面端鼠标长按会建立文本选区，继续拖动会触发选区拖拽（dragstart），
        // 浏览器接管 pointer 流后 pointerup 不再派发，白圈拖拽断链导致无法落子。
        // 禁掉一切原生拖拽根源。
        onDragStart={(e) => e.preventDefault()}
        onDoubleClick={() => {
          if (lockedTargetId) {
            setLockedTargetId(null);
            setLockedSourceId(null);
          }
        }}
      >
        {/* 悬浮标签：移动距离（显示剩余移动力） */}
        {selectedRemainingMovement != null && moveRangeSet.size > 0 && (
          <div className="absolute top-2 left-2 z-10 px-2 py-1 text-xs rounded-md bg-info/80 text-white pointer-events-none shadow-md">
            剩余移动：{selectedRemainingMovement}尺（{Math.floor(selectedRemainingMovement / 5)}格）
          </div>
        )}
        <div
          className="grid origin-top-left relative"
          style={{
            gridTemplateColumns: `repeat(${preset.cols}, ${cellSize}px)`,
            gridTemplateRows: `repeat(${preset.rows}, ${cellSize}px)`,
            width: 'max-content',
            transform: `translate(${translate.x}px, ${translate.y}px) scale(${scale})`,
          }}
        >
          {/* 投影模式动画覆盖层：与棋盘同坐标系（随平移缩放一起变换） */}
          {projectionOverlay && (
            <div className="absolute inset-0 pointer-events-none z-30">
              {projectionOverlay(cellSize)}
            </div>
          )}
          {Array.from({ length: preset.cols * preset.rows }).map((_, i) => {
            const col = i % preset.cols;
            const row = Math.floor(i / preset.cols);
            const key = `${col},${row}`;
            const isPainted = paintedSet.has(`${col},${row}`);
            // 原始档位含环境/单格标注/着火照明下限；投影模式再按观看者感官降档
            const lightTierHere = viewerSenses
              ? getEffectiveTierAt(bg, key, viewerSenses, fireLightMap).tier
              : getLightTierAt(bg, key, fireLightMap).tier;
            const combatantId = cellToken.get(key);
            const combatant = combatantId ? combatantMap.get(combatantId) : null;
            const itemsHere = cellItemTokens.get(key) || [];
            const hasMultiple = (combatant ? 1 : 0) + itemsHere.length > 1;
            const isHover = selectedCombatantId && !eraserMode;
            const inMoveRange = moveRangeSet.has(key);
            // 拖拽锁定时被接触的棋子高亮白圈
            const isDragHovered = dragLock?.hoveredTargetId === combatantId;
            // 锁定选中的棋子
            const isLocked = lockedTargetId === combatantId;
            // 放映模式下当前回合角色
            const isActiveTurn = activeTurnCombatantId === combatantId;
            const zonesHere = displayedZoneCellMap.get(key) || [];
            return (
              <div
                key={i}
                onClick={() => handleCellClick(col, row)}
                className={`border flex items-center justify-center cursor-pointer transition-colors relative ${
                  inMoveRange
                    ? 'bg-info/30 border-info/40'
                    : 'dark:border-border-dark/40 light:border-border-light/40'
                } ${isHover ? 'hover:bg-primary/20' : ''} ${
                  eraserMode && combatantId ? 'hover:bg-danger/30' : ''
                } ${eraserMode && paintedSet.has(key) ? 'hover:bg-danger/30' : ''} ${
                  isPainted ? 'bg-white dark:bg-white/90 border-gray-300 dark:border-gray-500' : ''
                }`}
                style={{ width: cellSize, height: cellSize }}
                title={combatant ? (inspectEnabled ? tokenInspectLabel(combatant) : combatant.name) : itemsHere.length > 0 ? itemsHere.map(t => t.name).join(', ') : `${col},${row}`}
              >
                {/* 地形区域着色（不拦截指针事件） */}
                {zonesHere.length > 0 && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: zonesHere[0].color,
                      boxShadow: zonesHere.length > 1 ? `inset 0 0 0 2px ${zonesHere[1].color}` : undefined,
                    }}
                  />
                )}

                {/* 掉落物品 token：武器图标，位于角色下层 */}
                {itemsHere.length > 0 && (() => {
                  const item = itemsHere[0];
                  const isItemLocked = lockedItemTokenId === item.id;
                  // 多实体格：物品渲染但不显示（用于白圈检测），单实体格正常显示
                  const isHidden = hasMultiple;
                  return (
                    <div
                      className={`absolute rounded-lg flex items-center justify-center transition-all select-none bg-amber-600/80 ${
                        isItemLocked ? 'ring-2 ring-yellow-400 scale-110 z-10' : 'z-0'
                      } ${isHidden ? 'opacity-0 pointer-events-none' : ''}`}
                      style={{
                        width: cellSize - 8,
                        height: cellSize - 8,
                        touchAction: 'none',
                        ...(lightTierHere === 'darkness'
                          ? { outline: '2px solid rgba(255,255,255,0.65)', outlineOffset: '-1px' }
                          : lightTierHere === 'dim'
                            ? { outline: '1px solid rgba(255,255,255,0.35)', outlineOffset: '-1px' }
                            : {}),
                      }}
                      onPointerDown={(e) => {
                        if (readOnly || tokensLocked) return;
                        e.stopPropagation();
                        if (longPressTimer.current) clearTimeout(longPressTimer.current);
                        longPressStartRef.current = { x: e.clientX, y: e.clientY };
                        longPressTimer.current = setTimeout(() => {
                          if (longPressStartRef.current) {
                            // 设置白圈位置
                            const rect = gridWrapRef.current?.getBoundingClientRect();
                            const size = cellSize * scale * 2;
                            if (rect && dragCircleRef.current) {
                              dragCircleRef.current.style.left = `${longPressStartRef.current.x - rect.left - size / 2}px`;
                              dragCircleRef.current.style.top = `${longPressStartRef.current.y - rect.top - size / 2}px`;
                            }
                            if (navigator.vibrate) navigator.vibrate(15);
                            // 物品 token 启动白圈（sourceId 为空表示物品发起，用于区分）
                            setDragLock({
                              sourceId: '', // 空字符串表示从物品发起
                              pointerX: longPressStartRef.current.x,
                              pointerY: longPressStartRef.current.y,
                              hoveredTargetId: null,
                              hoveredItemTokenId: item.id,
                              hoveredEllipsisCell: null,
                            });
                          }
                        }, 350);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (readOnly || tokensLocked) return;
                        // 若当前已有选中的角色（待移动状态）：优先将角色移到物品所在格（同格共存）
                        if (selectedCombatantId && !playbackOnlyMovableId) {
                          // 昏迷/死亡角色不能移动
                          const selC = combatantMap.get(selectedCombatantId);
                          if (selC?.isUnconscious || selC?.isDead) {
                            setSelectedCombatantId(null);
                            return;
                          }
                          if (isCellBlocked(col, row)) {
                            alert('不能将棋子放置在边界格上');
                            return;
                          }
                          moveToken(selectedCombatantId, col, row);
                          setSelectedCombatantId(null);
                          return;
                        }
                        // 放映模式下：只允许指定操作的角色移动
                        if (
                          selectedCombatantId &&
                          playbackOnlyMovableId &&
                          selectedCombatantId === playbackOnlyMovableId
                        ) {
                          if (isCellBlocked(col, row)) {
                            alert('不能将棋子放置在边界格上');
                            return;
                          }
                          moveToken(selectedCombatantId, col, row);
                          setSelectedCombatantId(null);
                          return;
                        }
                        // 未选中待移动角色：直接锁定物品以显示拾起按钮
                        setLockedItemTokenId(item.id);
                        setLockedTargetId(null);
                        setLockedSourceId(null);
                      }}
                    >
                      <Package style={{ width: cellSize * 0.45, height: cellSize * 0.45 }} className="text-white" />
                    </div>
                  );
                })()}

                {/* 多实体共存：角色棋子在上层 */}
                {combatant && (() => {
                  const downed = combatant.isDead || combatant.isUnconscious;
                  // 选中/当前回合/锁定/拖拽悬停的棋子要压在光照遮罩（z-30）之上，黄圈不被压暗
                  const highlighted = selectedCombatantId === combatant.id || isLocked || isActiveTurn || isDragHovered;
                  return (
                  <div
                    className={`relative rounded-full flex items-center justify-center font-bold text-white leading-none transition-all select-none ${highlighted ? 'z-40' : 'z-10'} ${
                      downed
                        ? 'bg-gray-500'
                        : combatant.isPc ? 'bg-info' : 'bg-danger'
                    } ${selectedCombatantId === combatant.id ? 'ring-2 ring-white scale-110' : ''} ${
                      isDragHovered ? 'ring-2 ring-white' : ''
                    } ${isLocked ? 'ring-2 ring-yellow-400 scale-110' : ''} ${
                      downed ? 'opacity-60' : ''
                    } ${isActiveTurn ? 'ring-4 ring-yellow-300 animate-pulse scale-110 shadow-lg shadow-yellow-400/50' : ''} ${
                      combatant.isIncapacitated ? 'opacity-50 ring-2 ring-purple-400' : ''
                    }`}
                    style={{
                      width: cellSize - 6,
                      height: cellSize - 6,
                      fontSize: cellSize > 22 ? 11 : 9,
                      touchAction: 'none',
                      // 黑暗/微光格给棋子描白边：遮罩压暗后仍能辨认轮廓
                      ...(lightTierHere === 'darkness'
                        ? { outline: '2px solid rgba(255,255,255,0.7)', outlineOffset: '-1px' }
                        : lightTierHere === 'dim'
                          ? { outline: '1px solid rgba(255,255,255,0.4)', outlineOffset: '-1px' }
                          : {}),
                    }}
                    onMouseEnter={() => {
                      if (inspectEnabled) setHoverInspectId(combatant.id);
                    }}
                    onMouseLeave={() => {
                      if (inspectEnabled) setHoverInspectId(prev => (prev === combatant.id ? null : prev));
                    }}
                    onPointerDown={(e) => {
                      if (readOnly || tokensLocked) return;
                      // 昏迷/死亡/失能角色不能被拖拽移动
                      if (combatant.isUnconscious || combatant.isDead || combatant.isIncapacitated) return;
                      // 放映模式下：只允许当前回合角色长按
                      if (playbackOnlyMovableId && combatant.id !== playbackOnlyMovableId) return;
                      // 不 stopPropagation，让网格容器收到事件并 setPointerCapture
                      // 启动长按计时器
                      if (longPressTimer.current) clearTimeout(longPressTimer.current);
                      longPressStartRef.current = { x: e.clientX, y: e.clientY };
                      longPressTimer.current = setTimeout(() => {
                        if (longPressStartRef.current) {
                          // 长按触发：先设置位置，再显示（避免闪烁）
                          const rect = gridWrapRef.current?.getBoundingClientRect();
                          const size = cellSize * scale * 2;
                          if (rect && dragCircleRef.current) {
                            dragCircleRef.current.style.left = `${longPressStartRef.current.x - rect.left - size / 2}px`;
                            dragCircleRef.current.style.top = `${longPressStartRef.current.y - rect.top - size / 2}px`;
                          }
                          // 手机震动反馈
                          if (navigator.vibrate) navigator.vibrate(15);
                          setDragLock({
                            sourceId: combatant.id,
                            pointerX: longPressStartRef.current.x,
                            pointerY: longPressStartRef.current.y,
                            hoveredTargetId: null,
                            hoveredItemTokenId: null,
                            hoveredEllipsisCell: null,
                          });
                        }
                      }, 350);
                    }}
                    onDoubleClick={() => setDoubleClickedCombatant(combatant)}
                  >
                    {combatant.name.slice(0, 1)}
                    {/* 死亡：红叉叠加 */}
                    {combatant.isDead && (
                      <svg
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        viewBox="0 0 100 100"
                        style={{ filter: 'drop-shadow(0 0 1px rgba(0,0,0,0.6))' }}
                      >
                        <line x1="15" y1="15" x2="85" y2="85" stroke="#ef4444" strokeWidth="12" strokeLinecap="round" />
                        <line x1="85" y1="15" x2="15" y2="85" stroke="#ef4444" strokeWidth="12" strokeLinecap="round" />
                      </svg>
                    )}
                  </div>
                  );
                })()}

                {/* 多实体共存的 "..." 指示 —— 纯视觉标记，不拦截指针事件。
                    白圈（拖拽长按）靠近该格时按坐标检测并展开掉落物对话框。 */}
                {hasMultiple && !readOnly && (
                  <div
                    className={`absolute z-20 rounded-full flex items-center justify-center bg-gray-800 text-white shadow-lg pointer-events-none transition-transform ${
                      dragLock?.hoveredEllipsisCell === key ? 'ring-2 ring-yellow-400 scale-110' : ''
                    }`}
                    style={{
                      width: Math.max(14, cellSize * 0.4),
                      height: Math.max(14, cellSize * 0.4),
                      top: -4,
                      right: -4,
                    }}
                    title="该格有多个实体"
                  >
                    <MoreHorizontal style={{ width: '70%', height: '70%' }} />
                  </div>
                )}

                {/* 光照遮罩：盖在棋盘格与棋子之上，按真实明暗压暗格内一切内容；
                    明亮是自然状态，不叠图层；棋子已带白色轮廓，黑暗格仍可辨认。不拦截指针事件。 */}
                {LIGHT_OVERLAY[lightTierHere] !== 'transparent' && (
                  <div
                    className="absolute inset-0 z-30 pointer-events-none"
                    style={{ background: LIGHT_OVERLAY[lightTierHere] }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* 拖拽锁定时跟随指针的白色半透明圆框（始终在DOM中，用opacity控制显隐，避免闪烁）。
            z-50：浮在掉落物对话框之上，白圈不被对话框遮挡。 */}
        <div
          ref={dragCircleRef}
          className="absolute pointer-events-none z-50 rounded-full border-2 border-white/60 bg-white/15 transition-opacity duration-100 light:bg-bg-light-2"
          style={{
            width: cellSize * scale * 2,
            height: cellSize * scale * 2,
            left: -9999,
            top: -9999,
            opacity: dragLock ? 1 : 0,
          }}
        />

        {/* 只读期棋子情报卡：桌面悬停临时显示，触屏点按固定显示；怪物不展示生命值 */}
        {inspectCombatant && inspectEnabled && (() => {
          const c = inspectCombatant;
          const stateText = c.isDead ? '已死亡' : c.isUnconscious ? '昏迷' : c.isIncapacitated ? '失能' : null;
          return (
            <div className="absolute top-2 right-2 z-40 flex items-start gap-2 px-3 py-2 rounded-lg bg-black/75 text-white shadow-lg border border-white/15 max-w-[70%] pointer-events-none">
              <div
                className={`rounded-full flex items-center justify-center font-bold text-white shrink-0 ${
                  c.isPc ? 'bg-info' : 'bg-danger'
                }`}
                style={{ width: 28, height: 28, fontSize: 12 }}
              >
                {c.name.slice(0, 1)}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{c.name}</div>
                {c.isPc ? (
                  <div className="text-[11px] text-white/80">
                    HP {c.currentHp ?? 0} / {c.maxHp ?? 0}
                    {c.tempHp ? ` (+${c.tempHp})` : ''}
                  </div>
                ) : (
                  <div className="text-[11px] text-white/50">敌方单位</div>
                )}
                {stateText && <div className="text-[11px] text-warning">{stateText}</div>}
              </div>
              <button
                type="button"
                onClick={() => {
                  setPinnedInspectId(null);
                  setHoverInspectId(null);
                }}
                className="shrink-0 p-0.5 rounded hover:bg-white/20 transition-colors pointer-events-auto light:hover:bg-bg-light-3"
                title="关闭"
              >
                <X style={{ width: 14, height: 14 }} />
              </button>
            </div>
          );
        })()}

        {/* 半选中框：右上角显示当前半选中棋子的样式和名字 */}
        {(dragLock?.hoveredTargetId || dragLock?.hoveredItemTokenId) && (() => {
          if (dragLock?.hoveredTargetId) {
            const hoveredCombatant = combatantMap.get(dragLock.hoveredTargetId);
            if (!hoveredCombatant) return null;
            return (
              <div className="absolute top-2 right-2 z-20 flex items-center gap-2 px-3 py-2 rounded-lg bg-black/70 text-white shadow-lg pointer-events-none animate-in fade-in slide-in-from-right duration-150">
                <div
                  className={`rounded-full flex items-center justify-center font-bold text-white shrink-0 ${
                    hoveredCombatant.isPc ? 'bg-info' : 'bg-danger'
                  }`}
                  style={{ width: 28, height: 28, fontSize: 12 }}
                >
                  {hoveredCombatant.name.slice(0, 1)}
                </div>
                <span className="text-sm font-medium">{hoveredCombatant.name}</span>
              </div>
            );
          } else if (dragLock?.hoveredItemTokenId) {
            const itemToken = (bg?.itemTokens || []).find(t => t.id === dragLock.hoveredItemTokenId);
            if (!itemToken) return null;
            return (
              <div className="absolute top-2 right-2 z-20 flex items-center gap-2 px-3 py-2 rounded-lg bg-black/70 text-white shadow-lg pointer-events-none animate-in fade-in slide-in-from-right duration-150">
                <div
                  className="rounded bg-amber-600 flex items-center justify-center shrink-0"
                  style={{ width: 28, height: 28 }}
                >
                  <Package style={{ width: 16, height: 16 }} className="text-white" />
                </div>
                <span className="text-sm font-medium">{itemToken.name}</span>
              </div>
            );
          }
          return null;
        })()}

        {/* 白圈悬浮 "..." 时展开的掉落物对话框：只展示掉落物词条，不含同格角色。
            词条 ref 用于白圈接触检测（悬浮词条 → 白圈框选该词条，松手即选中）。 */}
        {dropDialogCell && (() => {
          const itemsHere = cellItemTokens.get(dropDialogCell) || [];
          if (itemsHere.length === 0) return null;
          const [ec, er] = dropDialogCell.split(',').map(Number);
          const rect = gridWrapRef.current?.getBoundingClientRect();
          if (!rect) return null;
          const cx = translate.x + (ec + 0.5) * cellSize * scale;
          const cy = translate.y + (er + 0.5) * cellSize * scale;
          return (
            <div
              ref={dropDialogRef}
              className="absolute z-40 rounded-lg shadow-2xl p-2 min-w-[120px] pointer-events-none"
              style={{
                left: cx + cellSize * scale,
                top: cy - cellSize * scale,
                background: 'rgba(0,0,0,0.85)',
              }}
            >
              <div className="text-white text-xs font-medium mb-1.5 text-center">掉落物</div>
              <div className="flex flex-col gap-1">
                {itemsHere.map(item => (
                  <button
                    key={item.id}
                    ref={setDialogItemRef(item.id)}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded text-white text-xs transition-colors ${
                      dragLock?.hoveredItemTokenId === item.id ? 'bg-white/25 light:bg-bg-light-2 ring-1 ring-yellow-400' : ''
                    }`}
                  >
                    <span className="w-3 h-3 rounded bg-amber-600 flex items-center justify-center">
                      <Package style={{ width: 8, height: 8 }} className="text-white" />
                    </span>
                    {item.name}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* 锁定选中后展开的交互按钮 + 叉按钮 */}
        {lockedTargetId && (() => {
          const token = tokenMap.get(lockedTargetId);
          const combatant = combatantMap.get(lockedTargetId);
          if (!token || !combatant) return null;
          const rect = gridWrapRef.current?.getBoundingClientRect();
          if (!rect) return null;
          // 棋子中心相对于网格容器的坐标
          const cx = translate.x + (token.col + 0.5) * cellSize * scale;
          const cy = translate.y + (token.row + 0.5) * cellSize * scale;
          const tokenSize = (cellSize - 6) * scale;
          // 按钮大小：1.5 倍棋子大小
          const btnSize = tokenSize * 1.5;
          // 按钮在上侧弧形排列，角度范围 -160° ~ -20°（上半圆展开更大）
          const actions = [
            { angle: -160 },
            { angle: -113 },
            { angle: -67 },
            { angle: -20 },
          ];
          const radius = tokenSize * 0.8 + btnSize * 0.8;
          // 发起者（攻击者）= 长按源棋子；目标 = 锁定的棋子
          const attacker = lockedSourceId ? combatantMap.get(lockedSourceId) : null;
          // 同队伍判定：均为 PC 或均为 NPC 时禁止攻击
          const sameTeam = !!attacker && !!combatant && (attacker.isPc === combatant.isPc);
          return (
            <>
              {/* 四个上侧弧形按钮 */}
              {actions.map((a, i) => {
                const rad = (a.angle * Math.PI) / 180;
                const bx = cx + Math.cos(rad) * radius - btnSize / 2;
                const by = cy + Math.sin(rad) * radius - btnSize / 2;
                const isCombat = i === 0;
                const isSpell = i === 1;
                const combatDisabled = isCombat && sameTeam;
                return (
                  <button
                    key={i}
                    disabled={combatDisabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (combatDisabled) return;
                      if (isCombat && attacker && onRequestAttack) {
                        onRequestAttack(attacker, combatant);
                        setLockedTargetId(null);
                        setLockedSourceId(null);
                      } else if (isSpell && attacker && onRequestSpell) {
                        onRequestSpell(attacker, combatant);
                        setLockedTargetId(null);
                        setLockedSourceId(null);
                      }
                    }}
                    className={`absolute z-30 rounded-full flex flex-col items-center justify-center shadow-lg transition-transform ${
                      combatDisabled
                        ? 'bg-gray-400/60 text-white/70 cursor-not-allowed'
                        : isCombat
                        ? 'bg-danger text-white hover:scale-110'
                        : isSpell
                        ? 'bg-primary text-white hover:scale-110'
                        : 'bg-primary text-white hover:scale-110'
                    }`}
                    style={{
                      width: btnSize,
                      height: btnSize,
                      left: bx,
                      top: by,
                    }}
                    title={combatDisabled ? '同队伍不可攻击' : isSpell ? '施放法术' : undefined}
                  >
                    {isCombat ? (
                      <>
                        <Swords style={{ width: btnSize * 0.38, height: btnSize * 0.38 }} />
                        <span style={{ fontSize: Math.max(8, btnSize * 0.16) }} className="font-medium leading-none mt-0.5">战斗</span>
                      </>
                    ) : isSpell ? (
                      <>
                        <BookOpen style={{ width: btnSize * 0.38, height: btnSize * 0.38 }} />
                        <span style={{ fontSize: Math.max(8, btnSize * 0.16) }} className="font-medium leading-none mt-0.5">法术</span>
                      </>
                    ) : null}
                  </button>
                );
              })}
              {/* 叉按钮：棋子下方，略小于棋子 */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setLockedTargetId(null);
                  setLockedSourceId(null);
                }}
                className="absolute z-30 bg-gray-700 text-white rounded-full flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
                style={{
                  width: Math.max(16, tokenSize * 0.55),
                  height: Math.max(16, tokenSize * 0.55),
                  left: cx - Math.max(16, tokenSize * 0.55) / 2,
                  top: cy + tokenSize * 0.7,
                }}
                title="取消选中"
              >
                <X style={{ width: '60%', height: '60%' }} />
              </button>
            </>
          );
        })()}

        {/* 锁定物品 token 后的拾起按钮（无拾取回调时不显示） */}
        {lockedItemTokenId && onPickupItem && (() => {
          const itemToken = (bg?.itemTokens || []).find(t => t.id === lockedItemTokenId);
          if (!itemToken) return null;
          const rect = gridWrapRef.current?.getBoundingClientRect();
          if (!rect) return null;
          const cx = translate.x + (itemToken.col + 0.5) * cellSize * scale;
          const cy = translate.y + (itemToken.row + 0.5) * cellSize * scale;
          const tokenSize = (cellSize - 8) * scale;
          const btnSize = tokenSize * 1.5;
          return (
            <>
              {/* 拾起按钮：物品上方 */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  // 拾起：确定拾取者优先级：
                  // 1. lockedSourceId（白圈发起者）
                  // 2. selectedCombatantId（单击选中的角色）
                  // 3. activeTurnCombatantId（放映模式当前回合角色）
                  const pickerId = lockedSourceId || selectedCombatantId || activeTurnCombatantId;
                  if (pickerId) {
                    const picker = combatantMap.get(pickerId);
                    if (picker && onPickupItem) {
                      onPickupItem(itemToken, picker);
                    }
                  } else {
                    alert('请先选中一个角色再拾起物品');
                  }
                  setLockedItemTokenId(null);
                  setLockedSourceId(null);
                }}
                className="absolute z-30 rounded-full flex flex-col items-center justify-center shadow-lg transition-transform bg-amber-600 text-white hover:scale-110"
                style={{
                  width: btnSize,
                  height: btnSize,
                  left: cx - btnSize / 2,
                  top: cy - tokenSize * 0.7 - btnSize,
                }}
                title="拾起物品"
              >
                <Package style={{ width: btnSize * 0.38, height: btnSize * 0.38 }} />
                <span style={{ fontSize: Math.max(8, btnSize * 0.16) }} className="font-medium leading-none mt-0.5">拾起</span>
              </button>
              {/* 取消选中按钮 */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setLockedItemTokenId(null);
                }}
                className="absolute z-30 bg-gray-700 text-white rounded-full flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
                style={{
                  width: Math.max(16, tokenSize * 0.55),
                  height: Math.max(16, tokenSize * 0.55),
                  left: cx - Math.max(16, tokenSize * 0.55) / 2,
                  top: cy + tokenSize * 0.7,
                }}
                title="取消选中"
              >
                <X style={{ width: '60%', height: '60%' }} />
              </button>
            </>
          );
        })()}

      </div>

      {/* 图例 */}
      <div className="flex items-center gap-4 text-xs dark:text-text-dark-muted light:text-text-light-muted">
        <div className="flex items-center gap-1">
          <span className="w-3 h-3 rounded-full bg-info" />
          玩家角色
        </div>
        <div className="flex items-center gap-1">
          <span className="w-3 h-3 rounded-full bg-danger" />
          NPC/敌人
        </div>
        <div className="flex items-center gap-1">
          <span className="w-3 h-3 border border-info/40 bg-info/30" />
          移动范围
        </div>
        <div className="flex items-center gap-1">
          <span className="w-3 h-3 rounded bg-amber-600/80" />
          掉落物品
        </div>
      </div>

      {/* 双击棋子弹出信息窗口 */}
      {doubleClickedCombatant && (() => {
        // 面板数据实时跟 combatants 走：面板自身发起的变更（附加奖惩/状态/手持）
        // 若读打开时的快照就会看不到，导致操作后 UI 不刷新
        const live = combatants.find(c => c.id === doubleClickedCombatant.id) ?? doubleClickedCombatant;
        return (
          <CombatantInfoPanel
                  combatant={live}
                  onClose={() => setDoubleClickedCombatant(null)}
                  combatants={combatants}
                  tokenMap={tokenMap}
                  recordId={projectionMode ? undefined : sessionId}
                  sealed={projectionMode || (readOnly && !isProvingGround)}
                  actionsLocked={tokensLocked}
                  combatInventory={combatInventories?.[live.id]}
                  onRemoveItem={onRemoveItem ? (item) => onRemoveItem(live.id, item) : undefined}
                  equipmentChanges={equipmentChangesMap?.[live.id]}
                  onUpdateChanges={onUpdateChanges ? (changes) => onUpdateChanges(live.id, changes) : undefined}
                  actions={live.actions}
                  isProvingGround={isProvingGround}
                  provingRecord={provingRecord}
                  onHelpClick={() => onPanelHelpClick?.(live)}
                  onAttackClick={() => onPanelAttackClick?.(live)}
                  multiattackRecipe={live.multiattack}
                  multiattackStep={(() => {
                    const seq = multiattackProgress?.[live.id];
                    return seq ? { pos: seq.pos, total: seq.queue.length, stepName: seq.queue[seq.pos] } : null;
                  })()}
                  onMultiattackStart={() => onPanelMultiattackStart?.(live)}
                  onMultiattackEnd={() => onPanelMultiattackEnd?.(live.id)}
                  onCastClick={() => onPanelCastClick?.(live)}
                  onDashClick={() => onPanelDashClick?.(live)}
                  onDodgeClick={() => onPanelDodgeClick?.(live)}
                  onDisengageClick={() => onPanelDisengageClick?.(live)}
                  onHideClick={() => onPanelHideClick?.(live)}
                  onSearchClick={() => onPanelSearchClick?.(live)}
                  onForcedMoveClick={() => onPanelForcedMoveClick?.(live)}
                  onFeatureClick={onPanelFeatureClick ? (feature, poolInfo) => onPanelFeatureClick(live, feature, poolInfo) : undefined}
                  characterOverride={panelCharacters ? panelCharacters[live.id] : undefined}
                  spellSlotsOverride={panelSpellSlots?.[live.id] ?? undefined}
                  onRequestHandChange={onRequestHandChange ? (side, item) => onRequestHandChange(live.id, side, item) : undefined}
                  onRequestHandState={onRequestHandState ? (side, state) => onRequestHandState(live.id, side, state) : undefined}
                  onRequestStopConcentration={onRequestStopConcentration ? () => onRequestStopConcentration(live.id) : undefined}
                />
        );
      })()}
    </div>
  );
}
