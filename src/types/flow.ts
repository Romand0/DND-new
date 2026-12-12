// D&D DSL 可视化编译器 —— 流程编排类型定义
// 把游戏机制过程编码为可视化流程图，节点=环节，边=衔接关系

import type { Spell } from './spell';
import type { DamageSource } from './damage';
import type { Combatant, EffectLanding } from './combat';
import type { FlowScript } from './flowScript';

// ======================
// 一、节点（Node）—— 游戏环节的原子单元
// ======================

/** 节点类型枚举：每个环节有唯一的语义标签 */
export type FlowNodeType =
  | 'cast_start'          // 【重构】施法开始（包含前置检查）
  | 'select_target'       // 目标指定
  | 'saving_throw'        // 豁免检定
  | 'attack_roll'         // 法术攻击检定
  | 'condition_branch'    // 条件分支
  | 'apply_effect'        // 效果分配（伤害/治疗/状态）
  | 'scaled_effect'       // 分级效果（按施法者等级/法术环位取值，戏法缩放与升环施法）
  | 'concentration_check' // 专注检定
  | 'cast_end'            // 法术结束/结算
  | 'custom';             // 自定义节点（开放扩展）

/** 节点在画布上的位置 */
export interface FlowNodePosition {
  x: number;
  y: number;
}

/** 单个节点定义 */
export interface FlowNodeDef {
  id: string;                        // 节点唯一 ID（如 "start" / "check_verbal"）
  type: FlowNodeType;                // 节点语义类型
  label: string;                     // 显示名称（如 "施法开始"）
  position?: FlowNodePosition;        // 画布坐标（可选，缺失时编辑器自动布局）
  config?: Record<string, any>;      // 节点配置（如 range: 60, component: "verbal"）
  notes?: string;                    // 用户备注（自由文本）
}

/** 节点分组接口 */
export interface NodeGroup {
  id: string;                        // 分组唯一ID
  nodes: FlowNodeDef[];              // 分组内的节点列表
  edges: FlowEdgeDef[];              // 分组内的边列表
  isIsolated: boolean;               // 是否为孤立节点组
}

// ======================
// 二、边（Edge）—— 节点之间的衔接关系
// ======================

/** 触发时机：决定何时从上游节点跳转到下游 */
export type EdgeTrigger =
  | 'on_complete'   // 上游完成后无条件触发（默认）
  | 'on_success'    // 上游成功时触发
  | 'on_failure'    // 上游失败时触发
  | 'on_partial'    // 上游部分成功时触发
  | 'on_true'       // 条件分支 true 分支
  | 'on_false';     // 条件分支 false 分支

/** 单条边定义 */
export interface FlowEdgeDef {
  id: string;                        // 边唯一 ID
  from: string;                      // 上游节点 ID
  to: string;                        // 下游节点 ID
  trigger: EdgeTrigger;              // 触发时机
  label?: string;                    // 显示标签（如 "成功" / "失败"）
  dataMap?: Record<string, string>;  // 数据映射：上游输出 → 下游输入（如 { "failed_targets": "input_targets" }）
  condition?: string;                // 可选守卫条件（如 "target.currentHp > 0"）
  config?: Record<string, any>;      // 边配置（新增）
}

// ==================== FlowDefinition 变更 ====================

/** 流程定义：一段完整的游戏机制编码 */
export interface FlowDefinition {
  id: string;                        // 流程唯一 ID（如 spell:power_word_kill）
  name: string;                      // 流程名称（如 "圣言术"）
  description?: string;              // 流程描述
  nodes: FlowNodeDef[];              // 节点列表
  edges: FlowEdgeDef[];              // 边列表
  /** 脚本树（Scratch 式积木模型）：编辑器唯一读写格式，发布时编译为 nodes/edges */
  script?: FlowScript;
  tags?: string[];                   // 标签（用于检索和分类）
  version?: number;                  // 版本号（迭代管理）
  status?: 'draft' | 'published';    // 流程状态（草稿或已发布）
  createdAt?: number;                // 创建时间戳
  updatedAt?: number;                // 更新时间戳
  /** 正式发布版本号（0 = 未发布/纯草稿） */
  publishedVersion?: number;
  /** 最近一次发布的时间戳（null = 从未发布） */
  publishedAt?: number | null;
  /** 绑定的法术数量 */
  bindingsCount?: number;
  /** 流程类别（spell / class_features / custom） */
  category?: FlowCategory;
  /** 法术ID，直接绑定到流程级别 */
  spellId?: string;
  /** 效果落地路由覆盖（缺省按「有 flow = auto」推导；可显式注册 hybrid/dm） */
  effectLanding?: EffectLanding;
  /** 原始存储数据（后端返回时附带） */
  data?: any;
  // ---- 删除 ----
  // 不再需要用 updatedAt vs publishedAt 推断脏状态
}

// ======================
// 流程类别与合格 ID
// ======================

/** 流程类别枚举 */
export type FlowCategory = 'spell' | 'class_features' | 'custom';

/** 类别预设表 —— 供 UI 下拉选择 */
export const FLOW_CATEGORIES: { value: FlowCategory; label: string; desc: string }[] = [
  { value: 'spell',          label: '法术',     desc: '法术流程（fireball / power_word_kill）' },
  { value: 'class_features', label: '职业特性', desc: '职业特性流程（rage / sneak_attack）' },
  { value: 'custom',         label: '自定义',   desc: '其他机制流程' },
];

/** 合格 ID 前缀映射：类别 → DSL 前缀 */
const CATEGORY_PREFIX: Record<FlowCategory, string> = {
  spell: 'spell',
  class_features: 'class_features',
  custom: 'custom',
};

/** 解析合格 ID：spell:fireball → { category: 'spell', slug: 'fireball' } */
export function parseFlowId(id: string): { category: FlowCategory; slug: string } {
  const idx = id.indexOf(':');
  if (idx === -1) {
    // 旧格式（flow-xxxx）兼容：归为 custom，整串作 slug
    return { category: 'custom', slug: id };
  }
  const raw = id.substring(0, idx);
  const slug = id.substring(idx + 1);
  const category = FLOW_CATEGORIES.some(c => c.value === raw) ? (raw as FlowCategory) : 'custom';
  return { category, slug };
}

/** 构建合格 ID → "spell:fireball" 或 "spell:power_word_kill"
 * 轻洗策略：仅修空格和连续下划线，保留中文/连字符等 */
export function buildFlowId(category: FlowCategory, slug: string): string {
  const prefix = CATEGORY_PREFIX[category];
  const safeSlug = slug.trim()
    .replace(/\s+/g, '_')            // 空格 → 下划线
    .replace(/_+/g, '_')             // 连续下划线合并
    .replace(/^_+|_+$/g, '');        // 去首尾下划线
  return safeSlug ? `${prefix}:${safeSlug}` : `${prefix}:unnamed`;
}

/** 名称 → slug 建议（仅用于新建流程的默认值，不强制） */
export function nameToSlug(name: string): string {
  return name.trim().replace(/\s+/g, '_') || 'unnamed';
}

/**
 * 确保节点坐标：缺失时按节点在边图中的层级做简单网格布局
 * @param flow 流程定义
 * @param options 布局选项
 * @returns 带坐标的流程定义（原对象被修改）
 */
export function ensureNodePositions(
  flow: FlowDefinition,
  options: {
    startX?: number;
    startY?: number;
    spacingX?: number;
    spacingY?: number;
    columns?: number;
  } = {}
): FlowDefinition {
  const {
    startX = 100,
    startY = 100,
    spacingX = 200,
    spacingY = 150,
    columns = 3
  } = options;

  // 如果所有节点都有坐标，直接返回
  const hasAllPositions = flow.nodes.every(node => 
    node.position && typeof node.position.x === 'number' && typeof node.position.y === 'number'
  );
  if (hasAllPositions) return flow;

  // 计算节点拓扑层级
  const { levels } = computeNodeLevels(flow);
  
  // 按层级分配坐标
  const nodePositions = new Map<string, FlowNodePosition>();
  
  levels.forEach((levelNodes, levelIndex) => {
    const rowY = startY + levelIndex * spacingY;
    levelNodes.forEach((nodeId, nodeIndex) => {
      const colX = startX + (nodeIndex % columns) * spacingX;
      nodePositions.set(nodeId, { x: colX, y: rowY });
    });
  });

  // 更新节点坐标
  flow.nodes = flow.nodes.map(node => {
    const position = nodePositions.get(node.id) || node.position || { x: startX, y: startY };
    return { ...node, position };
  });

  return flow;
}

/**
 * 计算节点拓扑层级：入口节点为第0层，按边关系递推
 */
