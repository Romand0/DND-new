// 剧情全周期管理：DM 剧情笔记树（本模块权威结构）
// 经济账本与道具的视图类型见文件末尾；源记录本身不在此定义。

export type StorySceneStatus = 'planned' | 'active' | 'done' | 'skipped';
export type StoryArcStatus = 'planned' | 'active' | 'closed';
export type StoryArcKind = 'main' | 'side' | 'personal';
export type StoryObjectiveKind = 'main' | 'side' | 'personal';
export type StoryObjectiveOutcome = 'pending' | 'met' | 'missed' | 'dropped';

/** 场景类型：缺省 standard，旅行/战斗/休整为叙事场景的专用变体 */
export type StorySceneType = 'standard' | 'travel' | 'encounter' | 'downtime';
export type TravelPace = 'fast' | 'normal' | 'slow';

export interface StoryTravelInfo {
  fromLocation?: string;
  toLocation?: string;
  days?: number;
  pace?: TravelPace;
}

/** 休整计划活动类型：决定玩家声明通道与产出落账路径 */
export type DowntimeActivityKind =
  | 'crafting'
  | 'profession'
  | 'recuperation'
  | 'training'
  | 'scrollScribing';

/** 休整活动库条目：独立于剧情场景，DM 可随时投送/收回 */
export interface DowntimeActivity {
  id: string;
  label: string;
  kind: DowntimeActivityKind;
  targetText?: string;
  targetItemId?: string;
  targetProficiencyName?: string;
  targetProficiencyKind?: 'tools' | 'languages';
  dailyCostGp?: number;
  assigneeCharacterIds: string[];
  costDays: number;
  checkKind?: string;
  dc?: number;
  rewardNote?: string;
  createdAt: number;
  updatedAt: number;
}

/** 活动投送记录：activityId → 已派发任务消息 id 列表 */
export interface DowntimeDispatchRecord {
  messageIds: string[];
  dispatchedAt: number;
}

/** 按角色投送的休整期入口（邀请）：存在即玩家桌面显示休整入口，DM 可收回并提前结算 */
export interface DowntimeInvitation {
  characterId: string;
  dispatchedAt: number;
}

/** 休整期运行态（团组单例）：按角色入口邀请、角色隔离态、投送记录 */
export interface DowntimeRuntimeState {
  id: string;
  campaignId?: string;
  invitations: Record<string, DowntimeInvitation>;
  isolations: Record<string, CharacterDowntimeState>;
  dispatches: Record<string, DowntimeDispatchRecord>;
  updatedAt: number;
}

/** 旧版场景挂载活动（仅保留给旧数据迁移与后端兜底读取） */
export interface StoryDowntimeActivity {
  id: string;
  label: string;
  kind?: DowntimeActivityKind;
  /** 精确目标展示文本（如制作的物品名、训练的语言/工具名） */
  targetText?: string;
  /** picker 绑定的装备库条目 id（手作产出 / 抄录卷轴源） */
  targetItemId?: string;
  /** training 落熟练项点名 */
  targetProficiencyName?: string;
  targetProficiencyKind?: 'tools' | 'languages';
  /** 每日支出（gp），缺省 0 */
  dailyCostGp?: number;
  assigneeCharacterIds: string[];
  costDays: number;
  checkKind?: string;
  dc?: number;
  rewardNote?: string;
  /** 已投送生成的 task 消息 id 列表；非空视为已派发（幂等判据） */
  taskMessageIds?: string[];
}

/** 玩家侧休整计划：声明 → 逐日结算 → 完成产出 / 撤回保留进度 */
export interface DowntimePlan {
  /** 旧活动库条目 id（纠偏后计划由玩家声明产生；仅旧快照保留，新声明为空） */
  activityId?: string;
  kind: DowntimeActivityKind;
  targetText: string;
  targetItemId?: string;
  targetProficiencyName?: string;
  targetProficiencyKind?: 'tools' | 'languages';
  workdayCost: number;
  dailyCostGp?: number;
  /** 持续型计划（profession/recuperation）：无完成目标，progress 不封顶，仅由收回入口/换活动终止 */
  ongoing?: boolean;
  progressWorkdays: number;
  /** 距下次休养检定触发的已计工日（recuperation 专用） */
  recuperationCounter: number;
  /** 休养检定已回填、待玩家选恢复效果 */
  recuperationPending: boolean;
  declaredAt: number;
  status: 'pendingApproval' | 'active' | 'completed' | 'revoked';
}

/** 非休整耗时条目：角色某休整日用于明确非休整活动的时间 */
export type DowntimeTimeSource = 'rest_short' | 'rest_long' | 'spell_hourly' | 'dm_manual';

export interface DowntimeTimeEntry {
  id: string;
  /** 该角色独立计时器上的第几天（1-based） */
  downtimeDay: number;
  minutes: number;
  source: DowntimeTimeSource;
  note?: string;
}

/** 角色级隔离态：独立计时器 + 该角色的日预算条目 + 当前休整计划 */
export interface CharacterDowntimeState {
  characterId: string;
  isolated: boolean;
  /** 独立计时器：已推进的休整日数 */
  timerDays: number;
  entries: DowntimeTimeEntry[];
  /** 当前计划；revoked/completed 后移入 planHistory 并清空 */
  plan?: DowntimePlan;
  /** 历史（撤回/完成）计划，保留累计进度供重新声明 */
  planHistory?: DowntimePlan[];
}

