# 团组内创意工坊 — 技术设计

Feature Name: creative-workshop
Updated: 2026-12-02
Related: `requirements.md`（本目录）、`docs/roadmap/v0.9.md`（V9-6）

## Description

创意工坊是团组自制内容的管理层，覆盖装备、法术复合条目（法术 + 可选流程 + 绑定）与技能模板（角色特性/专长/职业能力）。DM 可直接发布，玩家提交提案由 DM 审核。所有内容只属于当前团组。

设计目标：

1. 复用既有图鉴、种子覆盖与流程编辑器，避免平行数据模型。
2. 用统一提交表承载草稿、提案、审核与修订历史。
3. 已发布内容仍落在原生库表中，既有选择器、角色卡、战斗与流程消费端零改动或小改动。
4. 法术复合条目发布走事务，避免法术、流程、绑定三者半成品。
5. 权限、可见性与团组隔离在服务端完成。
6. 既有自建条目无迁移风险，升级后按已发布条目读取。

## Architecture

```mermaid
graph TD
  A["DM 工坊 /workshop"] --> S["workshopStore"]
  B["玩家工坊 /player/workshop"] --> S
  S --> API["Functions /api/workshop/*"]
  API --> SUB["workshop_submissions"]
  API --> ABL["workshop_abilities"]
  API --> EQ["equipments"]
  API --> SP["spells"]
  API --> FL["flows (campaign_id)"]
  API --> BIND["spell_flow_bindings"]
  EQ --> LIB["既有装备库/选择器"]
  SP --> LIB2["既有法术库/选择器"]
  ABL --> PICK["角色自定义特性选择入口"]
  FL --> FEDIT["FlowEditor / 战斗流程运行时"]
  API --> EVT["通知事件（V9-4 接入）"]
```

| 层 | 职责 |
|----|------|
| `functions/api/workshop/_shared.ts` | 类型同构、状态机、校验、权限矩阵、投影 |
| `functions/api/workshop/index.ts` | 清单、草稿创建、草稿保存 |
| `functions/api/workshop/[id]/submit.ts` | 玩家提交与撤回 |
| `functions/api/workshop/[id]/review.ts` | DM 批准/驳回/直发 |
| `functions/api/workshop/[id]/archive.ts` | 归档、恢复、恢复种子、永久删除 |
| `functions/api/workshop/abilities.ts` | 已发布技能模板读取 |
| `src/lib/workshopApi.ts` | 客户端请求封装 |
| `src/data/workshopStore.ts` | 清单缓存、订阅、草稿内存态、8 件套风格 API |
| `src/lib/workshopState.ts` | 纯状态机与权限判定，供前端与探针复用 |
| `src/pages/Workshop.tsx` | DM 工坊：清单、审核队列、归档 |
| `src/pages/PlayerWorkshop.tsx` | 玩家提案与本人记录 |
| `src/components/workshop/WorkshopList.tsx` | 类型/状态/关键词筛选与条目卡片 |
| `src/components/workshop/WorkshopEditor.tsx` | 按类型分派装备/法术/技能编辑器 |
| `src/components/workshop/AbilityEditor.tsx` | 技能模板表单，复用 `Feature` 字段 |
| `src/components/workshop/ReviewPanel.tsx` | 审核详情、批准、驳回意见 |
| `src/components/workshop/SubmissionTimeline.tsx` | 版本与审核记录 |

路由：DM 端在 `src/App.tsx` 的 DM 路由组增加 `/workshop`；玩家端在 PlayerLayout 路由组增加 `/player/workshop`。导航入口分别加在 `Layout` 与 `PlayerLayout` 菜单。

## Data Models

### 提交与修订

```ts
export type WorkshopKind = 'equipment' | 'spell' | 'ability';

export type WorkshopStatus = 'draft' | 'pending' | 'published' | 'rejected' | 'withdrawn';

export interface WorkshopSubmission {
  id: string;
  campaignId: string;
  kind: WorkshopKind;
  /** 发布目标 id：种子覆盖时为种子 id，自建时为草稿生成的自建 id */
  targetId: string;
  /** 仅种子覆盖存在，指向种子条目 id */
  seedId?: string | null;
  status: WorkshopStatus;
  title: string;
  /** 类型对应的完整数据快照：EquipmentItem / Spell / WorkshopAbility */
  payload: unknown;
  /** 法术复合条目的流程快照；其余类型为空 */
  flowPayload?: unknown | null;
  authorId: string;
  reviewerId?: string | null;
  reviewNote?: string | null;
  revisionNo: number;
  revisionOf?: string | null;
  submittedAt?: number | null;
  reviewedAt?: number | null;
  publishedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}
```

