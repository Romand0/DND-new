// 实时房间协议类型（前端侧镜像）
// 与 realtime/src/index.ts 的 ClientMessage / ServerMessage 保持同步——改协议时两处一起改。
// 前端不 import realtime 源码，避免 Workers 类型（DurableObjectState 等）进入浏览器构建。
// DO 端对 delta 载荷只透传（Record<string, unknown>），events 等扩展字段无需在 Worker 侧镜像。
import type { CombatEvent, ReactionPrompt } from './combat';

export interface SessionMeta {
  clientId: string;
  userId: string;
  role: string;
  joinedAt: number;
}

export type ClientMessage =
  | { t: 'ping' }
  | { t: 'echo'; payload: unknown }
  | { t: 'snapshot.request' }
  | { t: 'combat.delta'; payload: CombatDeltaPayload }
  | { t: 'player.action'; request: PlayerActionRequest }
  | { t: 'player.action.result'; result: PlayerActionResult };

export type ServerMessage =
  | { t: 'welcome'; v: string; clientId: string; userId: string; role: string; roomId: string; seq: number; members: SessionMeta[] }
  | { t: 'members'; members: SessionMeta[] }
  | { t: 'pong'; at: number }
  | { t: 'echo'; payload: unknown; from: SessionMeta }
  | { t: 'combat.delta'; seq: number; payload: CombatDeltaPayload; from: SessionMeta; at: number }
  | { t: 'snapshot'; seq: number; deltas: { seq: number; payload: unknown; at: number }[] }
  | { t: 'player.action'; request: PlayerActionRequest; from: SessionMeta; at: number }
  | { t: 'player.action.result'; result: PlayerActionResult; from: SessionMeta; at: number }
  | { t: 'error'; message: string };

// ======================
// player.action（玩家回合操作批提交）
// ======================
// 玩家在自己回合内本地执行操作，回合结束打包变更集提交；DM 端审核（前期）或
// 直接应用（后期）。DO 对 request 透传广播（不持久化、不进 deltas——瞬时请求，
// 断线由玩家重发）；result 是 DM 的广播回执（全房可见，桌面公开语义）。
// DO 端 action 保持 {kind:string} 透传不耦合协议演进；本文件是两端精确类型。

export interface TurnCommitAttackDamage {
  /** 伤害意图总量（玩家掷骰汇总；抗性减免由 DM 端落库时裁决） */
  amount: number;
  /** 伤害类型（火/挥砍/穿刺…），DM 端抗性判定用 */
  type: string;
  /** 骰组原文（如 2d6+3），审核卡展示用 */
  diceText?: string;
}

/**
 * 结构化效果草稿：玩家 dry-run 预估或 DM 落地后写入，随 cast/feature-use op 走
 * 同一条 applyTurnCommit 漏斗落账（攻击 op 已有 damage，保持不动）。
 */
export interface TurnCommitEffectDraft {
  effectType: 'damage' | 'heal' | 'status' | 'none';
  /** 目标（施法/AOE/治疗对象） */
  targets?: { id: string; name: string }[];
  /** 伤害/治疗量（玩家 dry-run 或 DM 填写；伤害为抗性前意图值） */
  amount?: number;
  damageType?: string;
  /** 逐目标豁免结果（DM 采集/AOE）；缺省按各引擎兜底 */
  saveResults?: Record<string, 'success' | 'fail'>;
  /** 要挂载的标准状态 definitionId */
  statusIds?: string[];
  /** 抗性/亲和明细文本（展示用） */
  affinityDetail?: string;
  /** 落地来源标记：engine = 引擎/玩家预估；dm = DM 已裁定落地。缺省 = 未 finalize */
  finalizedBy?: 'engine' | 'dm';
}

