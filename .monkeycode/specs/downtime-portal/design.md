# 休整期入口（玩家侧声明与计划结算）技术设计

Feature Name: downtime-portal
Updated: 2026-12-17
上游：`travel-and-downtime`（design.md 的隔离态 / 日预算 / 投送模型全部沿用）。

## Description

在既有休整场景模型上新增玩家侧交互层。DM 以场景级开关开放休整期入口；玩家在入口内从 DM 预置活动列表择取一项声明为当日计划（手作需审批，其余四类即时生效）；声明角色自动进入隔离态开始独立计时；DM 推进休整场景天数时逐日自动结算（非休整 ≤16h 记 1 工日、扣每日支出、完成触发产出）；卡片展示进度；DM 关闭时裁定当日进度是否计入。

## Architecture

```mermaid
graph LR
    subgraph Player["玩家端"]
        PD["PlayerDowntime 页面"]
        DD["DeclareDialog 声明弹窗"]
        RD["RecuperateEffectDialog 效果选择"]
    end
    subgraph Cloud["云端 Functions"]
        PGET["GET /api/story/downtime-portal 投影"]
        PPOST["POST /api/story/downtime-plan 声明"]
        PREC["POST /api/story/downtime-recuperate 效果"]
        DR["POST /api/table/decision-request 手作审批扩展"]
        ART["campaign_artifacts(story)"]
        CHARS["characters 表"]
    end
    subgraph DM["DM 端"]
        SE["SceneEditor 活动配置 + 开关"]
        SNB["StoryNowBar 推进天结算"]
        AC["审批卡（工具展示）"]
        CD["关闭裁定弹窗"]
    end
    PD --> PGET --> ART
    DD --> PPOST --> ART
    DD -->|crafting| DR
    AC -->|通过| ART
    RD --> PREC --> CHARS
    SNB --> ART
    SNB --> CHARS
    CD --> ART
```

数据通道分工：
- **玩家读**：新投影端点 `GET /api/story/downtime-portal`。上游 `GET /api/story` 对玩家返回空数组（`projectArcsForViewer`），玩家侧入口页从本端点取当前休整场景的公开子集（portalOpen、活动公开字段、自己绑定角色的 plan 与进度）。
- **玩家写（无需审批 4 类）**：`POST /api/story/downtime-plan` 服务端权威 patch 剧情弧的 `isolations`；手作经 `decision-request`（扩展 decisionKind）由 DM 审批通过后 DM 端 `storyStore.saveArc` 激活。
- **玩家写（休养效果）**：`POST /api/story/downtime-recuperate` 服务端 patch 角色 `statuses`（玩家无角色卡写权限，`characters/[id].ts` 仅 isAdmin 可写）。
- **DM 写**：沿用 `storyStore.saveArc`（乐观锁）+ `characterStore`（DM 有角色卡写权限）。

## Components and Interfaces

### 后端（functions/api/story/）

| 文件 | 职责 |
|------|------|
| `downtime-portal.ts` | `GET` 玩家投影：当前休整场景（`storyNowStore` 对应的云端存储见下）+ 公开活动列表 + 自己角色的 plan 状态 |
| `downtime-plan.ts` | `POST` 玩家声明：绑定角色 + portalOpen + kind 白名单校验 → patch `isolations[characterId]`（plan + isolated=true）|
| `downtime-recuperate.ts` | `POST` 休养效果：plan active 且 recuperationPending → patch character statuses 结束选定实例 + 写 character_logs |

「当前休整场景」的云端判定：`storyNowStore` 是 DM 本地 localStorage。云端投影改为「当前帷幕」的云端等价物——查询 `story_now` 单例 artifact（若已云端化）或按场次时间最近的活动休整场景。侦查项：`storyNowStore` 已走 `queueSingletonPut` 云端同步（`artifactSync`），投影端点读同一 singleton artifact。

### 前端（src/）