function computeNodeLevels(flow: FlowDefinition): { levels: string[][]; nodeLevels: Map<string, number> } {
  const nodeIds = new Set(flow.nodes.map(n => n.id));
  const edges = flow.edges.filter(e => nodeIds.has(e.from) && nodeIds.has(e.to));
  
  // 构建邻接表
  const graph = new Map<string, string[]>();
  const reverseGraph = new Map<string, string[]>();
  
  flow.nodes.forEach(node => {
    graph.set(node.id, []);
    reverseGraph.set(node.id, []);
  });
  
  edges.forEach(edge => {
    graph.get(edge.from)!.push(edge.to);
    reverseGraph.get(edge.to)!.push(edge.from);
  });
  
  // 找入口节点（无入边的节点）
  const inDegree = new Map<string, number>();
  nodeIds.forEach(id => inDegree.set(id, 0));
  
  edges.forEach(edge => {
    inDegree.set(edge.to, (inDegree.get(edge.to) || 0) + 1);
  });
  
  const entryNodes = Array.from(nodeIds).filter(id => inDegree.get(id) === 0);
  
  // BFS 计算层级
  const levels: string[][] = [];
  const nodeLevels = new Map<string, number>();
  const queue: string[] = entryNodes.map(id => {
    nodeLevels.set(id, 0);
    return id;
  });
  
  if (queue.length > 0) {
    levels.push(queue);
  }
  
  while (queue.length > 0) {
    const currentLevel = queue.length;
    const nextLevel: string[] = [];
    
    for (let i = 0; i < currentLevel; i++) {
      const nodeId = queue[i];
      const neighbors = graph.get(nodeId) || [];
      
      neighbors.forEach(neighborId => {
        // 避免重复添加和循环
        if (!nodeLevels.has(neighborId)) {
          nodeLevels.set(neighborId, nodeLevels.get(nodeId)! + 1);
          nextLevel.push(neighborId);
        }
      });
    }
    
    if (nextLevel.length > 0) {
      levels.push(nextLevel);
      queue.splice(0, currentLevel);
      queue.push(...nextLevel);
    } else {
      break;
    }
  }
  
  // 处理孤立节点（未在 BFS 中到达的节点）
  const isolatedNodes = Array.from(nodeIds).filter(id => !nodeLevels.has(id));
  if (isolatedNodes.length > 0) {
    levels.push(isolatedNodes);
  }
  
  return { levels, nodeLevels };
}

// ======================
// 四、节点类型元信息（注册中心用）
// ======================

/** 节点类型的元信息：用于左侧面板展示和拖放 */
export interface NodeTypeMeta {
  type: FlowNodeType;
  label: string;                     // 显示名称
  description: string;              // 功能描述
  category: string;                  // 分类（如 "核心环节" / "检定" / "效果"）
  color: string;                      // 节点颜色（CSS 类或 hex）
  defaultConfig?: Record<string, any>; // 默认配置
  icon?: string;                     // 图标标识（可选）
}

/** 节点类型注册表 —— 内置环节库 */
export const NODE_TYPE_REGISTRY: NodeTypeMeta[] = [
  {
    type: 'cast_start',
    label: '施法开始',
    description: '【重构】智能施法开始，包含前置检查功能',
    category: '核心环节',
    color: '#6366f1',
    defaultConfig: {
      autoChecks: {
        components: true,
        range: true,
        time: true
      }
    },
    icon: 'zap',
  },
  {
    type: 'select_target',
    label: '目标指定',
    description: '选择法术目标（自身/单体/多体/区域）',
    category: '核心环节',
    color: '#ec4899',
    defaultConfig: { mode: 'single', maxCount: 1 },
    icon: 'mouse-pointer',
  },
  {
    type: 'saving_throw',
    label: '豁免检定',
    description: '目标进行属性豁免检定（力/敏/体/智/感/魅）',
    category: '检定',
    color: '#f59e0b',
    defaultConfig: { ability: 'dexterity', dc: '${caster.spellSaveDc}' },
    icon: 'shield',
  },
  {
    type: 'attack_roll',
    label: '法术攻击',
    description: '施法者进行法术攻击检定（对抗目标 AC）',
    category: '检定',
    color: '#f97316',
    defaultConfig: {},
    icon: 'zap',
  },
  {
    type: 'condition_branch',
    label: '条件分支',
    description: '根据条件分流到不同分支（如 HP 阈值、豁免成败）',
    category: '控制流',
    color: '#10b981',
    defaultConfig: { condition: 'target.currentHp <= 100' },
    icon: 'git-branch',
  },
  {
    type: 'apply_effect',
    label: '效果分配',
    description: '应用伤害/治疗/状态效果到目标',
    category: '效果',
    color: '#ef4444',
    defaultConfig: { effectType: 'damage', value: '8d6' },
    icon: 'heart',
  },
  {
    type: 'scaled_effect',
    label: '分级效果',
    description: '按施法者角色等级或法术环位自动取值的伤害/治疗（戏法缩放、升环施法，替代条件分支链）',
    category: '效果',
    color: '#d946ef',
    defaultConfig: {
      scaleBy: 'caster_level',
      tiers: [
        { level: 17, value: '4d4' },
        { level: 11, value: '3d4' },
        { level: 5, value: '2d4' },
        { level: 1, value: '1d4' },
      ],
      effectType: 'damage',
      damageType: '',
    },
    icon: 'trending-up',
  },
  {
    type: 'concentration_check',
    label: '专注检定',
    description: '施法者进行专注豁免（体质检定 vs DC 10 或伤害半数）',
    category: '检定',
    color: '#06b6d4',
    defaultConfig: {},
    icon: 'shield',
  },
  {
    type: 'cast_end',
    label: '施法结束',
    description: '结算最终状态，写日志，释放临时资源',
    category: '核心环节',
    color: '#64748b',
    defaultConfig: {},
    icon: 'skull',
  },
  {
    type: 'custom',
    label: '自定义节点',
    description: '开放扩展的自定义逻辑节点',
    category: '扩展',
    color: '#6b7280',
    defaultConfig: { code: '' },
    icon: 'zap',
  },
];

// ===== 节点配置 Schema：中文标签 + 控件类型 + 候选选项 =====

/** 字段输入控件类型 */
export type ConfigFieldType =
  | 'select'      // 下拉单选（中文 → DSL 值）
  | 'number'      // 数字输入
  | 'text'        // 自由文本
  | 'dice'        // 骰子表达式（如 8d6）
  | 'template'    // 模板变量（如 ${caster.spellSaveDc}）
  | 'boolean'     // 布尔开关（勾选框）
  | 'object'      // 嵌套配置对象（递归渲染子字段）
  | 'array'       // 对象数组（递归渲染子字段为行，可增删行）
  | 'spellPicker'; // 法术选择器（集成 SpellPicker 组件）

/** 下拉选项：中文标签 → DSL 值 */
export interface SelectOption {
  label: string;   // 用户看到的中文
  value: string;   // 存入 config 的 DSL 编码
}

/** 字段可见性条件：基于同节点 config 的某个键做静态判断 */
export interface ConfigFieldVisibility {
  key?: string;
  equals?: unknown;
  in?: unknown[];
  notEquals?: unknown;
  truthy?: boolean;
  /** 同时满足多个条件 */
  allOf?: ConfigFieldVisibility[];
}

/** 单个配置字段的 Schema */
export interface ConfigFieldSchema {
  key: string;                    // config 中的键名（DSL 层）
  label: string;                  // 中文标签（展示层）
  type: ConfigFieldType;          // 控件类型
  options?: SelectOption[];       // select 候选列表
  placeholder?: string;           // 输入提示
  required?: boolean;             // 是否必填
  /** 空串视为合法值（如 saving_throw.dc 留空 = 施法者法术豁免 DC） */
  allowEmpty?: boolean;
  defaultValue?: any;             // 默认值
  children?: ConfigFieldSchema[]; // object 类型的子字段
  description?: string;           // 字段说明（仅展示，不入 config）
  /** 指向同层级中存储法术回填摘要的 key */
  spellSummaryKey?: string;
  hidden?: boolean;               // 是否隐藏字段（不渲染控件）
  /** 条件可见：不满足时编辑器不渲染、发布校验不要求必填 */
  visibleWhen?: ConfigFieldVisibility;
}

/** 判断字段在给定节点 config 下是否可见；缺省条件视为始终可见 */
export function isConfigFieldVisible(
  field: ConfigFieldSchema,
  config?: Record<string, any>,
): boolean {
  if (field.hidden) return false;
  const condition = field.visibleWhen;
  if (!condition) return true;
  if (Array.isArray(condition.allOf) && !condition.allOf.every(c => isConfigFieldVisible({ key: '', label: '', type: 'text', visibleWhen: c }, config))) {
    return false;
  }
  if (!condition.key) return true;
  const value = config?.[condition.key];
  if (Array.isArray(condition.in)) return condition.in.includes(value);
  if ('equals' in condition) return value === condition.equals;
  if ('notEquals' in condition) return value !== condition.notEquals;
  if (typeof condition.truthy === 'boolean') return Boolean(value) === condition.truthy;
  return true;
}