export type TurnCommitOp =
  | {
      kind: 'attack';
      /** 手持武器实例 ID（战斗背包 childId；null = 徒手） */
      weaponChildId: string | null;
      weaponName: string;
      targetId: string;
      targetName: string;
      /** 玩家掷的 d20 骰面（1-20） */
      d20: number;
      /** 玩家端攻击加值（展示与判定用） */
      bonus: number;
      /** 玩家端判定：d20 + bonus >= 目标 AC；d20=20 恒暴击 */
      hit: boolean;
      critical: boolean;
      /** 伤害意图；未命中为 null */
      damage: TurnCommitAttackDamage | null;
      /** 弹药实例 ID 与消耗发数（弹药武器才有） */
      ammoChildId?: string;
      ammoCount?: number;
      /** 远程武器（飞矢动画判定用；缺省近战） */
      ranged?: boolean;
      /** 命中触发的追加效果选择（至圣斩/震慑拳等；近战/投掷攻击才携带）。
       *  DM 入账时 applyAttackRiders 统一扣池/法术位 + 挂状态，伤害骰已并入 damage.amount */
      riders?: { featureName: string; slotLevel?: string; saveResult?: 'success' | 'fail'; choiceKey?: string; choiceSaveResult?: 'success' | 'fail'; allyTargetId?: string; secondaryTargetId?: string; secondaryDamage?: number; secondaryDamageType?: string }[];
      /** 写入先攻表格的行动文本 */
      roundText: string;
    }
  | {
      kind: 'move';
      /** 落点格子（切比雪夫网格坐标）；起点由 DM 端沙盘当前位置得出 */
      to: { col: number; row: number };
      roundText: string;
    }
  | {
      kind: 'cast';
      spellId: string;
      spellName: string;
      /** 消耗的法术位环阶；0 = 戏法（不消耗法术位） */
      slotLevel: number;
      targetId?: string;
      targetName?: string;
      /** 专注类法术：DM 端进入专注状态 */
      concentration?: boolean;
      /** 施法时间动作消耗（玩家端按 castingTime 预判；null = 长施法/仪式，不扣动作） */
      actionCost: 'action' | 'bonus' | null;
      /** 结构化效果草稿（伤害/治疗/状态）；DM 审核窗口可补全或改写，unfinalized 时不落效果 */
      effectDraft?: TurnCommitEffectDraft;
      roundText: string;
    }
  | {
      kind: 'note';
      roundText: string;
      /** 声明动作消耗：DM 端按此扣动作；null = 不消耗（自由动作/交流） */
      actionCost?: 'action' | 'bonus' | null;
    }
  | {
      kind: 'ready-item';
      slot: 'left' | 'right';
      /** 战斗背包实例 ID；null = 放下该手 */
      childId: string | null;
      itemName: string | null;
      roundText: string;
    }
  | {
      kind: 'hand-state';
      slot: 'left' | 'right';
      state: 'ready' | 'action' | 'unavailable';
      roundText: string;
    }
  | {
      kind: 'spell-slot';
      /** 环阶（1-9；0 不使用） */
      level: number;
      /** true=消耗一个环位，false=恢复一个环位 */
      consume: boolean;
      roundText: string;
    }
  | {
      kind: 'feature-use';
      featureName: string;
      /** 池键（resource=pool 的特性才携带）；DM 端 consumeFeatureUse 校验余量 */
      poolKey?: string;
      /** 单次消耗量（与投影 cost 同值） */
      cost?: number;
      /** checkModifier 通道受益人参战者 ID（玩家端目标选择弹窗产出） */
      targetId?: string;
      /** aoe_save 通道朝向（玩家端范围拾取产出；锥/线/立方几何结算用） */
      direction?: string;
      /** heal 通道：玩家端骰值环节填入的线下骰合计（决策③ 玩家掷骰随 op 提交，DM 入账直接采用；缺省按固定+等级落账并标注缺骰） */
      healAmount?: number;
      /** heal 通道 ally 目标：被治疗的盟友参战者 ID（重整旗鼓；缺省自身） */
      healTargetId?: string;
      /** status 通道 acFromDie（灵巧步法）：玩家端线下卓越骰骰值；缺省则拒绝提交避免空耗（由 DM 结算） */
      rolledDice?: number;
      /** aoe_save 通道：玩家端骰值环节填入的线下伤害骰合计（全目标共用一次掷骰；缺省 0 伤害并标注缺骰） */
      aoeDamage?: number;
      /** aoe_save 通道：DM 入账前采集的逐目标线下豁免 d20 结果（缺省目标跳过伤害并标注，不虚构骰值） */
      aoeSaveRolls?: Record<string, number>;
      /** resource_conv convert 型目标动作项（玩家端选择弹窗产出；缺省取 spec.to[0]） */
      convertTarget?: string;
      /** 施法形态：DM 端按此扣动作 */
      activation: 'action' | 'bonus' | 'reaction' | 'free';
      /** 结构化效果草稿（manual 特性由 DM 落地；现有 healAmount/aoeDamage 等字段语义保留不变） */
      effectDraft?: TurnCommitEffectDraft;
      roundText: string;
    }
  | {
      kind: 'stop-concentration';
      roundText: string;
    }
  | {
      kind: 'dash';
      roundText: string;
    }
  | {
      kind: 'dodge';
      roundText: string;
    }
  | {
      kind: 'hide';
      /** 躲藏时的隐匿检定总值（DM 录入 / 玩家线下掷骰），供后续搜索对抗 */
      stealthTotal: number;
      roundText: string;
    }
  | {
      kind: 'search';
      /** 玩家线下掷的 d20 骰面（1-20） */
      d20: number;
      /** 察觉技能加值（前端按角色卡派生） */
      bonus: number;
      roundText: string;
    }
  | { kind: 'end-turn' };