`workshop_submissions` 是审计主表。`draft` 行可原地更新；进入 `pending` 后内容冻结；驳回或撤回后再提交时插入新行，`revisionOf` 指回上一行。已发布版本也保留在该表，作为不可变修订快照。

### 技能模板

```ts
export interface WorkshopAbility {
  id: string;
  campaignId: string;
  name: string;
  nameEn?: string;
  /** feat / class-feature / racial-trait / other */
  category: string;
  source: string;
  description: string;
  /** 复用 Feature 的机械字段 */
  feature: Feature;
  tags: string[];
  archived?: boolean;
  workshop?: WorkshopMeta;
  createdAt: number;
  updatedAt: number;
}
```

`Feature` 定义见 `src/types/character.ts:247`。技能模板只描述单个能力，不复用 `CharacterOption` 的完整种族/职业结构。

### 已发布条目元数据

装备与法术继续使用原生表。发布行在 `data` 中附加可选元数据：

```ts
export interface WorkshopMeta {
  submissionId: string;
  version: number;
  authorId: string;
  publishedAt: number;
  archived?: boolean;
  archivedAt?: number;
  archivedBy?: string;
}
```

旧自建条目没有 `workshop` 元数据时按已发布条目处理，不写迁移快照。工坊读取时生成「来源：既有自建」标签。

### 数据库迁移

新增 `migrations/0020_creative_workshop.sql`（以开工时最新编号为准）：

```sql
CREATE TABLE IF NOT EXISTS workshop_submissions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  seed_id TEXT,
  status TEXT NOT NULL,
  title TEXT NOT NULL,
  payload TEXT NOT NULL,
  flow_payload TEXT,
  author_id TEXT NOT NULL,
  reviewer_id TEXT,
  review_note TEXT,
  revision_no INTEGER NOT NULL DEFAULT 1,
  revision_of TEXT,
  submitted_at INTEGER,
  reviewed_at INTEGER,
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workshop_submissions_campaign
  ON workshop_submissions(campaign_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_workshop_submissions_target
  ON workshop_submissions(campaign_id, kind, target_id, revision_no DESC);

CREATE TABLE IF NOT EXISTS workshop_abilities (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workshop_abilities_campaign
  ON workshop_abilities(campaign_id, updated_at DESC);

ALTER TABLE flows ADD COLUMN campaign_id TEXT;
CREATE INDEX IF NOT EXISTS idx_flows_campaign
  ON flows(campaign_id, updated_at DESC);
```

`flows.campaign_id` 为 `NULL` 表示既有全局流程；工坊创建的流程写当前团组 id。`spell_flow_bindings` 不需要加列，绑定通过双方 id 与团组校验保证作用域。

## Components and Interfaces

### 状态机

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> pending: 提交
  pending --> published: DM 批准 / DM 直发
  pending --> rejected: DM 驳回
  pending --> withdrawn: 作者撤回
  rejected --> draft: 修订并新版本
  withdrawn --> draft: 修订并新版本
  published --> published: 再次修订发布（新版本）