export interface StoryDowntimeInfo {
  days?: number;
  activities?: StoryDowntimeActivity[];
  /** 玩家侧休整期入口开关；缺省关闭 */
  portalOpen?: boolean;
  /** 角色级隔离态；key = characterId */
  isolations?: Record<string, CharacterDowntimeState>;
}

export interface StoryEntityRef {
  kind: 'equipment' | 'spell' | 'monster' | 'rule';
  id: string;
  label: string;
}

export interface StorySnippet {
  id: string;
  text: string;
  refs?: StoryEntityRef[];
}

export interface StoryTime {
  gameDate?: string;
  gameMinute?: number;
  sessionNo?: number;
  order: number;
}

export interface StoryLocation {
  name: string;
  region?: string;
  battlegroundId?: string;
}

export interface StoryRoster {
  characterIds: string[];
  npcIds: string[];
  absentCharacterIds: string[];
}

export interface StoryPlannedObjective {
  id: string;
  kind: StoryObjectiveKind;
  title: string;
  assigneeIds: string[];
  outcome: StoryObjectiveOutcome;
}

export interface StoryCurrency {
  pp: number;
  gp: number;
  ep: number;
  sp: number;
  cp: number;
}

export interface StoryPlannedReward {
  currency?: StoryCurrency;
  items?: { name: string; quantity: number; equipmentId?: string }[];
  experience?: number;
  notes?: string;
}

export interface StorySceneConnection {
  /** 相邻节点（场景）id */
  toSceneId: string;
  /** 通道语义标注，如「北门 → 大厅」 */
  label?: string;
}

export interface StoryScene {
  id: string;
  chapterId: string;
  title: string;
  status: StorySceneStatus;
  time: StoryTime;
  location: StoryLocation;
  roster: StoryRoster;
  snippets: StorySnippet[];
  dmNotes?: string;
  plannedObjectives: StoryPlannedObjective[];
  plannedReward: StoryPlannedReward;
  dependsOn: string[];
  resultNotes?: string;
  settlementSummary?: string;
  combatRecordId?: string;
  skipReason?: string;
  /** 场景类型；缺省按 standard 处理 */
  sceneType?: StorySceneType;
  travelInfo?: StoryTravelInfo;
  downtimeInfo?: StoryDowntimeInfo;
  /** 节点网邻接：从本场景出发可去的房间；双向边由两端各自存一份 */
  connections?: StorySceneConnection[];
  createdAt: number;
  updatedAt: number;
}

export interface StoryChapter {
  id: string;
  title: string;
  summary: string;
  order: number;
  scenes: StoryScene[];
  createdAt: number;
  updatedAt: number;
}

export interface StoryArc {
  id: string;
  campaignId: string;
  title: string;
  summary: string;
  status: StoryArcStatus;
  kind: StoryArcKind;
  chapters: StoryChapter[];
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

/** 当前帷幕所处的叙事轨道；free 表示脱离既有剧情线的自由推进 */
export type StoryTrack = StoryArcKind | 'free';

/**
 * 当前帷幕：DM 维护的「现在」——本质是场景游标。
 * 标题、地点、场次、轨道均由所指向的场景 + 剧情线派生，不在此重复存储；
 * 时间以 gameTime + calendar 为准。sceneId 为空表示自由推进（未归档临时场景）。
 */
export interface StoryNow {
  id?: string;
  campaignId?: string;
  /** 当前场景游标；为空表示自由推进 */
  sceneId?: string;
  /** 自由推进标签；sceneId 存在时由场景派生，忽略此字段 */
  freeLabel?: string;
  updatedAt: number;
}

export type LedgerSourceKind = 'check' | 'item' | 'treasure' | 'spell' | 'growth' | 'rest' | 'downtime';

export interface StoryLedgerLink {
  id: string;
  campaignId: string;
  sceneId: string;
  sourceKind: LedgerSourceKind;
  sourceId: string;
  characterId?: string;
  note?: string;
  occurredAt?: number;
  createdBy: string;
  createdAt: number;
}

export interface LedgerEntryView {
  linkId: string;
  sceneId: string;
  sourceKind: LedgerSourceKind;
  sourceId: string;
  characterId?: string;
  note?: string;
  title: string;
  amountText?: string;
  occurredAt: number;
  invalid?: boolean;
}

export interface LedgerSummary {
  itemCount: number;
  currency: StoryCurrency;
  experience: number;
  spellSlots: Record<number, number>;
}

export interface LedgerResponse {
  entries: LedgerEntryView[];
  summary: LedgerSummary;
}

/** 战役级回顾条目：账本条目 + 所属场景的场次/游戏时间元数据 */
export interface StoryTimelineEntry extends LedgerEntryView {
  sceneTitle: string;
  chapterTitle: string;
  arcTitle: string;
  sessionNo?: number;
  gameDate?: string;
  gameMinute?: number;
  sceneOrder?: number;
}

export interface StoryTimelineResponse {
  entries: StoryTimelineEntry[];
}

export type HandoutKind = 'letter' | 'map' | 'notice' | 'other';

export interface StoryHandout {
  id: string;
  campaignId: string;
  sceneId?: string;
  kind: HandoutKind;
  title: string;
  body: string;
  imageUrl?: string;
  targetUserIds: string[];
  createdBy: string;
  createdAt: number;
  recalledAt?: number;
  readAt?: number;
  favoritedAt?: number;
  /** DM 视角已读人数；玩家视角同样返回但不作为主信息 */
  readCount?: number;
}