export interface TurnCommitPayload {
  /** 操作序列（玩家实际执行顺序；未来动画按此重放） */
  ops: TurnCommitOp[];
}

export interface PlayerActionRequest {
  /** 玩家端生成的请求 ID（uuid），回执与重发去重用 */
  requestId: string;
  /** 提交时的放映轮次，DM 端校验与当前轮一致（防重连重放过期请求） */
  round: number;
  /** 发起操作的目标参战者（必须是对应玩家绑定角色的 PC） */
  combatantId: string;
  /** 玩家提交时最后收到的 combat.delta seq，DM 端比对当前 seq 检测过期状态 */
  baseSeq: number;
  action: TurnCommitPayload;
}

export interface PlayerActionResult {
  requestId: string;
  accepted: boolean;
  /** 拒绝原因（accepted=false 时给玩家端展示） */
  reason?: string;
}

// ======================
// combat.delta payload（v1）
// ======================
// 服务端（realtime Worker）对 payload 完全透传，不解析内容——协议演进只涉及 DM 发送方
// 与玩家接收方两端，此处是唯一事实源。payload 是「幂等快照」而非细粒度补丁：
// 每条消息自包含完整观战投影，接收方整体替换状态，无 diff/合并逻辑，断线重连
// （snapshot.request 补最近 delta）后直接取最后一条即恢复到最新。

export interface RosterHandInfo {
  name: string;
  /** ready 待用 / action 动作中 / unavailable 不可用 */
  state: string;
}

export interface RosterTurnTodo {
  name: string;
  typeLabel: string;
  executed: boolean;
}

/** 参战者活跃状态投影条目（全量透传，默认可见性由玩家端渲染层决定） */
export interface RosterStatusEntry {
  definitionId: string;
  /** 状态名（statusLibrary 注册名） */
  name: string;
  /** 躲藏实例的隐匿总值（statusManager metadata.stealthTotal）；仅 hidden 等携带该元数据的状态存在 */
  stealthTotal?: number;
  /** 躲藏实例的未察觉观察者 ID 列表（per-observer 可见性）；缺省 = legacy 全局隐藏 */
  unseenBy?: string[];
}

export interface CombatRosterEntry {
  id: string;
  name: string;
  isPc: boolean;
  hp: number;
  maxHp: number;
  tempHp: number;
  ac: number | null;
  initiative: number;
  downed: boolean;
  incapacitated: boolean;
  concentrating: boolean;
  dead: boolean;
  /** PC 关联角色卡 ID：玩家端配合「我的绑定角色」识别自身参战者 */
  characterId?: string | null;
  /** 战斗层手持（武器名已解析；仅公开桌面信息，无背包明细） */
  heldLeft?: RosterHandInfo | null;
  heldRight?: RosterHandInfo | null;
  /** 放映模式剩余动作（模拟模式数值无意义，玩家端按 turn.playback 显示） */
  actions?: number;
  bonusActions?: number;
  /** 战斗速度（尺，含种族/装备修正前的基准）；0/缺省 = 不追踪移动力 */
  speed?: number;
  /** 速度修正（尺） */
  speedModifier?: number;
  /** 本回合已消耗移动力（尺） */
  movementUsed?: number;
  /** 疾走获得的额外移动力（尺） */
  dashExtraMovement?: number;
  concentration?: { spellName: string; startedRound: number } | null;
  deathSaves?: { failures: number; successes: number } | null;
  /** 回合待办摘要（该参战者相关的持续效果提醒） */
  todos?: RosterTurnTodo[];
  /** PC 战斗背包投影（武器/弹药/物品 + 攻击属性快照；NPC 为 null）。
   *  真实桌面玩家互相可见装备，属接受的公开语义；无价格/描述/背包外字段。 */
  inventory?: RosterInventoryItem[] | null;
  /** PC 战斗法术位视图（角色卡法术位 + 战斗消耗漏斗后的真实可用数；NPC 或无法术位为 null） */
  spellSlots?: RosterSpellSlot[] | null;
  /** PC 主动技能（角色卡 features 按作用方式派生，含池量漏斗实时值；NPC 为 null） */
  activeFeatures?: RosterActiveFeature[] | null;
  /** PC 可施法术列表（角色卡法术名解析模板库所得；NPC 或无法术为 null） */
  spells?: RosterSpellEntry[] | null;
  /** 活跃状态全量投影（含 hidden；玩家端表格默认不渲染 hidden，自己的 PC 可见隐匿总值） */
  statuses?: RosterStatusEntry[];
  /** 未决反应机会（仅未消费）：玩家端按本人参战者过滤后渲染反应弹窗 */
  pendingReactions?: ReactionPrompt[];
  /** 召唤物：召唤者参战者 id（非召唤物缺省） */
  summonedBy?: string;
  /** 召唤物控制方：player=玩家施法者驱动，dm=DM 驱动 */
  controller?: 'player' | 'dm';
  /** 召唤物整组 id（一次施法共享） */
  summonGroupId?: string;
}