```

允许迁移集中定义在 `src/lib/workshopState.ts`：

```ts
export const ALLOWED_TRANSITIONS: Record<WorkshopStatus, WorkshopStatus[]> = {
  draft: ['pending', 'published'],
  pending: ['published', 'rejected', 'withdrawn'],
  published: ['pending'],
  rejected: ['draft', 'pending'],
  withdrawn: ['draft', 'pending'],
};
```

DM 直发走 `draft → published`；玩家只能 `draft → pending` 与 `pending → withdrawn`。服务端以同一张表校验，前端只做按钮显隐。

### API

| 方法 | 路径 | 权限 | 说明 |
|------|------|------|------|
| GET | `/api/workshop?kind=&status=` | 团组成员 | 按角色投影清单 |
| POST | `/api/workshop/drafts` | 团组成员 | 新建草稿 |
| PUT | `/api/workshop/drafts/:id` | 作者或 DM | 保存 draft |
| POST | `/api/workshop/drafts/:id/submit` | 作者 | 提交待审 |
| POST | `/api/workshop/drafts/:id/withdraw` | 作者 | 撤回 pending |
| POST | `/api/workshop/drafts/:id/publish` | DM | 直接发布 |
| POST | `/api/workshop/submissions/:id/review` | DM | `{ action: 'approve' \| 'reject', note? }` |
| POST | `/api/workshop/items/:kind/:id/archive` | DM | 归档 |
| POST | `/api/workshop/items/:kind/:id/unarchive` | DM | 恢复 |
| POST | `/api/workshop/items/:kind/:id/reset-seed` | DM | 删除覆盖行，恢复种子 |
| DELETE | `/api/workshop/items/:kind/:id` | DM | 无引用自建条目永久删除 |
| GET | `/api/workshop/abilities` | 团组成员 | 已发布技能模板 |

所有端点先调用 `authenticateRequest` 与 `getCampaignContext`（`functions/_utils.ts:209`）。DM 判定复用 `assertCampaignWrite`（`functions/_utils.ts:261`）的语义；工坊不允许 `kind='proposal'` 的普通成员写通道绕过提交表。

### 发布事务

装备与技能模板：

1. 校验 submission 状态与负载。
2. `env.DB.batch` 写入原生库行或 `workshop_abilities`。
3. 同一批更新 submission 为 `published`、记录 reviewer/publishedAt。
4. 失败则不写入任何一行。

法术复合条目：

1. 校验法术与流程负载，流程执行既有编译校验入口。
2. 在同一 `env.DB.batch` 中写 `spells`、`flows`、`spell_flow_bindings`、`workshop_submissions`。
3. 流程 id 在团组作用域内唯一；重复绑定时复用已有绑定，不重复插入。
4. 通过 submission 的 `targetId` 与 `revisionNo` 做幂等保护，重复批准返回当前状态。

D1 `batch` 作为事务边界；实现时在探针中验证失败注入后四张表均无残留。

### 团组覆盖

复用 `src/data/libraryMerge.ts:29` 的 `mergeBaseline` 与 `src/data/libraryScope.ts:52` 的 `filterByCampaignScope`：

- 种子编辑写 `ovl-<campaignId>-<seedId>` 覆盖行。
- 种子删除写 `del-<campaignId>-<seedId>` 墓碑行。
- 恢复种子删除覆盖行或墓碑行。
- 工坊不修改种子仓库文件，不改 `public/seed/**`。

发布覆盖项时，原生 store 的 `saveItem` 已具备覆盖派生逻辑（`src/data/spellStore.ts:169`、`src/data/equipmentStore.ts:150`）。工坊 API 复用同一派生规则，避免前端 store 与服务端各写一套。

### 技能模板消费

`workshop_abilities` 发布后通过 `GET /api/workshop/abilities` 进入前端缓存。角色卡特性选择器增加「团组技能模板」分组，选中后把 `feature` 字段追加到 `character.features`。既有 `Feature` 经济字段（activation/resource/poolFormula/pool/cost/reaction）原样透传，战斗投影继续使用现有 `deriveFeatureActivation` 与池体系。

### 归档与引用

归档只改已发布行 `workshop.archived` 或 `workshop_abilities.data.archived`：

- 选择器查询追加 `archived != true`。
- `getById` 与角色卡引用解析不过滤归档行。
- 永久删除前检查 `characters.data`、角色日志、战斗记录与流程绑定引用；有引用返回 409。

## Correctness Properties

1. **团组隔离**：任何读写都带 `campaign_id`；跨团组 id 查询返回 404 或空集。
2. **权限不可绕过**：玩家对 review/publish/archive 的请求恒定 403；前端按钮隐藏不作为权限依据。
3. **状态机封闭**：只允许 `ALLOWED_TRANSITIONS` 中的迁移；非法迁移返回 409。
4. **提交快照不可变**：`pending`、`published`、`rejected` 行的 `payload` 与 `flow_payload` 不再被更新。
5. **发布原子性**：法术复合条目四个写入同事务成功或全部不生效。
6. **种子只读**：种子文件与种子基线行不被工坊修改；覆盖与墓碑以团组行为唯一写入面。
7. **引用完整性**：归档条目的 `getById` 仍返回数据；选择器不返回归档条目。
8. **幂等审核**：重复批准同一 submission 不产生第二条已发布版本或重复绑定。
9. **旧数据兼容**：无 `workshop` 元数据的既有自建行按已发布条目读取，字段不丢。
10. **技能字段透传**：技能模板发布后，`Feature` 的 activation/resource/pool 字段在角色卡与战斗投影中保持原值。

## Error Handling

| 场景 | 响应 | 前端处理 |
|------|------|----------|
| 未登录 | 401 | 跳转登录 |
| 非团组成员 | 403 | 提示「非当前团组成员」 |
| 玩家发布/审核/归档 | 403 | 隐藏入口防御 + 错误提示 |
| 非法状态迁移 | 409 | 刷新清单，展示当前状态 |
| 驳回缺审核意见 | 400 | 审核表单内联提示 |
| 必填字段缺失 | 400 + `fields` | 定位到表单字段 |
| 流程编译失败 | 400 + `flowErrors` | 在流程编辑器展示错误，不关闭审核面板 |
| 事务失败 | 500 | 保留草稿，提示重试；不显示已发布 |
| 删除有引用 | 409 + 引用摘要 | 建议归档 |
| 跨团组 id | 404 | 返回工坊清单 |

## Test Strategy

分层验证，优先数据级断言，UI 交互链人工验收：

1. **纯函数单元**：`workshopState` 的迁移矩阵、权限矩阵、版本号递增。
2. **合并/覆盖探针**：复用 `mergeBaseline` 测试，覆盖种子覆盖、墓碑、恢复、旧自建无元数据。
3. **API 权限探针**：D1 测试库或本地 dev server，断言玩家 review/publish/archive 均为 403，跨团组读取为空。
4. **事务探针**：注入流程写入失败，断言 `spells`、`flows`、`spell_flow_bindings`、`workshop_submissions` 均回到发布前状态。
5. **选择器可见性探针**：发布后选择器可见，pending/rejected 仅作者与 DM 可见，归档后选择器不返回但 `getById` 返回。
6. **人工验收**：三类编辑器、审核队列、玩家提案、归档恢复、法术流程复合发布各走一遍。

建议探针入口 `scripts/probes/probe-workshop.cjs`，只输出 FAIL 与汇总；改源码后冷重启 dev server 再跑。

构建门禁沿用仓库口径：`npx tsc -p tsconfig.app.json --noEmit` 与 `npm run build`。

## Delivery Phases

| 阶段 | 内容 |
|------|------|
| P1 | migration 0020 + 类型 + 状态机 + 清单/草稿/审核 API + `workshopStore` + 纯函数探针 |
| P2 | 装备工坊：新建、种子覆盖、恢复种子、DM 直发 + 玩家提案审核 |
| P3 | 技能模板：`workshop_abilities` + AbilityEditor + 角色卡自定义特性入口 |
| P4 | 法术复合条目：流程 campaign 归属、复合事务发布、绑定幂等 + 选择器联动 |
| P5 | 玩家工坊页面、审核通知接入、归档/永久删除、引用检查、旧自建条目纳入 |

## Compatibility and Migration

- `workshop_submissions` 与 `workshop_abilities` 为新增表，追加式迁移。
- `flows.campaign_id` 需兼容既有全局流程：`NULL` 即全局，旧查询继续可读；新流程写入当前团组。
- 既有装备/法术覆盖行无需回填；工坊按 `seedId` 判定覆盖来源。
- 既有自建行仅在读取时包装元数据视图，不回写数据库；首次在工坊编辑时再生成 submission 记录。
- 旧客户端继续走原图鉴 API；工坊是增量入口。

## Open Decisions

1. 玩家提案是否允许携带完整流程草稿。首期设计默认允许，复用 FlowEditor；若工期压缩可降级为玩家只提法术文本，流程由 DM 补全。
2. 覆盖条目的种子版本变化提示。首期只显示 `seedId` 与来源，不做种子 hash 差异告警；后续可加 `baseSeedHash`。
3. 技能模板的授予方式。首期只提供 DM 在角色卡选择器手动添加；玩家自助选取与成长任务联动留待后续。

## References

- `docs/roadmap/v0.9.md`：V9-6 版本定位与分期
- `migrations/0011_campaigns.sql:25`：`campaign_artifacts` 与团组作用域先例
- `functions/_utils.ts:209`：`getCampaignContext`
- `functions/_utils.ts:261`：`assertCampaignWrite`
- `src/data/libraryMerge.ts:29`：种子与云端增量合并
- `src/data/libraryScope.ts:52`：团组可见性过滤
- `src/data/spellStore.ts:169` / `src/data/equipmentStore.ts:150`：覆盖派生与保存
- `src/types/character.ts:247`：`Feature` 字段模型
- `migrations/0005_flow_drafts.sql`：流程草稿先例
- `migrations/0007_spell_flow_bindings.sql`：法术流程绑定