/** 节点类型 → 配置字段列表 */
export const NODE_CONFIG_SCHEMA: Record<FlowNodeType, ConfigFieldSchema[]> = {
  // ── 核心环节 ──
  cast_start: [
    {
      key: 'autoChecks',
      label: '自动检查',
      type: 'object',
      children: [
        {
          key: 'components',
          label: '法术成分检查',
          type: 'boolean',
          defaultValue: true,
          spellSummaryKey: 'componentsDetail',
        },
        {
          key: 'range',
          label: '施法距离检查',
          type: 'boolean',
          defaultValue: true,
          spellSummaryKey: 'rangeDetail',
        },
        {
          key: 'time',
          label: '施法时间检查',
          type: 'boolean',
          defaultValue: true,
          spellSummaryKey: 'timeDetail',
        },
        // 以下三个是只读回填字段，不渲染控件，仅作为摘要数据源
        { key: 'componentsDetail', label: '成分详情', type: 'text', defaultValue: '', hidden: true },
        { key: 'rangeDetail',      label: '射程详情', type: 'text',   defaultValue: '', hidden: true },
        { key: 'timeDetail',       label: '时间详情', type: 'text',   defaultValue: '', hidden: true },
      ],
    },
    {
      key: 'overrideComponents',
      label: '手动成分覆盖',
      type: 'text',
      placeholder: '如 "verbal,somatic"',
      description: '留空则使用法术默认成分要求',
      defaultValue: '',
    },
    {
      key: 'overrideRange',
      label: '手动射程覆盖',
      type: 'number',
      placeholder: '留空则使用法术默认射程',
      defaultValue: null,
    },
    {
      key: 'overrideTime',
      label: '手动施法时间覆盖',
      type: 'select',
      options: [
        { label: '1 动作', value: '1 action' },
        { label: '1 附赠动作', value: '1 bonus action' },
        { label: '1 反应', value: '1 reaction' },
        { label: '1 分钟', value: '1 minute' },
        { label: '10 分钟', value: '10 minutes' },
        { label: '1 小时', value: '1 hour' },
      ],
      placeholder: '留空则使用法术默认施法时间',
      defaultValue: null,
    },
  ],
  select_target: [
    {
      key: 'mode',
      label: '目标模式',
      type: 'select',
      required: true,
      options: [
        { label: '自身', value: 'self' },
        { label: '单体', value: 'single' },
        { label: '多体', value: 'multi' },
        { label: '区域', value: 'area' },
      ],
      defaultValue: 'single',
    },
    {
      key: 'maxCount',
      label: '最大目标数',
      type: 'number',
      required: true,
      placeholder: '多体模式时生效',
      defaultValue: 1,
    },
    {
      key: 'areaMode',
      label: '区域效应类别',
      type: 'select',
      required: false,
      options: [
        { label: '群体效果（锁定范围内所有参战者）', value: 'group' },
        { label: '区域效果（生成法术区域）', value: 'zone' },
        { label: '群体 + 区域（先锁定再落区域）', value: 'both' },
      ],
      defaultValue: 'group',
      description: '群体 = 范围内参战者自动成为目标，走后续效果节点；区域 = 只生成沙盘法术区域（配合「效果分配→地形区域」的 zoneCellsFromArea 使用）',
      visibleWhen: { key: 'mode', equals: 'area' },
    },
  ],
  cast_end: [],

  // ── 检定 ──
  saving_throw: [
    {
      key: 'ability',
      label: '豁免属性',
      type: 'select',
      required: true,
      options: [
        { label: '力量', value: 'strength' },
        { label: '敏捷', value: 'dexterity' },
        { label: '体质', value: 'constitution' },
        { label: '智力', value: 'intelligence' },
        { label: '感知', value: 'wisdom' },
        { label: '魅力', value: 'charisma' },
      ],
      defaultValue: 'dexterity',
    },
    {
      key: 'dc',
      label: '难度等级 (DC)',
      type: 'template',
      required: true,
      allowEmpty: true,
      placeholder: '留空 = 施法者法术豁免 DC；或固定值 15',
      defaultValue: '',
    },
  ],
  attack_roll: [
    {
      key: 'segments',
      label: '攻击段数（射线）',
      type: 'number',
      required: false,
      defaultValue: 1,
      placeholder: '默认 1 段',
      description: '每个目标独立进行的攻击次数（多段射线如灼热射线/魔能爆）；逐段投 d20，命中段数决定伤害段数',
    },
    {
      key: 'segmentScale',
      label: '段数随什么增长',
      type: 'select',
      required: false,
      options: [
        { label: '固定段数', value: 'none' },
        { label: '随法术位（升环 +段）', value: 'spell_level' },
        { label: '随施法者等级（戏法档位）', value: 'caster_level' },
      ],
      defaultValue: 'none',
      visibleWhen: { key: 'segments', notEquals: 1 },
      description: 'spell_level：灼热射线升环 +段；caster_level：魔能爆按角色等级档位增段',
    },
    {
      key: 'segmentBaseLevel',
      label: '段数基准环位',
      type: 'number',
      required: false,
      defaultValue: 1,
      visibleWhen: { key: 'segmentScale', equals: 'spell_level' },
    },
    {
      key: 'segmentPerLevel',
      label: '每环增加段数',
      type: 'number',
      required: false,
      defaultValue: 1,
      visibleWhen: { key: 'segmentScale', equals: 'spell_level' },
    },
    {
      key: 'segmentCasterTiers',
      label: '等级段数档位',
      type: 'text',
      required: false,
      placeholder: '如 5:2,11:3,17:4（达到该等级用对应段数）',
      defaultValue: '',
      visibleWhen: { key: 'segmentScale', equals: 'caster_level' },
    },
  ],
  concentration_check: [],

  // ── 控制流 ──
  condition_branch: [
    {
      key: 'condition',
      label: '分支条件',
      type: 'template',
      required: true,
      placeholder: '如 target.currentHp <= 100',
      defaultValue: 'target.currentHp <= 100',
    },
  ],

  // ── 效果 ──
  apply_effect: [
    {
      key: 'effectType',
      label: '效果类型',
      type: 'select',
      required: true,
      options: [
        { label: '伤害',     value: 'damage' },
        { label: '治疗',     value: 'healing' },
        { label: '状态附加', value: 'status' },
        { label: '检定奖惩', value: 'check_modifier' },
        { label: '优劣势', value: 'advantage' },
        { label: '武器增益', value: 'weapon_buff' },
        { label: '地形区域', value: 'zone' },
        { label: '强制位移', value: 'forced_move' },
        { label: '移除状态', value: 'remove_status' },
        { label: '临时生命', value: 'temp_hp' },
        { label: '回满生命', value: 'full_heal' },
        { label: '治疗池分配', value: 'healing_pool' },
        { label: '召唤', value: 'summon' },
      ],
      defaultValue: 'damage',
    },
    // ── 通用状态挂载（effectType='status'；statusId 非空时优先于伤害修饰）──
    {
      key: 'statusId',
      label: '状态库 ID',
      type: 'text',
      required: false,
      placeholder: '如 restrained / blinded / frightened；留空则按下方伤害修饰配置',
      description: '填写状态库定义 ID 时挂载该状态；持续回合与重复豁免见下方字段',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'statusTickExpr',
      label: '每回合伤害骰式',
      type: 'dice',
      required: false,
      placeholder: '如 1d6；留空 = 无持续伤害',
      description: '目标在指定时机（回合开始/结束）受到该伤害，同回合只结算一次',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'statusTickDamageType',
      label: '每回合伤害类型',
      type: 'select',
      required: false,
      options: [
        { label: '沿用法术（留空）', value: '' },
        { label: '火焰', value: '火焰' },
        { label: '寒冷', value: '寒冷' },
        { label: '闪电', value: '闪电' },
        { label: '强酸', value: '强酸' },
        { label: '毒素', value: '毒素' },
        { label: '力场', value: '力场' },
        { label: '黯蚀', value: '黯蚀' },
        { label: '光耀', value: '光耀' },
        { label: '心灵', value: '心灵' },
        { label: '雷鸣', value: '雷鸣' },
        { label: '穿刺', value: '穿刺' },
        { label: '挥砍', value: '挥砍' },
        { label: '钝击', value: '钝击' },
      ],
      defaultValue: '',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'statusTickTiming',
      label: '持续伤害时机',
      type: 'select',
      required: false,
      options: [
        { label: '目标回合结束', value: 'turn_end' },
        { label: '目标回合开始', value: 'turn_start' },
      ],
      defaultValue: 'turn_end',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'statusSaveAbility',
      label: '重复豁免属性',
      type: 'select',
      required: false,
      options: [
        { label: '不重复豁免', value: '' },
        { label: '力量', value: 'strength' },
        { label: '敏捷', value: 'dexterity' },
        { label: '体质', value: 'constitution' },
        { label: '智力', value: 'intelligence' },
        { label: '感知', value: 'wisdom' },
        { label: '魅力', value: 'charisma' },
      ],
      defaultValue: '',
      description: '目标每回合在持续伤害时机自动豁免；成功按「豁免成功结束状态」处理',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'statusSaveDC',
      label: '重复豁免 DC',
      type: 'number',
      required: false,
      placeholder: '留空 = 当前流程法术豁免 DC',
      defaultValue: null,
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'statusSaveEnds',
      label: '豁免成功结束状态',
      type: 'boolean',
      required: false,
      defaultValue: true,
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'statusSaveFailExpr',
      label: '豁免失败伤害骰式',
      type: 'dice',
      required: false,
      placeholder: '如 4d10；留空 = 失败不额外伤害',
      description: '每次重复豁免失败时立即结算的伤害（如魅影杀手 4d10 心灵）',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'statusSaveFailDamageType',
      label: '豁免失败伤害类型',
      type: 'select',
      required: false,
      options: [
        { label: '心灵', value: '心灵' },
        { label: '火焰', value: '火焰' },
        { label: '寒冷', value: '寒冷' },
        { label: '闪电', value: '闪电' },
        { label: '强酸', value: '强酸' },
        { label: '毒素', value: '毒素' },
        { label: '黯蚀', value: '黯蚀' },
        { label: '光耀', value: '光耀' },
        { label: '雷鸣', value: '雷鸣' },
        { label: '穿刺', value: '穿刺' },
        { label: '挥砍', value: '挥砍' },
        { label: '钝击', value: '钝击' },
      ],
      defaultValue: '心灵',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    // ── 可重复动作（附赠治疗 / 动作续伤）──
    {
      key: 'repeatActionType',
      label: '重复动作类型',
      type: 'select',
      required: false,
      options: [
        { label: '不可重复', value: '' },
        { label: '附赠动作', value: 'bonus' },
        { label: '动作', value: 'action' },
      ],
      defaultValue: '',
      description: '持有者可在自己回合消耗对应动作触发一次重复效果',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'repeatActionName',
      label: '重复动作名称',
      type: 'text',
      required: false,
      placeholder: '如 活力灵光治疗 / 巫术箭续伤',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'repeatActionEffect',
      label: '重复效果类型',
      type: 'select',
      required: false,
      options: [
        { label: '治疗', value: 'healing' },
        { label: '伤害', value: 'damage' },
      ],
      defaultValue: 'healing',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'repeatActionExpr',
      label: '重复效果骰式',
      type: 'dice',
      required: false,
      placeholder: '如 2d6 / 1d12',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'repeatActionBaseLevel',
      label: '重复效果基准环位',
      type: 'number',
      required: false,
      placeholder: '留空 = 不升环',
      description: '搭配下方每级骰式，按施法位环级提高重复效果',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'repeatActionPerLevelDice',
      label: '重复效果每级骰式',
      type: 'dice',
      required: false,
      placeholder: '如 1d6',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'repeatActionDamageType',
      label: '重复伤害类型',
      type: 'select',
      required: false,
      options: [
        { label: '沿用法术（留空）', value: '' },
        { label: '火焰', value: 'fire' },
        { label: '寒冷', value: 'cold' },
        { label: '闪电', value: 'lightning' },
        { label: '酸蚀', value: 'acid' },
        { label: '毒素', value: 'poison' },
        { label: '力场', value: 'force' },
        { label: '黯蚀', value: 'necrotic' },
        { label: '光耀', value: 'radiant' },
        { label: '心灵', value: 'psychic' },
        { label: '雷鸣', value: 'thunder' },
      ],
      defaultValue: '',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'repeatAuraFeet',
      label: '可选目标范围（尺）',
      type: 'number',
      required: false,
      placeholder: '留空/0 = 仅自身；如 30',
      description: '范围 > 0 时可对范围内其他参战者生效，否则施法者对自己生效',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'statusRemoveIds',
      label: '要移除的状态 ID',
      type: 'text',
      required: true,
      placeholder: '逗号分隔，如 blinded,deafened',
      description: 'effectType=移除状态时生效；只结束目标身上匹配的活跃实例',
      visibleWhen: { key: 'effectType', equals: 'remove_status' },
    },
    // ── 伤害 / 治疗 ──
    {
      key: 'value',
      label: '骰子表达式',
      type: 'dice',
      required: true,
      placeholder: '如 8d6、3d8+5',
      defaultValue: '8d6',
      visibleWhen: { key: 'effectType', in: ['damage', 'healing', 'temp_hp', 'healing_pool'] },
    },
    {
      key: 'damageType',
      label: '伤害类型',
      type: 'select',
      required: true,
      options: [
        { label: '火焰', value: 'fire' },
        { label: '寒冷', value: 'cold' },
        { label: '闪电', value: 'lightning' },
        { label: '酸蚀', value: 'acid' },
        { label: '毒素', value: 'poison' },
        { label: '力场', value: 'force' },
        { label: '黯蚀', value: 'necrotic' },
        { label: '光耀', value: 'radiant' },
        { label: '心灵', value: 'psychic' },
        { label: '雷鸣', value: 'thunder' },
        { label: '穿刺', value: 'piercing' },
        { label: '挥砍', value: 'slashing' },
        { label: '钝击', value: 'bludgeoning' },
      ],
      visibleWhen: { key: 'effectType', equals: 'damage' },
    },
    {
      key: 'damageTypeOptions',
      label: '可选伤害类型',
      type: 'array',
      required: false,
      description: '填写后施法者可从中选择一种；执行时覆写上方 damageType',
      visibleWhen: { key: 'effectType', equals: 'damage' },
      children: [
        {
          key: 'value',
          label: '伤害类型',
          type: 'select',
          required: true,
          options: [
            { label: '火焰', value: 'fire' },
            { label: '寒冷', value: 'cold' },
            { label: '闪电', value: 'lightning' },
            { label: '酸蚀', value: 'acid' },
            { label: '毒素', value: 'poison' },
            { label: '雷鸣', value: 'thunder' },
            { label: '光耀', value: 'radiant' },
            { label: '黯蚀', value: 'necrotic' },
            { label: '力场', value: 'force' },
            { label: '心灵', value: 'psychic' },
            { label: '穿刺', value: 'piercing' },
            { label: '挥砍', value: 'slashing' },
            { label: '钝击', value: 'bludgeoning' },
          ],
        },
        { key: 'label', label: '显示名', type: 'text', required: false },
      ],
    },
    {
      key: 'damageComponents',
      label: '多类型伤害分量',
      type: 'array',
      required: false,
      description: '填写后忽略单骰式与伤害类型；每个分量独立掷骰并分别结算抗性',
      visibleWhen: { key: 'effectType', equals: 'damage' },
      children: [
        {
          key: 'type',
          label: '伤害类型',
          type: 'select',
          required: true,
          options: [
            { label: '火焰', value: 'fire' },
            { label: '寒冷', value: 'cold' },
            { label: '闪电', value: 'lightning' },
            { label: '酸蚀', value: 'acid' },
            { label: '毒素', value: 'poison' },
            { label: '力场', value: 'force' },
            { label: '黯蚀', value: 'necrotic' },
            { label: '光耀', value: 'radiant' },
            { label: '心灵', value: 'psychic' },
            { label: '雷鸣', value: 'thunder' },
            { label: '穿刺', value: 'piercing' },
            { label: '挥砍', value: 'slashing' },
            { label: '钝击', value: 'bludgeoning' },
          ],
        },
        { key: 'value', label: '骰式', type: 'dice', required: true, placeholder: '如 2d6' },
      ],
    },
    {
      key: 'halfDamageOnSave',
      label: '豁免成功时半伤',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '读取最近一次豁免节点结果；目标豁免成功时先把每个伤害分量减半，再结算抗性',
      visibleWhen: { key: 'effectType', equals: 'damage' },
    },
    {
      key: 'noDamageOnSave',
      label: '豁免成功时免伤',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '读取最近一次豁免节点结果；目标豁免成功则完全不受伤害（多目标逐目标结算，酸液飞溅类）',
      visibleWhen: { key: 'effectType', equals: 'damage' },
    },
    {
      key: 'damageSource',
      label: '伤害来源',
      type: 'select',
      required: false,
      options: [
        { label: '自动（按法术）', value: 'auto' },
        { label: '魔法', value: 'magical' },
        { label: '非魔法', value: 'nonmagical' },
      ],
      defaultValue: 'auto',
      visibleWhen: { key: 'effectType', equals: 'damage' },
    },
    // ── 状态附加 ──
    {
      key: 'affinityKind',
      label: '伤害修饰类型',
      type: 'select',
      required: false,
      options: [
        { label: '抗性（伤害减半）', value: 'resistance' },
        { label: '免疫（伤害归零）', value: 'immunity' },
        { label: '易伤（伤害翻倍）', value: 'vulnerability' },
      ],
      defaultValue: 'resistance',
      description: '通用伤害修饰引擎；填写状态库 ID 时忽略本组修饰配置',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'damageTypes',
      label: '伤害类型列表',
      type: 'text',
      placeholder: '逗号分隔英文键，如 bludgeoning,piercing,slashing；留空 = 全部类型',
      description: '13 种 DSL 伤害类型：bludgeoning/piercing/slashing/fire/cold/lightning/acid/poison/force/necrotic/radiant/psychic/thunder',
      defaultValue: null,
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    {
      key: 'sourceKind',
      label: '来源限制',
      type: 'select',
      options: [
        { label: '不限来源', value: '' },
        { label: '仅武器攻击', value: 'weapon' },
        { label: '仅法术', value: 'spell' },
        { label: '仅效果', value: 'effect' },
      ],
      defaultValue: '',
      description: '限定伤害来源（如剑刃防护仅武器攻击）',
      visibleWhen: { key: 'effectType', equals: 'status' },
    },
    // ── 状态 / 奖惩共用的持续时间 ──
    {
      key: 'durationType',
      label: '持续时间类型',
      type: 'select',
      options: [
        { label: '按回合数', value: 'rounds' },
        { label: '直到施法者下一回合', value: 'untilCasterTurn' },
      ],
      defaultValue: 'rounds',
      description: '状态、检定奖惩与优劣势共用；模拟模式下会转为手动解除',
      visibleWhen: { key: 'effectType', in: ['status', 'check_modifier', 'advantage', 'weapon_buff'] },
    },
    {
      key: 'durationRounds',
      label: '持续回合数',
      type: 'number',
      placeholder: '0 或留空 = 直到手动解除',
      description: '>0 时按回合计时自动消退（约 6 秒/回合）',
      defaultValue: null,
      visibleWhen: {
        allOf: [
          { key: 'effectType', in: ['status', 'check_modifier', 'advantage', 'weapon_buff'] },
          { key: 'durationType', equals: 'rounds' },
        ],
      },
    },
    {
      key: 'durationTurns',
      label: '持续到第几个施法者回合',
      type: 'number',
      placeholder: '1 = 到施法者下一回合，2 = 下下回合',
      defaultValue: 1,
      visibleWhen: {
        allOf: [
          { key: 'effectType', in: ['status', 'check_modifier', 'advantage', 'weapon_buff'] },
          { key: 'durationType', equals: 'untilCasterTurn' },
        ],
      },
    },
    // ── 检定奖惩 ──
    {
      key: 'modifierMode',
      label: '奖惩方向',
      type: 'select',
      required: true,
      options: [
        { label: '奖励（加值）', value: 'bonus' },
        { label: '惩罚（减值）', value: 'penalty' },
      ],
      defaultValue: 'bonus',
      description: '奖励在检定值上加，惩罚在检定值上减',
      visibleWhen: { key: 'effectType', equals: 'check_modifier' },
    },
    {
      key: 'modifierDice',
      label: '奖惩骰式',
      type: 'dice',
      required: false,
      placeholder: '如 1d4；留空 = 无骰仅固定值',
      description: '每次触发检定额外投掷并计入的骰子（如祝福术 1d4）',
      defaultValue: '1d4',
      visibleWhen: { key: 'effectType', equals: 'check_modifier' },
    },
    {
      key: 'modifierFlat',
      label: '固定加值',
      type: 'number',
      required: false,
      placeholder: '如 1；可留空',
      description: '与奖惩骰式同时生效（如 1d4+1 的 +1）',
      defaultValue: null,
      visibleWhen: { key: 'effectType', equals: 'check_modifier' },
    },
    {
      key: 'modifierScene',
      label: '适用范围',
      type: 'select',
      required: false,
      options: [
        { label: '任意检定', value: 'any' },
        { label: '攻击检定（全部）', value: 'attack' },
        { label: '近战攻击', value: 'attack_melee' },
        { label: '远程攻击', value: 'attack_ranged' },
        { label: '投掷攻击', value: 'attack_thrown' },
        { label: '法术攻击', value: 'spell_attack' },
        { label: '属性/技能检定（全部）', value: 'check' },
        { label: '属性检定', value: 'ability_check' },
        { label: '技能检定', value: 'skill_check' },
        { label: '豁免检定', value: 'saving_throw' },
      ],
      defaultValue: 'any',
      description: '奖惩适用的检定类型（可多类法术共用同一引擎）',
      visibleWhen: { key: 'effectType', equals: 'check_modifier' },
    },
    {
      key: 'modifierForced',
      label: '强制使用',
      type: 'select',
      required: false,
      options: [
        { label: '强制（自动计入）', value: 'true' },
        { label: '可选（玩家决定）', value: 'false' },
      ],
      defaultValue: 'true',
      description: '惩罚恒为强制；奖励可选时检定弹窗会出现使用开关',
      visibleWhen: { key: 'effectType', equals: 'check_modifier' },
    },
    {
      key: 'modifierUses',
      label: '使用次数（0=状态型）',
      type: 'number',
      required: false,
      placeholder: '0 = 随状态持续生效；>0 = 计次消耗',
      description: '0 表示状态型奖惩（随状态到期）；>0 表示次数型（如激励 3 次，用完消失）',
      defaultValue: 0,
      visibleWhen: { key: 'effectType', equals: 'check_modifier' },
    },
    // ── 优劣势（effectType='advantage' 时生效）──
    {
      key: 'advantageMode',
      label: '优劣势方向',
      type: 'select',
      required: false,
      options: [
        { label: '优势（2d20 取高）', value: 'advantage' },
        { label: '劣势（2d20 取低）', value: 'disadvantage' },
      ],
      defaultValue: 'advantage',
      description: '攻击/检定/豁免掷骰时用两个 d20 取高或取低',
      visibleWhen: { key: 'effectType', equals: 'advantage' },
    },
    {
      key: 'advantageScene',
      label: '适用范围',
      type: 'select',
      required: false,
      options: [
        { label: '任意检定', value: 'any' },
        { label: '攻击检定（全部）', value: 'attack' },
        { label: '近战攻击', value: 'attack_melee' },
        { label: '远程攻击', value: 'attack_ranged' },
        { label: '投掷攻击', value: 'attack_thrown' },
        { label: '法术攻击', value: 'spell_attack' },
        { label: '属性/技能检定（全部）', value: 'check' },
        { label: '属性检定', value: 'ability_check' },
        { label: '技能检定', value: 'skill_check' },
        { label: '豁免检定', value: 'saving_throw' },
      ],
      defaultValue: 'any',
      description: '优劣势适用的检定类型（如妖火 = 攻击检定）',
      visibleWhen: { key: 'effectType', equals: 'advantage' },
    },
    {
      key: 'advantageAbility',
      label: '限制属性',
      type: 'select',
      required: false,
      options: [
        { label: '不限属性', value: '' },
        { label: '力量', value: 'strength' },
        { label: '敏捷', value: 'dexterity' },
        { label: '体质', value: 'constitution' },
        { label: '智力', value: 'intelligence' },
        { label: '感知', value: 'wisdom' },
        { label: '魅力', value: 'charisma' },
      ],
      defaultValue: '',
      description: '仅对指定属性的豁免/检定生效（如「敏捷豁免优势」）；留空 = 不限',
      visibleWhen: { key: 'effectType', equals: 'advantage' },
    },
    {
      key: 'advantageAppliesTo',
      label: '作用方向',
      type: 'select',
      required: false,
      options: [
        { label: '持有者自己的检定', value: 'self' },
        { label: '针对持有者的检定', value: 'incoming' },
      ],
      defaultValue: 'self',
      description: 'self = 影响持有者掷骰（如中毒）；incoming = 影响他人对持有者的检定（如昏迷时攻击者有优势）',
      visibleWhen: { key: 'effectType', equals: 'advantage' },
    },
    // ── 武器增益（effectType='weapon_buff' 时生效；命中加值/附加骰/武器骰·类型覆盖/目标标记）──
    {
      key: 'weaponAttackBonus',
      label: '武器命中加值',
      type: 'number',
      required: false,
      placeholder: '留空/0 = 无命中加值',
      description: '攻击检定加值（如魔化武器/元素武器 +1）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponFlatDamage',
      label: '武器固定伤害加值',
      type: 'number',
      required: false,
      placeholder: '留空/0 = 无固定加值',
      description: '命中时追加的固定伤害（不随重击翻倍，如魔化武器 +1）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponExtraDice',
      label: '武器附加伤害骰',
      type: 'dice',
      required: false,
      placeholder: '如 1d4 / 1d6；留空 = 无附加骰',
      description: '命中时额外造成的伤害骰（如神恩 1d4 光耀、猎人印记 1d6）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponDamageType',
      label: '附加伤害类型',
      type: 'select',
      required: false,
      options: [
        { label: '沿用武器类型（留空）', value: '' },
        { label: '火焰', value: '火焰' },
        { label: '寒冷', value: '寒冷' },
        { label: '闪电', value: '闪电' },
        { label: '强酸', value: '强酸' },
        { label: '毒素', value: '毒素' },
        { label: '力场', value: '力场' },
        { label: '黯蚀', value: '黯蚀' },
        { label: '光耀', value: '光耀' },
        { label: '心灵', value: '心灵' },
        { label: '雷鸣', value: '雷鸣' },
      ],
      defaultValue: '',
      description: '附加伤害骰的类型；留空表示「与武器同类型」',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponDiceOverride',
      label: '武器骰变更',
      type: 'dice',
      required: false,
      placeholder: '如 1d8 / 3d6；留空 = 沿用武器骰',
      description: '替换武器基础伤害骰（如橡棍术 1d8、火焰刀 3d6），保留武器固定加值',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponDamageTypeOverride',
      label: '武器伤害类型覆盖',
      type: 'select',
      required: false,
      options: [
        { label: '不覆盖（留空）', value: '' },
        { label: '火焰', value: '火焰' },
        { label: '寒冷', value: '寒冷' },
        { label: '闪电', value: '闪电' },
        { label: '强酸', value: '强酸' },
        { label: '力场', value: '力场' },
        { label: '黯蚀', value: '黯蚀' },
        { label: '光耀', value: '光耀' },
      ],
      defaultValue: '',
      description: '把武器基础伤害改判为该类型（如火焰刀/闪电箭矢）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponAppliesTo',
      label: '适用攻击方式',
      type: 'select',
      required: false,
      options: [
        { label: '近战与远程', value: 'both' },
        { label: '仅近战', value: 'melee' },
        { label: '仅远程', value: 'ranged' },
        { label: '仅徒手/天生武器', value: 'unarmed' },
      ],
      defaultValue: 'both',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'targetMark',
      label: '标记目标（仅对该目标生效）',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '开启后状态挂在施法者身上并记录被标记者（猎人印记/脆弱诅咒）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    // ── 武器增益·斩击子族（命中触发豁免 / 升环骰 / 命中解消）──
    {
      key: 'weaponExtraDicePerLevel',
      label: '附加骰升环增量',
      type: 'dice',
      required: false,
      placeholder: '如 1d6；留空 = 不升环',
      description: '每高于基础环级 1 环追加的骰式（须与附加骰同骰面，如雷鸣斩 1d6）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponSpellBaseLevel',
      label: '升环基准环级',
      type: 'number',
      required: false,
      placeholder: '如 1/2/3；留空/0 = 不升环',
      description: '升环计算的基础环级（通常等于法术环级）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponSaveAbility',
      label: '命中触发豁免属性',
      type: 'select',
      required: false,
      options: [
        { label: '无（不触发豁免）', value: '' },
        { label: '力量', value: 'strength' },
        { label: '敏捷', value: 'dexterity' },
        { label: '体质', value: 'constitution' },
        { label: '智力', value: 'intelligence' },
        { label: '感知', value: 'wisdom' },
        { label: '魅力', value: 'charisma' },
      ],
      defaultValue: '',
      description: '命中后目标进行该豁免（DC = 施法者法术豁免 DC）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponSaveFailStatus',
      label: '豁免失败挂载状态',
      type: 'text',
      required: false,
      placeholder: '标准条件 id，如 restrained/frightened/prone/blinded；留空 = 仅记待办',
      description: '豁免失败时附加到目标的标准状态 id（须存在于状态库）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponSaveFailLabel',
      label: '豁免失败描述',
      type: 'text',
      required: false,
      placeholder: '如 倒地/目盲；留空则用状态名',
      description: '弹窗「豁免失败 → X」与日志展示用',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponSaveDuration',
      label: '豁免失败状态持续回合',
      type: 'number',
      required: false,
      placeholder: '留空/0 = 随专注/手动',
      description: '放映模式下按绝对回合过期；模拟模式忽略',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponSaveTodo',
      label: '豁免失败待办',
      type: 'text',
      required: false,
      placeholder: '留空 = 用失败描述；如「每个回合开始受 1d6 穿刺」',
      description: '豁免失败时追加的回合待办提醒（TurnTodo）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponOneShot',
      label: '命中即解消',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '命中一次后本增益状态结束（斩击子族，避免附加骰重复生效）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    {
      key: 'weaponResidualTodo',
      label: '命中残留待办',
      type: 'text',
      required: false,
      placeholder: '如「目标发光无法隐形」/「若 HP≤50 放逐」',
      description: '命中后追加的非状态残留效果待办（印记斩/放逐斩）',
      visibleWhen: { key: 'effectType', equals: 'weapon_buff' },
    },
    // ── 地形区域（effectType='zone' 时生效）──
    {
      key: 'zoneType',
      label: '区域类型',
      type: 'select',
      required: false,
      options: [
        { label: '着火区域（油瓶）', value: 'fire' },
        { label: '毒云区域', value: 'poison' },
        { label: '困难地形（仅标记）', value: 'difficult' },
        { label: '自定义区域', value: 'custom' },
      ],
      defaultValue: 'fire',
      description: '选择预设后，下方伤害与持续回合留空时沿用预设值',
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneRadius',
      label: '区域半径（格）',
      type: 'number',
      required: false,
      placeholder: '0 = 仅目标所在格',
      description: '以目标所在格为中心的正方形边长半径；0 表示仅目标格',
      defaultValue: 0,
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneCellsFromArea',
      label: '格子取自范围施法',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '勾选后区域格子 = 范围施法（select_target 区域模式）算得的 AoE 格子集，忽略目标位置与半径；区域效果类法术（油腻术/ web 等）勾选',
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneDamageAmount',
      label: '区域伤害',
      type: 'number',
      required: false,
      placeholder: '留空 = 用区域预设',
      description: '进入区域或在区域内结束回合时受到的固定伤害（0 = 无伤害）',
      defaultValue: null,
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneDamageDice',
      label: '区域伤害骰式',
      type: 'dice',
      required: false,
      placeholder: '如 2d6；留空 = 用固定伤害',
      description: '每次进入/回合结束触发时重新掷骰；填写后忽略固定伤害数值',
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneDamageType',
      label: '区域伤害类型',
      type: 'select',
      required: false,
      options: [
        { label: '沿用预设', value: '' },
        { label: '火焰', value: '火焰' },
        { label: '寒冷', value: '寒冷' },
        { label: '闪电', value: '闪电' },
        { label: '强酸', value: '强酸' },
        { label: '毒素', value: '毒素' },
        { label: '力场', value: '力场' },
        { label: '黯蚀', value: '黯蚀' },
        { label: '光耀', value: '光耀' },
        { label: '心灵', value: '心灵' },
        { label: '雷鸣', value: '雷鸣' },
        { label: '穿刺', value: '穿刺' },
        { label: '挥砍', value: '挥砍' },
        { label: '钝击', value: '钝击' },
      ],
      defaultValue: '',
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneDurationRounds',
      label: '持续回合数',
      type: 'number',
      required: false,
      placeholder: '留空 = 用区域预设；0 = 永久',
      description: '从施放回合起计算的存活回合数（油瓶 2 轮）',
      defaultValue: null,
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneMagical',
      label: '魔法伤害',
      type: 'boolean',
      required: false,
      defaultValue: true,
      description: '法术创造的区域为魔法伤害；泼油点火等物理火焰应关闭',
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneSaveAbility',
      label: '区域豁免属性',
      type: 'select',
      required: false,
      options: [
        { label: '不豁免', value: '' },
        { label: '力量', value: 'strength' },
        { label: '敏捷', value: 'dexterity' },
        { label: '体质', value: 'constitution' },
        { label: '智力', value: 'intelligence' },
        { label: '感知', value: 'wisdom' },
        { label: '魅力', value: 'charisma' },
      ],
      defaultValue: '',
      description: '进入/回合结束时自动豁免；无回合上下文时按目标豁免加值结算',
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneSaveDC',
      label: '区域豁免 DC',
      type: 'number',
      required: false,
      placeholder: '如 15',
      defaultValue: null,
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneSaveOnSuccess',
      label: '豁免成功结果',
      type: 'select',
      required: false,
      options: [
        { label: '伤害减半', value: 'half' },
        { label: '免受伤害', value: 'none' },
      ],
      defaultValue: 'half',
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneMovable',
      label: '可由 DM 移动',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '勾选后沙盘区域清单显示四向移动按钮（每格 5 尺）',
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    {
      key: 'zoneStatusOnFail',
      label: '豁免失败附加状态',
      type: 'text',
      required: false,
      placeholder: '如 restrained',
      description: '区域自动豁免失败时给该目标附加的状态 id（如虚构束缚 restrained、擒抱 grappled）；留空不附加',
      visibleWhen: { key: 'effectType', equals: 'zone' },
    },
    // ── 强制位移（effectType='forced_move' 时生效）──
    {
      key: 'fmDirectionMode',
      label: '方向裁决',
      type: 'select',
      required: false,
      options: [
        { label: '远离施法者（推离）', value: 'away' },
        { label: '朝向施法者（拉近）', value: 'toward' },
      ],
      defaultValue: 'away',
      description: '以施法者为参照裁决位移方向；远离 = 沿「施法者指向目标」扇区继续推离',
      visibleWhen: { key: 'effectType', equals: 'forced_move' },
    },
    {
      key: 'fmDistanceCells',
      label: '位移距离（格）',
      type: 'number',
      required: false,
      placeholder: '如 3 = 15 尺',
      description: '位移格数上限（含绕行步）；1 格 = 5 尺',
      defaultValue: 1,
      visibleWhen: { key: 'effectType', equals: 'forced_move' },
    },
    {
      key: 'fmAvoidRadius',
      label: '规避半径（格）',
      type: 'number',
      required: false,
      placeholder: '0 = 无额外规避区',
      description: '以目标当前位置为中心的规避区半径；规避区内格子视为禁行，路径自动绕行',
      defaultValue: 0,
      visibleWhen: { key: 'effectType', equals: 'forced_move' },
    },
    // ── 召唤（effectType='summon'；产 SummonPlan，由宿主造兵落位）──
    {
      key: 'summonTemplateId',
      label: '召唤模板 ID',
      type: 'text',
      required: false,
      placeholder: '怪物图鉴模板 templateId；与内联 statblock 二选一',
      description: '优先按该模板实例化；留空则须填内联 statblock',
      visibleWhen: { key: 'effectType', equals: 'summon' },
    },
    {
      key: 'summonCount',
      label: '召唤数量',
      type: 'number',
      required: false,
      placeholder: '默认 1',
      description: '一次施法实例化的数量；同组共享 groupId 与先攻',
      defaultValue: 1,
      visibleWhen: { key: 'effectType', equals: 'summon' },
    },
    {
      key: 'summonDuration',
      label: '持续回合',
      type: 'number',
      required: false,
      placeholder: '0 = 无到期',
      description: '到期轮次 = 施法轮 + 该值；0 表示需手动遣散或永久',
      defaultValue: 0,
      visibleWhen: { key: 'effectType', equals: 'summon' },
    },
    {
      key: 'summonConcentration',
      label: '随专注消失',
      type: 'select',
      required: false,
      options: [
        { label: '否', value: 'false' },
        { label: '是', value: 'true' },
      ],
      defaultValue: 'false',
      visibleWhen: { key: 'effectType', equals: 'summon' },
    },
    {
      key: 'summonController',
      label: '控制方',
      type: 'select',
      required: false,
      options: [
        { label: '跟随召唤者（默认）', value: '' },
        { label: '玩家', value: 'player' },
        { label: 'DM', value: 'dm' },
      ],
      defaultValue: '',
      visibleWhen: { key: 'effectType', equals: 'summon' },
    },
    {
      key: 'summonFaction',
      label: '阵营',
      type: 'select',
      required: false,
      options: [
        { label: '继承召唤者（默认）', value: '' },
        { label: '友善', value: 'ally' },
        { label: '敌对', value: 'enemy' },
        { label: '中立', value: 'neutral' },
      ],
      defaultValue: '',
      visibleWhen: { key: 'effectType', equals: 'summon' },
    },
    {
      key: 'summonDisposal',
      label: 'HP 归零处理',
      type: 'select',
      required: false,
      options: [
        { label: '消散（默认）', value: '' },
        { label: '留尸', value: 'corpse' },
      ],
      defaultValue: '',
      visibleWhen: { key: 'effectType', equals: 'summon' },
    },
    {
      key: 'summonStatBlock',
      label: '内联 statblock',
      type: 'text',
      required: false,
      placeholder: '无模板时的 JSON 数据（name/ac/maxHp/speed/属性/attacks…）',
      description: 'JSON 对象；仅当召唤模板 ID 留空或找不到模板时使用',
      visibleWhen: { key: 'effectType', equals: 'summon' },
    },
  ],

  // ── 扩展 ──
  scaled_effect: [
    {
      key: 'scaleBy',
      label: '缩放依据',
      type: 'select',
      required: true,
      options: [
        { label: '施法者角色等级（戏法缩放）', value: 'caster_level' },
        { label: '当前法术环位（升环施法）', value: 'spell_level' },
      ],
      defaultValue: 'caster_level',
    },
    {
      key: 'baseLevel',
      label: '基准环位/等级',
      type: 'number',
      required: false,
      defaultValue: 1,
      description: '公式模式三件套之一：缩放值达到基准后的每一级按「每环增量」追加；与 baseDice、perLevelDice 同时填写才启用公式模式',
      placeholder: '如 1（一环法术的基准环位）',
    },
    {
      key: 'baseDice',
      label: '基准骰式',
      type: 'dice',
      required: false,
      description: '公式模式三件套之二：基准档的骰式（如 3d6）。增量骰面需与基准一致（如 3d6 配 1d6），否则运行时报错并回落分档表',
      placeholder: '如 3d6',
    },
    {
      key: 'perLevelDice',
      label: '每级增量骰式',
      type: 'dice',
      required: false,
      description: '公式模式三件套之三：缩放值每超过基准一级追加的骰式（如 1d6），同骰面自动合并计数（3d6 + 3×1d6 → 6d6）；纯固定值如 2 也允许',
      placeholder: '如 1d6',
    },
    {
      key: 'tiers',
      label: '分档表',
      type: 'array',
      required: false,
      description: '公式三件套齐全时优先走公式，此表留作兜底（非均匀分档、异骰面升环）；命中规则：取「等级 ≤ 缩放值」的最大一档，建议按等级从高到低排列',
      children: [
        { key: 'level', label: '达到等级', type: 'number', required: true },
        { key: 'value', label: '骰式', type: 'dice', required: true, placeholder: '如 4d4、1d8+5' },
      ],
      defaultValue: [
        { level: 17, value: '4d4' },
        { level: 11, value: '3d4' },
        { level: 5, value: '2d4' },
        { level: 1, value: '1d4' },
      ],
    },
    {
      key: 'effectType',
      label: '效果类型',
      type: 'select',
      required: true,
      options: [
        { label: '伤害', value: 'damage' },
        { label: '治疗', value: 'healing' },
        { label: '临时生命', value: 'temp_hp' },
      ],
      defaultValue: 'damage',
    },
    {
      key: 'addSpellcastingModifier',
      label: '加施法属性调整值',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '治疗量额外加上施法者的施法属性调整值（每个目标一次）',
      visibleWhen: { key: 'effectType', equals: 'healing' },
    },
    {
      key: 'damageType',
      label: '伤害类型',
      type: 'select',
      required: true,
      options: [
        { label: '火焰', value: 'fire' },
        { label: '寒冷', value: 'cold' },
        { label: '闪电', value: 'lightning' },
        { label: '酸蚀', value: 'acid' },
        { label: '毒素', value: 'poison' },
        { label: '力场', value: 'force' },
        { label: '黯蚀', value: 'necrotic' },
        { label: '光耀', value: 'radiant' },
        { label: '心灵', value: 'psychic' },
        { label: '雷鸣', value: 'thunder' },
        { label: '穿刺', value: 'piercing' },
        { label: '挥砍', value: 'slashing' },
        { label: '钝击', value: 'bludgeoning' },
      ],
      visibleWhen: { key: 'effectType', equals: 'damage' },
    },
    {
      key: 'damageSource',
      label: '伤害来源',
      type: 'select',
      required: false,
      options: [
        { label: '自动（按法术）', value: 'auto' },
        { label: '魔法', value: 'magical' },
        { label: '非魔法', value: 'nonmagical' },
      ],
      defaultValue: 'auto',
      visibleWhen: { key: 'effectType', equals: 'damage' },
    },
    {
      key: 'halfDamageOnSave',
      label: '豁免成功时半伤',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '读取最近一次豁免节点结果；目标豁免成功时先把每个伤害分量减半，再结算抗性',
      visibleWhen: { key: 'effectType', equals: 'damage' },
    },
    {
      key: 'noDamageOnSave',
      label: '豁免成功时免伤',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '读取最近一次豁免节点结果；目标豁免成功则完全不受伤害（多目标逐目标结算，酸液飞溅类）',
      visibleWhen: { key: 'effectType', equals: 'damage' },
    },
    {
      key: 'damagePerHit',
      label: '按命中段数结算（多段射线）',
      type: 'boolean',
      required: false,
      defaultValue: false,
      description: '勾选后读取上一攻击节点的逐目标命中段数，每命中一段各掷一次本骰式并合计（多段射线：每段独立掷伤害）',
      visibleWhen: { key: 'effectType', equals: 'damage' },
    },
  ],

  custom: [
    {
      key: 'code',
      label: '自定义脚本',
      type: 'text',
      required: false,
      placeholder: '输入自定义逻辑代码',
      defaultValue: '',
    },
  ],
};

/** 按分类分组节点类型 */
export function groupNodeTypesByCategory(): Record<string, NodeTypeMeta[]> {
  const groups: Record<string, NodeTypeMeta[]> = {};
  for (const meta of NODE_TYPE_REGISTRY) {
    if (!groups[meta.category]) groups[meta.category] = [];
    groups[meta.category].push(meta);
  }
  return groups;
}

// ======================
// 五、执行相关（运行时接口）
// ======================

/** 执行上下文 —— 运行时环境快照 */
/**
 * 范围施法输入：宿主 AoE 拾取步骤采集的施法点与朝向。
 * 结构化定义（与 battleGeometry.Bearing / aoeShapes.AoeMethod 字面量兼容），
 * 几何计算统一走 computeAoeCells 纯函数——UI 预览与编译器执行同源同参。
 */
export interface FlowAreaInput {
  /** 施法点所在格（自身施法 = 施法者格；指点施法 = DM 所选格） */
  origin: { col: number; row: number };
  /** 锥/线/立方朝向；球/柱忽略 */
  direction: 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW' | 'same';
  /** true = 源点为施法者自身格：锥/线/立方默认不含施法者格（PHB），球/柱恒含源点格 */
  selfOriginated: boolean;
  /** 计算方法：template = DMG/XGtE 模板法（几何覆盖）；token = XGtE 标记物法（离散格子）；缺省模板法 */
  method?: 'template' | 'token';
  /** 沙盘边界（越界格丢弃）；缺省不裁剪 */
  bounds?: { cols: number; rows: number };
}

export interface FlowExecutionContext {
  casterId: string;                  // 施法者 ID
  spellId?: string;                  // 当前法术 ID
  targets: string[];                 // 已选目标 ID 列表
  results: Map<string, any>;         // 各节点输出缓存（key=节点 ID）
  stateSnapshot: Record<string, any>; // 游戏状态快照（只读）
  log: FlowLogEntry[];               // 执行日志
  /** 沙盘位置字典（key 与 casterId/targets 同一身份空间），切比雪夫距离校验用；缺省时距离检查跳过 */
  positions?: Record<string, { col: number; row: number } | null | undefined> | null;
  /**
   * 范围施法输入（select_target mode='area' / zone 节点 zoneCellsFromArea 消费）：
   * 宿主 AoE 拾取步骤采集的施法点与朝向。AoE 格子计算在编译器内权威执行
   * （computeAoeCells 纯函数，UI 预览同源同参），锁定结果由 select_target 写回 context.targets。
   */
  area?: FlowAreaInput;
  /** 本次施放实际消耗的法术位环级（升环法术 scaled_effect spell_level 缩放用）；缺省回落法术登记环位 */
  castSlotLevel?: number;
  /**
   * 参战者身份映射（战斗施法时注入）：key 与 casterId/targets 同一身份空间（参战者 id）。
   * 编译器解析施法者/目标时优先查参战者——NPC 豁免/AC 直接读参战者字段（六维+proficientSaves+proficiencyBonus/ac），
   * PC 参战者经 characterId 回落角色卡；无映射（非战斗场景）时 id 直接当角色卡 ID 解析（旧行为）。
   */
  combatants?: Record<string, Combatant>;
  /** 伤害来源（施法注入：法术为魔法；缺省按法术处理） */
  damageSource?: DamageSource;
  /**
   * 检定奖惩解析钩子（流程施放注入）：检定节点算完 d20+加值后调用，
   * 返回本次检定的奖惩总值（含方向，惩罚为负）。实现方负责引擎检测、
   * 骰值输入 UI 与次数型消费。缺省时检定不附加奖惩。
   * 5e 语义：仅攻击检定与豁免检定接入；专注检定属能力检定，不接。
   */
  modifierResolver?: (scene: 'spell_attack' | 'saving_throw', combatantId: string) => Promise<number>;
  /**
   * 多段攻击逐目标命中段数（attack_roll 节点写入，scaled_effect.damagePerHit 读取）：
   * key = 目标 id，value = 该目标被命中的段数。每次执行 attack_roll 覆盖重建。
   */
  segmentHits?: Record<string, number>;
}

/** 单条执行日志 */
export interface FlowLogEntry {
  timestamp: number;
  nodeId: string;
  nodeType: FlowNodeType;
  status: 'success' | 'failure' | 'partial' | 'skipped';
  message: string;
  data?: Record<string, any>;
}

/** 节点执行结果 */
export interface NodeExecutionResult {
  status: 'success' | 'failure' | 'partial';
  output: Record<string, any>;
  sideEffects?: StateMutation[];
}

/** 骰值请求：编译器每次需要掷骰时向骰源发起（现场投骰手动输入场景） */
export interface FlowDiceRequest {
  purpose: 'save' | 'attack' | 'concentration' | 'effect';
  /** 检定类：目标身份与名称 */
  targetId?: string;
  targetName?: string;
  /** 检定类：豁免属性（save 时） */
  ability?: string;
  /** 检定类：DC（save/concentration）或目标 AC（attack） */
  dc?: number;
  ac?: number;
  /** 效果类：骰式表达式与拆解（如 "1d4" → count 1, sides 4） */
  expr?: string;
  count?: number;
  sides?: number;
  /** 奖惩骰标注（如「灾祸术 惩罚」），UI 输入框标题优先展示 */
  label?: string;
}

/**
 * 骰源：返回数值（d20 场景 1-20；效果场景返回长度 = count 的每颗骰值数组）则采用手动值，
 * 返回 null/undefined 则编译器自动掷。FlowRunStep 据此实现「手动输入框 + 旁边自动掷按钮」。
 */
export type FlowDiceSource = (
  req: FlowDiceRequest,
) => Promise<number | number[] | null | undefined> | number | number[] | null | undefined;

/** 状态变更操作（待提交） */
export interface StateMutation {
  targetId: string;                  // 目标对象 ID
  property: string;                  // 属性路径（如 "currentHp" / "status.stunned"）
  oldValue: any;
  newValue: any;
  reason: string;                    // 变更原因（日志用）
}

// ======================
// 六、序列化与存储
// ======================

/** 将 FlowDefinition 序列化为 JSON 字符串 */
export function serializeFlow(flow: FlowDefinition): string {
  return JSON.stringify(flow, null, 2);
}

/** 从 JSON 字符串反序列化 */
export function deserializeFlow(json: string): FlowDefinition {
  return JSON.parse(json) as FlowDefinition;
}

/** 验证流程定义的基础合法性 */
export function validateFlow(flow: FlowDefinition): string[] {
  const errors: string[] = [];

  // 1. 检查节点 ID 唯一性
  const nodeIds = new Set<string>();
  for (const node of flow.nodes) {
    if (nodeIds.has(node.id)) {
      errors.push(`节点 ID 重复: ${node.id}`);
    }
    nodeIds.add(node.id);
  }

  // 2. 检查边引用的节点是否存在
  for (const edge of flow.edges) {
    if (!nodeIds.has(edge.from)) {
      errors.push(`边 ${edge.id} 引用了不存在的源节点: ${edge.from}`);
    }
    if (!nodeIds.has(edge.to)) {
      errors.push(`边 ${edge.id} 引用了不存在的目标节点: ${edge.to}`);
    }
  }

  // 3. 检查是否有入口节点（至少一个 cast_start 或没有入边的节点）
  const nodesWithIncomingEdge = new Set(flow.edges.map(e => e.to));
  const entryNodes = flow.nodes.filter(n => !nodesWithIncomingEdge.has(n.id));
  if (entryNodes.length === 0) {
    errors.push('流程缺少入口节点（所有节点都有入边，可能存在循环）');
  }

  // 4. 检查条件分支节点是否有 true/false 出边
  const branchNodes = flow.nodes.filter(n => n.type === 'condition_branch');
  for (const branch of branchNodes) {
    const outEdges = flow.edges.filter(e => e.from === branch.id);
    const hasTrue = outEdges.some(e => e.trigger === 'on_true');
    const hasFalse = outEdges.some(e => e.trigger === 'on_false');
    if (!hasTrue) errors.push(`条件分支节点 ${branch.id} 缺少 on_true 出边`);
    if (!hasFalse) errors.push(`条件分支节点 ${branch.id} 缺少 on_false 出边`);
  }

  // 5. 检查边 ID 唯一性
  const edgeIds = new Set<string>();
  for (const edge of flow.edges) {
    if (edgeIds.has(edge.id)) {
      errors.push(`边 ID 重复: ${edge.id}`);
    }
    edgeIds.add(edge.id);
  }

  // 6. 检查无自环边（from === to，逻辑上无意义）
  for (const edge of flow.edges) {
    if (edge.from === edge.to) {
      errors.push(`边 ${edge.id} 形成自环（from === to: ${edge.from}）`);
    }
  }

  // 7. 检查平行边（同一 from→to + 同一 trigger 的重复边）
  const edgeSignatures = new Set<string>();
  for (const edge of flow.edges) {
    const sig = `${edge.from}->${edge.to}@${edge.trigger}`;
    if (edgeSignatures.has(sig)) {
      errors.push(`存在重复连线: ${edge.from} → ${edge.to}（${edge.trigger}）`);
    }
    edgeSignatures.add(sig);
  }

  return errors;
}

/** 从法术对象解析出 cast_start 的 autoChecks 配置 */
export function resolveAutoChecksFromSpell(spell: Spell): {
  autoChecks: { components: boolean; range: boolean; time: boolean };
  /** DSL 表达式（代码语言），写入 autoChecks= */
  dsl: string;
  /** 自然语言摘要，显示在勾选框后 */
  summary: {
    components: string;  // 如 "言语+手势+材料"
    range: string;       // 如 "60尺"
    time: string;        // 如 "1 动作"
  };
} {
  // 成分
  const compFlags: string[] = [];
  if (spell.components?.verbal)   compFlags.push('V');
  if (spell.components?.somatic)  compFlags.push('S');
  if (spell.components?.material) compFlags.push('M');
  const componentsLabel = compFlags.join('+') || '无';

  // 射程
  const rangeLabel = spell.range ?? '自身';

  // 施法时间
  const timeLabel = spell.castingTime ?? '1 动作';

  // DSL：代码语言
  const dsl = `{components:${compFlags.length > 0},range:true,time:true,`
    + `componentsDetail:"${componentsLabel}",`
    + `rangeDetail:"${rangeLabel}",`
    + `timeDetail:"${timeLabel}"}`;

  return {
    autoChecks: {
      components: compFlags.length > 0,
      range: true,
      time: true,
    },
    dsl,
    summary: {
      components: componentsLabel,
      range: rangeLabel,
      time: timeLabel,
    },
  };
}

// ======================
// 七、施法开始节点相关类型定义
// ======================

/** 检查结果类型 */
export type CheckResult = 'pass' | 'fail' | 'partial';

/** 法术成分检查结果 */
export interface ComponentsCheckResult {
  required: string[];              // 需要的成分
  available: boolean;               // 是否可用
  missing?: string[];               // 缺少的成分
  /** S 成分检查详情 */
  somaticDetail?: {
    canGesticulate: boolean;         // 推导结果
    blockingConditions?: string[];   // 实际命中的阻断状态
    manualOverride?: boolean;        // 是否为 DM 手动覆盖
  };
}

/** 施法距离检查结果 */
export interface RangeCheckResult {
  required: number;                 // 需要的射程
  current: number;                  // 当前距离
  inRange: boolean;                 // 是否在射程内
  /** true = 无沙盘位置数据，距离校验被跳过（current 无意义） */
  assumed?: boolean;
}

/** 施法时间检查结果 */
export interface TimeCheckResult {
  required: string;                 // 需要的施法时间
  available: boolean;               // 是否可用（动作点数检查）
}

/** 前置检查报告 */
export interface PreCastCheckReport {
  components: ComponentsCheckResult; // 成分检查结果
  range: RangeCheckResult;          // 距离检查结果
  time: TimeCheckResult;            // 时间检查结果
  overall: CheckResult;             // 总体结果
  autoChecks: string[];            // 自动检查代码列表
}

/** 施法开始节点配置 */
export interface CastStartConfig {
  autoChecks: {                       // 自动检查配置
    components: boolean;              // 自动检查法术成分
    range: boolean;                   // 自动检查施法距离
    time: boolean;                    // 自动检查施法时间
  };
  // 手动覆盖配置（可选）
  overrideComponents?: string;       // 手动指定成分要求
  overrideRange?: number;           // 手动指定射程
  overrideTime?: string;             // 手动指定施法时间
}

/** 豁免检定节点配置 */
export interface SavingThrowConfig {
  ability: string;                   // 豁免属性
  dc: string;                         // 难度等级 (DC)
}
