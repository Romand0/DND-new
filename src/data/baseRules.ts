// 5E 基础规则清单：始终生效、不可开关，仅用于「特殊规则」管理界面展示已接入的基础机制。
// 与 ruleVariants（可选/嫁接/拓展）分开：这些是 5e 基础层，不参与团组挂载。
export interface BaseRule {
  id: string;
  name: string;
  nameEn: string;
  summary: string;
  source: string;
}

const PHB = '玩家手册 2014';

export const BASE_RULES: BaseRule[] = [
  {
    id: 'base-action-economy',
    name: '动作经济',
    nameEn: 'Action Economy',
    summary: '每回合 1 动作 / 1 附赠动作 / 1 反应 / 移动力；移动可拆分在动作前后。',
    source: PHB,
  },
  {
    id: 'base-advantage',
    name: '优势与劣势',
    nameEn: 'Advantage & Disadvantage',
    summary: '多次优势或劣势不叠加；同时具备时相互抵消，按普通检定结算。',
    source: PHB,
  },
  {
    id: 'base-attack-ac',
    name: '攻击检定与 AC',
    nameEn: 'Attack Rolls & AC',
    summary: 'd20 + 加值 ≥ AC 即命中；自然 20 必中且暴击，自然 1 必失。',
    source: PHB,
  },
  {
    id: 'base-saving-throw',
    name: '豁免检定',
    nameEn: 'Saving Throws',
    summary: '对抗法术或效应时掷 d20 + 属性调整值（含熟练），成功/失败按效应结算。',
    source: PHB,
  },
  {
    id: 'base-death-save',
    name: '死亡豁免',
    nameEn: 'Death Saving Throws',
    summary: '0 HP 时每回合掷 d20：累计 3 成功稳定，3 失败死亡；受伤计 1 次失败。',
    source: PHB,
  },
  {
    id: 'base-exhaustion',
    name: '力竭',
    nameEn: 'Exhaustion',
    summary: '1~6 级累积，长休降低 1 级；6 级力竭致命。',
    source: PHB,
  },
  {
    id: 'base-rest',
    name: '短休与长休',
    nameEn: 'Short & Long Rest',
    summary: '短休 1 小时、长休 8 小时；长休恢复全部 HP 与部分资源。',
    source: PHB,
  },
  {
    id: 'base-concentration',
    name: '专注',
    nameEn: 'Concentration',
    summary: '同一时间只能专注一个法术；受伤时需通过 DC 10 或半伤值的体质豁免。',
    source: PHB,
  },
  {
    id: 'base-light-vision',
    name: '光照与黑暗视觉',
    nameEn: 'Light & Darkvision',
    summary: '明亮 / 微光 / 黑暗三档；微光下依赖视觉的察觉检定有劣势。',
    source: PHB,
  },
  {
    id: 'base-cover',
    name: '掩护',
    nameEn: 'Cover',
    summary: '半掩护 +2 AC/敏捷豁免，四分之三掩护 +5，全掩护无法被直接瞄准。',
    source: PHB,
  },
  {
    id: 'base-conditions',
    name: '标准条件',
    nameEn: 'Conditions',
    summary: '14 种标准状态（目盲/魅惑/耳聋/恐惧/受擒/失能/隐形/麻痹/石化/中毒/倒地/束缚/昏迷/力竭）。',
    source: PHB,
  },
  {
    id: 'base-initiative-surprise',
    name: '先攻与突袭',
    nameEn: 'Initiative & Surprise',
    summary: '战斗开始掷先攻排序；被突袭者首回合不能行动，且不能做反应。',
    source: PHB,
  },
];