/** 主动技能投影条目（玩家端主动技能按钮所需最小集，含池量与动作成本） */
export interface RosterActiveFeature {
  name: string;
  description: string;
  /** 施法形态：动作消耗依据 */
  activation: 'action' | 'bonus' | 'reaction' | 'free';
  /** 资源模型：pool=池消耗 / toggle=状态切换 / manual=手动裁定 */
  resource: 'pool' | 'toggle' | 'manual';
  /** 池键（resource=pool 时存在）；feature:<名> 口径 */
  poolKey?: string;
  /** 池可用数（漏斗后实时值；resource=pool 时存在） */
  poolLeft?: number;
  /** 池满量 */
  poolMax?: number;
  /** 单次消耗量 */
  cost?: number;
  /** 不可用（池耗尽等）：按钮禁用 */
  disabled?: boolean;
}

/** 战斗法术投影条目（玩家施法表单所需最小集） */
export interface RosterSpellEntry {
  id: string;
  name: string;
  level: number;
  castingTime: string;
  concentration?: boolean;
  damageType?: string;
}

/** 战斗中法术位视图条目（used/max 为漏斗后实时值） */
export interface RosterSpellSlot {
  level: number;
  label: string;
  used: number;
  max: number;
}

/** 战斗背包物品投影的攻击属性快照（角色卡 attacks 按武器名匹配所得） */
export interface RosterInventoryAttack {
  damage: string;
  damageType: string;
  properties: string[];
  /** 近战/远程类目（Ranged = 远程武器） */
  subtype?: string;
  normalRange?: number;
  maxRange?: number;
  /** 多用属性双手伤害骰 */
  twoHandedDamage?: string;
  /** 装填属性：当前弹匣状态 */
  loaded?: boolean;
}

export interface RosterInventoryItem {
  /** 战斗背包实例 ID（= Equipment.childId || id） */
  childId: string;
  name: string;
  quantity: number;
  /** 装备类目（武器/防具/弹药/杂项…），背包分页分组显示用 */
  category?: string;
  /** 魔法加值（+1/+2/+3 武器），玩家端攻击加值计算用 */
  magicBonus?: number;
  /** 武器攻击属性；弹药/普通物品为 null */
  attack: RosterInventoryAttack | null;
}

export interface CombatTurnState {
  round: number;
  combatantId: string | null;
  playback: boolean;
  /** 放映已暂停（资源不生效；玩家端据此刻画 HUD 与移动范围） */
  paused?: boolean;
}

/** 沙盘观战投影：棋子/物品/墙体/地形区域；不含 equipmentData（背包隐私）与移动历史等 DM 侧数据 */
export interface BoardProjection {
  size: 'small' | 'medium' | 'large';
  tokens: { combatantId: string; col: number; row: number }[];
  items: { id: string; col: number; row: number; name: string }[];
  /** 被涂白的格子（边界墙），格式 "col,row" */
  painted: string[];
  zones: { id: string; cells: string[]; color: string; label: string; type: 'fire' | 'poison' | 'difficult' | 'custom' }[];
}

/** 先攻表格投影：数组下标即轮次（0 = 第 1 轮），每行是 { 参战者ID: 行动文本 }。
 *  行动文本与 DM 侧 InitiativeTable 格子同源（含「被突袭」占位），无隐私字段。 */
export type RoundsProjection = { [combatantId: string]: string }[];

export interface CombatDeltaPayload {
  v: 1;
  recordId: string;
  title: string;
  /** 广播时刻（DM 端时钟，毫秒），仅用于展示排序 */
  at: number;
  /** 参战者观战投影：只含观战字段，无背包/属性/装备变更等隐私与冗余 */
  roster: CombatRosterEntry[];
  /** 当前回合；模拟模式或未开始放映时为 null */
  turn: CombatTurnState | null;
  /** 沙盘投影；DM 未建沙盘时为 null */
  board: BoardProjection | null;
  /** 先攻表格：仅在放映中（turn 非 null）随快照下发，非放映时空数组（玩家端据此清空） */
  rounds: RoundsProjection;
  /** DM 明细表格（rounds 的平行通道，含目标名/隐匿值等机密细节）：透传下发，玩家端默认渲染 rounds 通道 */
  roundsDm?: RoundsProjection;
  /** 战斗事件流（最近 50 条）：驱动回合摘要与动画；玩家端按 id 去重增量播放 */
  events?: CombatEvent[];
}
