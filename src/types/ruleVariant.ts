// 拓展规则（特殊规则）模型：把「嫁接自拓展书的机制 / 可选替换方案 / 新玩法子系统」统一成可标源、
// 可按团组子集挂载的数据条目。条目本身不改变默认行为——是否生效由 ruleVariantScope 按团组选集裁决，
// 引擎侧通过 isRuleVariantEnabled(id) 查询后决定「覆盖 5e 默认」还是「扩展新玩法」。
//
// category 语义：
//   grafted   已经嫁接进本工具、但仍需标明出处的机制（如火焰区域照明、卷轴价格等房规/版本取值）
//   optional  可选方案：启用后才生效的拓展内容（如剑歌、夹击、重伤）
//   variant   规则变体：替换某套结算口径（如法术点施法、先攻变体）
//   subsystem 全新玩法子系统（如血与伤、团队赞助者）
export type RuleVariantCategory = 'grafted' | 'optional' | 'variant' | 'subsystem';

/** 规则作用域：决定 UI 分组与「只选一部分」时的依赖提示 */
export type RuleVariantDomain =
  | 'combat'
  | 'checks'
  | 'spellcasting'
  | 'exploration'
  | 'character';

export interface RuleVariant {
  /** 稳定 id（写入 campaign.ruleVariants，勿改） */
  id: string;
  name: string;
  nameEn: string;
  /** 来源出版物（provenance：与四库 source 同口径的书名） */
  source: string;
  category: RuleVariantCategory;
  domain: RuleVariantDomain;
  /** 一句话说明它做什么 */
  summary: string;
  /** 覆盖/改写的 5e 默认语义（provenance 与 UI 提示用） */
  overrides?: string;
  /** 引擎是否已接入（未接入的条目可展示、可标源，但不改变行为） */
  implemented: boolean;
  /** 新建团组时是否默认启用 */
  defaultEnabled: boolean;
  /** 依赖的其它规则 id（启用时校验） */
  requires?: string[];
  /** 实现位置（file:line），便于标源回溯 */
  codeRef?: string;
  /** 备注/待核对项（如来源口径不一致） */
  note?: string;
  /** 是否为团组层可挂载开关：true 才在「特殊规则」显示勾选并写入 campaign.ruleVariants */
  mountable?: boolean;
}