| 文件 | 职责 |
|------|------|
| `types/story.ts` | 扩展类型（见 Data Models） |
| `data/downtimeSettlement.ts` | 结算纯引擎：`settlePlanDay`（credit 判定 / 扣费 / 完成）；产出落账副作用层 |
| `data/recoveryBlockingRules.ts` | 恢复妨碍名单：筛选 `statusLibrary` 中 `effects[].type === 'healing_block'` 的定义 id 集合（现库仅 `no_heal`，未来疾病/毒素定义挂同一 effect 类型即自动入列） |
| `lib/downtimePortalApi.ts` | 投影 / 声明 / 效果端点封装（apiFetch） |
| `pages/PlayerDowntime.tsx` | 玩家入口页（路由 `/player/downtime`，PlayerLayout + App.tsx 注册） |
| `components/downtime/PlanCard.tsx` | 计划卡片（类型 / 目标 / 进度条 / 剩余天数 / 每日支出 / 状态角标） |
| `components/downtime/DeclareDialog.tsx` | 声明弹窗：活动列表择取 → kind 分支目标选择（EquipmentPicker 复用 / 自由输入）→ 声明提交 |
| `components/downtime/RecuperateEffectDialog.tsx` | 休养效果选择：名单 ∩ 角色活跃状态 → 自动终止 |
| `components/story/SceneEditor.tsx` | 扩展：活动 kind 选择器、kind 分支目标选择器、每日支出、入口开关 |
| `components/story/StoryNowBar.tsx` | `handleAdvanceDowntime` 挂结算钩子（逐天调用结算引擎 + saveArc） |
| `components/roundtable/` | 手作审批卡（复用 decision 卡骨架 + 角色背包「工具」分类展示） |

### EquipmentPicker 复用

- 手作：`filterSelectable={(it) => it.category !== '卷轴' && !it.scrollSpellId && !isMagicGenerator}` 排除魔法泛条目与卷轴；选中回填 `targetItemId + targetText`。
- 抄录卷轴：直接选卷轴分类条目（含法术卷轴模板），回填同上。
- 训练（工具）：筛选 `category === '工具'`；语言纯手动输入。

## Data Models

```ts
// types/story.ts 新增/扩展
export type DowntimeActivityKind =
  | 'crafting' | 'profession' | 'recuperation' | 'training' | 'scrollScribing';

export interface StoryDowntimeActivity {
  id: string;
  label: string;
  kind: DowntimeActivityKind;              // 新；缺省 'crafting'（向后兼容）
  targetText: string;                       // 新；精确目标展示文本
  targetItemId?: string;                    // 新；picker 绑定的装备库条目 id
  targetProficiencyName?: string;           // 新；training 落点名
  targetProficiencyKind?: 'tools' | 'languages';
  costDays: number;
  dailyCostGp?: number;                     // 新；每日支出（gp，缺省 0）
  checkKind?: string;                       // recuperation 检定
  dc?: number;
  assigneeCharacterIds: string[];
  rewardNote?: string;
  taskMessageIds?: string[];                // 保留 DM 手动投送路径
}

export interface DowntimePlan {
  activityId: string;
  kind: DowntimeActivityKind;
  targetText: string;
  targetItemId?: string;
  targetProficiencyName?: string;
  targetProficiencyKind?: 'tools' | 'languages';
  workdayCost: number;
  dailyCostGp?: number;
  progressWorkdays: number;
  recuperationCounter: number;              // 距下次休养触发的已计工日
  recuperationPending: boolean;             // 检定已回填、待玩家选效果
  declaredAt: number;
  status: 'pendingApproval' | 'active' | 'completed' | 'revoked';
}

export interface StoryDowntimeInfo {
  days?: number;
  activities?: StoryDowntimeActivity[];
  portalOpen?: boolean;                     // 新；缺省 false
  isolations?: Record<string, CharacterDowntimeState>;
}

export interface CharacterDowntimeState {
  characterId: string;
  isolated: boolean;
  timerDays: number;
  entries: DowntimeTimeEntry[];
  plan?: DowntimePlan;                      // 新；当前计划（revoked/completed 移入 history）
  planHistory?: DowntimePlan[];             // 新；保留累计进度供重新声明
}
```

后端 `normalizeDowntimeInfo` / `normalizeScene`（functions/api/story/_shared.ts）同步归一化新字段：kind 白名单归一、portalOpen 布尔、plan 数值兜底。

## Correctness Properties

1. **单计划占用**：一名角色同一时刻至多一个 `pendingApproval` 或 `active` 状态的 plan；`revoked`/`completed` 释放占用并移入 `planHistory`。
2. **入口门禁**：`portalOpen !== true` 时声明端点拒绝（服务端权威）；前端隐藏入口仅为表现层。
3. **结算口径一致**：plan credit 判定复用 `downtimeBudget.evaluateDayBudget`（≤960 分钟 → 1），与上游日预算引擎同源。
4. **完成即停**：`progressWorkdays` 上限为 `workdayCost`；一次推进多天时逐天结算、达标即完成，后续天数不再累计。
5. **扣费前置**：每日支出扣费失败（gp 不足）→ 当日 credit 0，计划保持 active，DM 收到通知。
6. **隔离生命周期**：声明（激活）→ isolated=true；plan revoked/completed → isolated=false；`timerDays`/`entries`/`planHistory` 保留。
7. **无审批类型白名单**：`profession`/`recuperation`/`training`/`scrollScribing` 声明即时生效；`crafting` 一律走审批，端点拒绝直接激活。
8. **恢复妨碍名单单一事实源**：名单由 `effects[].type === 'healing_block'` 派生，代码与状态库同步，无独立手抄列表。
9. **并发安全**：玩家声明端点服务端 patch 时 bump 场景所属弧 `updatedAt`；DM 端保存遇 409 走既有刷新提示。

## Error Handling

| 场景 | 处理 |
|------|------|
| 声明时角色已有占用计划 | 409「已有进行中的休整计划」 |
| 声明时 portal 已关闭 / 非休整场景 | 403 |
| 手作审批通过时角色已被其他计划占用 | 审批卡提示冲突，要求先撤回现有计划 |
| 每日支出扣费不足 | credit 0 + 账本条目「休整支出欠费」+ 通知 DM |
| 休养效果选择时状态已失效 / 不在名单 | 409，前端刷新名单 |
| 推进天时 plan 已 completed | 跳过结算 |
| 投影端点无当前休整场景 | 返回 `{ portalOpen: false, activities: [], plans: [] }`，入口页显示「暂无开放休整」 |
| 产出发放失败（装备实例创建异常） | plan 标记 completed 但账本记录发放失败，DM 手动补发 |

## Test Strategy

- **数据级探针 `probe-downtime-portal.cjs`**（jiti 直调）：
  - 结算引擎：≤16h credit 1 / >16h credit 0 / 扣费成功与欠费 / 达标即停 / 多天连推逐日结算
  - 恢复妨碍名单：healing_block 派生、名单 ∩ 角色活跃状态交集、终止后 isActive=false
  - 计划状态机：声明 → active → completed/revoked；单计划占用约束；history 保留进度
  - 产出落账：training 熟练项追加（含同名去重）、picker 绑定手作/抄卷轴发放、纯文本手作仅落账
- **后端 esbuild 语法门禁** + 人工双浏览器 E2E：声明 → 卡片进度 → 审批流 → 关闭裁定全链路。

## Phasing

- **分期一（本期）**：全部上述内容；专业实践仅做声明与工日记录（无生活方式联动）。
- **分期二（待定区）**：生活方式系统（俭朴/舒适/富裕）与专业实践维持判定；疾病/毒素豁免优势规则；休养效果扩展（疾病/毒素类 healing_block 定义入库后自动进名单）。

## References

- 上游规格：`.monkeycode/specs/travel-and-downtime/design.md`
- 日预算引擎：`src/data/downtimeBudget.ts`
- 隔离助手：`src/data/downtimeIsolation.ts`
- 剧情归一化：`functions/api/story/_shared.ts`（`normalizeDowntimeInfo`）
- 审批通道：`functions/api/table/decision-request.ts`（`DECISION_KINDS` 白名单扩展）
- 恢复妨碍效应：`src/data/statusLibrary.ts`（`no_heal` / `healing_block`）
- 装备选择器：`src/components/EquipmentPicker.tsx`（`filterSelectable`）
