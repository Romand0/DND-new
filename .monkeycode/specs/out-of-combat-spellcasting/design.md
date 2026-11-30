# 战斗外施法申报技术设计

Feature Name: out-of-combat-spellcasting
Updated: 2026-11-29

## Description

本设计把战斗外施法拆成两层：**声明层**负责让 DM 知情并裁定目标、场景与最终效果；**经济层**负责法术位、卷轴、消耗型材料与施法日志。系统复用圆桌信箱作为传输与审批通道，复用现有法术材料评估规则作为成本依据，不进入战斗引擎，不计算结果、射程或豁免。

首期范围：玩家从角色卡发起申报，DM 在圆桌审批；通过时原子扣费并写日志；驳回、撤回不扣费。DM 代录作为第三阶段能力。

当前形态为极薄申报：目标、区域、段数与效果主要由口头交流界定，申报单只保留一句可选 `note`；`targetText`/`effectText`/`roll` 保留为兼容字段（旧消息仍可展示），新申报不再录入。

## Architecture

```mermaid
flowchart LR
  A["玩家角色详情 / 玩家圆桌"] --> B["OutOfCombatCastDialog"]
  B --> C["POST /api/table/spell-request"]
  C --> D["服务端成本引擎 _spellCost.ts"]
  D --> E["table_messages spell_request"]
  E --> F["DM 圆桌 SpellDeclarationCard"]
  F --> G["POST /api/table/spell-decision"]
  G --> H["审批落账 batch"]
  H --> I["characters.data 扣费"]
  H --> J["character_logs spell_cast"]
  H --> K["table_messages spell_result"]
  J --> L["剧情账本 spell 候选"]
  K --> A
```

消息仍遵守圆桌三条既有原则：请求与结果两条不可变消息、状态只回填 `status`/`reply_message_id`、新类型沿用同一信箱。`table_messages` 已具备通用字段，本功能**不新增迁移**。

## Components and Interfaces

| 组件 | 位置 | 职责 |
|------|------|------|
| 施法声明类型 | `src/types/spellCast.ts`（新增） | 请求/裁定载荷、成本快照、施法方式联合类型 |
| 圆桌类型扩展 | `src/types/roundTable.ts` | `TableMessageType` 增加 `spell_request`/`spell_result` |
| 客户端报价 | `src/lib/outOfCombatCast.ts`（新增） | 根据角色、法术、方式生成预览成本与警告；只做展示，服务端为准 |
| 玩家申报弹窗 | `src/components/OutOfCombatCastDialog.tsx`（新增） | 选法术/卷轴、选环级、填写目标与效果、展示成本 |
| 角色详情入口 | `src/pages/CharacterDetail.tsx` | 法术区增加「战斗外施法」按钮，打开申报弹窗 |
| 玩家圆桌记录 | `src/pages/PlayerRoundTable.tsx` | 展示待审批/已裁定申报，接收结果并刷新角色 |
| DM 审批卡 | `src/components/roundtable/SpellDeclarationCard.tsx`（新增） | 展示声明、成本、材料状态；通过/驳回/豁免材料 |
| DM 圆桌记录 | `src/pages/RoundTable.tsx` | 接入审批卡与待处理分组 |
| 客户端 API | `src/lib/api.ts` | `sendSpellRequest`/`sendSpellDecision`/`cancelSpellRequest`/`recordSpellCast` |
| 请求端点 | `functions/api/table/spell-request.ts`（新增） | 校验绑定、法术范围、成本，写 `spell_request` |
| 裁定端点 | `functions/api/table/spell-decision.ts`（新增） | DM 审批，条件扣费、写日志、写 `spell_result` |
| 撤回端点 | `functions/api/table/spell-cancel.ts`（新增） | 玩家撤回 pending；DM 取消 |
| 服务端成本引擎 | `functions/api/table/_spellCost.ts`（新增） | 解析法术、卷轴、材料，生成成本与扣费计划；纯函数 |
| 服务端落账纯函数 | `functions/api/table/_spellSettle.ts`（新增） | 在角色对象上应用扣费，返回日志详情与补偿计划 |
| 圆桌共享 | `functions/api/table/_shared.ts` | 新载荷类型、`findDmUserId` 复用、状态校验 |

## Data Models

```ts
export type SpellCastMethod = 'slot' | 'ritual' | 'scroll';

export interface SpellCastMaterialStatus {
  name: string;
  key: string;
  status: 'have' | 'pouch' | 'focus' | 'missing';
  consumed: boolean;
  costGp?: number;
}

export interface SpellCastCost {
  method: SpellCastMethod;
  slotLevel?: number;
  slotUsedBefore?: number;
  slotUsedAfter?: number;
  slotMax?: number;
  scrollChildId?: string;
  scrollName?: string;
  scrollLevel?: number;
  materials: SpellCastMaterialStatus[];
  consumption: { childId: string; name: string; quantity: number }[];
  satisfied: boolean;
  warnings: string[];
}

export interface SpellCastRequestPayload {
  characterId: string;
  characterName: string;
  spellId: string;
  spellName: string;
  spellLevel: number;
  method: SpellCastMethod;
  slotLevel?: number;
  scrollChildId?: string;
  targetText: string;
  effectText: string;
  sceneId?: string;
  locationText?: string;
  gameTimeLabel?: string;
  note?: string;
  spellMeta: {
    castingTime: string;
    range: string;
    duration: string;
    concentration: boolean;
    ritual: boolean;
    componentsText: string;
  };
  cost: SpellCastCost;
  baseUpdatedAt: number;
  declaredAt: number;
}

export interface SpellCastApplied {
  slotLevel?: number;
  slotUsedBefore?: number;
  slotUsedAfter?: number;
  consumed: { childId: string; name: string; quantity: number }[];
  waivedMaterials?: boolean;
  logId: string;
  characterUpdatedAt: number;
}

export interface SpellCastDecisionPayload {
  replyTo: string;
  approved: boolean;
  reason?: string;
  decidedAt: number;
  applied?: SpellCastApplied;
}
```

`SpellCastCost` 是服务端生成并存入 `spell_request.payload.cost` 的权威快照；客户端预览不提交成本字段，避免伪造。`baseUpdatedAt` 取创建时 `characters.updated_at`。

## Cost Algorithm

1. 读取角色行 `data` 与 `updated_at`，校验角色属于当前团组、玩家绑定关系成立。
2. 按 `spellId` 查询 `spells` 表，校验 `campaign_id` 为空或等于角色团组；解析 `data` 为法术对象。
3. 校验法术来源：
   - `slot`/`ritual`：角色 `spells.cantrips` 或 `spells.custom` 含同名法术。
   - `scroll`：角色背包存在 `scrollSpellId === spell.id` 或 `scrollSpellName === spell.name` 的卷轴实例。
4. 校验方式：
   - `slot`：法术环级 0 时禁止选环级；环级 ≥ 法术基础环级；`used < max`。
   - `ritual`：`spell.ritual === true`；不占法术位；展示原施法时间加 10 分钟。
   - `scroll`：卷轴存在；使用卷轴环级；不占法术位；不评估材料。
5. 材料评估：复用 `resolveMaterialRequirements`/`evaluateSpellMaterials` 规则，使用角色完整背包、`heldIds: null`（战斗外不检查手持）、职业匹配法器。扩展到 `ignoreScroll: true`，避免按法术位施法时误把同法术卷轴当作材料替代并扣卷轴。
6. 生成 `consumption`：选择法术位时不产生卷轴消耗；选择卷轴时只产生一张卷轴消耗；消耗型材料按评估结果各一份。
7. 生成 `warnings`：材料缺失、仪式能力未建模、卷轴环级与法术基础环级不一致、专注提示。
8. 请求创建时服务端重新计算成本并覆盖客户端预览；成本不满足仍可提交，但标记 `satisfied=false`，由 DM 决定驳回或豁免。

服务端 `_spellCost.ts` 与前端 `src/lib/outOfCombatCast.ts` 保持同口径。现有工程不在 `functions` 与 `src` 之间跨目录导入业务模块，因此首期采用双实现，并用 parity 探针对照关键样例；后续若抽出 `shared/` 再收敛。

## Approval and Settlement

审批只处理经济账，不计算结果。成功路径：

1. 校验 `auth` 是当前团组 DM；读取 `spell_request`，状态必须 `pending`，`to_user_id` 为当前 DM。
2. 重新读取角色与法术，生成最新成本；与请求内成本比较。角色版本变化或资源变化时返回 409，并附带最新成本。
3. 使用 `env.DB.batch` 写四件事：
   - 条件更新 `characters`：`WHERE id = ? AND updated_at = ?`，写入扣费后的 `data`、`updated_at`。
   - 写入 `character_logs`：`category='spell'`、`kind='spell_cast'`、`source='out_of_combat'`。
   - 更新 `table_messages`：请求 `status='answered'`、`reply_message_id=resultId`、`updated_at`。
   - 插入 `spell_result` 消息，`from_user_id=DM`、`to_user_id=玩家`。
4. 批次返回后检查角色更新 `meta.changes`。若为 0，执行补偿批次：删除本次日志、删除结果消息、把请求恢复为 `pending`，返回 409。补偿逻辑由 `_spellSettle.ts` 生成，保证冲突时不扣费。
5. 成功后返回 `spell_result` 与更新后的角色对象；玩家端用返回角色刷新本地缓存。

扣费规则：

- 法术位：`used += 1`，服务端校验后不超过 `max`；戏法与仪式不改变 `used`。
- 卷轴：按 `childId || id` 找实例，`quantity -= 1`；归零时从 `equipment` 移除。
- 消耗型材料：按成本快照逐项 `quantity -= 1`；归零移除。
- DM 豁免材料：请求体 `waiveMaterials: true` 且 `reason` 非空；日志记录 `waivedMaterials`，不产生材料消耗。
- 重复审批：请求已 `answered` 时返回已有结果与 `idempotent: true`，不再扣费。

## API

| 方法 | 路径 | 权限 | 说明 |
|------|------|------|------|
| POST | `/api/table/spell-request` | 登录玩家（绑定角色）或 DM | 创建申报，服务端计算成本 |
| POST | `/api/table/spell-decision` | 团组 DM | 通过/驳回；通过时扣费并写日志 |
| POST | `/api/table/spell-cancel` | 申报玩家或团组 DM | 撤回/取消 pending 申报 |
| POST | `/api/table/spell-record` | 团组 DM | 第三阶段：DM 代录并直接落账 |
| GET | `/api/table/inbox` | 登录成员 | 复用现有信箱，返回新类型消息 |

请求体示例：

```json
{
  "characterId": "ch-1",
  "spellId": "spell-fireball",
  "method": "slot",
  "slotLevel": 3,
  "targetText": "酒馆后巷的四个强盗",
  "effectText": "火球在巷口爆开，优先点燃木箱",
  "sceneId": "scene-12",
  "locationText": "无冬城·后巷",
  "gameTimeLabel": "第二日黄昏"
}
```

审批请求体：

```json
{
  "replyTo": "msg-uuid",
  "approved": true,
  "reason": "目标与场景成立",
  "waiveMaterials": false
}
```

## UI Flow

极薄模型：界面只守经济账，目标/效果/结果以口头交流与 DM 裁定为主，申报单仅保留一句可选说明。

1. 玩家在角色详情法术区点「战斗外施法」，弹窗左侧选择已知法术或卷轴，右侧显示施法时间、射程、持续时间、成分与成本。
2. 玩家选择方式：法术位（含升环）、仪式（仅仪式法术）、卷轴（仅匹配卷轴）；可按机械表给出一行只读参考（检定方式/参考伤害骰/段数），说明栏可选填一句后提交。
3. 提交成功后弹窗关闭，圆桌显示「等待 DM 审批」卡片；玩家可撤回。
4. DM 圆桌待处理区出现审批卡，展示法术、方式、环级、材料状态与可选说明。
5. DM 通过、驳回或勾选「豁免材料」并填写理由。通过后卡片显示扣费结果；玩家圆桌出现裁定结果。
6. 玩家收到结果后调用 `characterStore` 的远端刷新，确保法术位与背包与云端一致。

## Correctness Properties

1. 申报创建不改变角色资源；只有 DM 通过才扣费。
2. 驳回、撤回、取消均不改变法术位、卷轴或材料。
3. 同一申报最多扣费一次；重复通过返回既有结果。
4. 角色版本冲突时审批失败且无资源变化、无新日志、无新结果消息。
5. 法术位 `used` 在扣费后不超过 `max`，且不小于扣费前。
6. 卷轴与消耗型材料每次施法只扣一份；实例数量归零后从背包移除。
7. 仪式与戏法不扣法术位；卷轴施法不扣法术位与材料。
8. 未习得且无匹配卷轴的法术不能创建申报。
9. 施法日志与角色扣费在同一批次提交；日志包含申报单号、场景与成本。
10. 玩家只能操作绑定角色；DM 只能审批本团申报；跨团请求返回 403/404。

## Error Handling

| 场景 | 状态码 | 行为 |
|------|--------|------|
| 缺少角色、法术、目标或效果文字 | 400 | 返回缺失字段 |
| 法术不属于当前团组可见库 | 404 | 不暴露条目存在性 |
| 玩家未绑定角色 | 403 | 拒绝创建 |
| 非 DM 调用裁定 | 403 | 拒绝审批 |
| 法术未习得且无卷轴 | 422 | 返回可选范围 |
| 仪式方式用于非仪式法术 | 422 | 提示切换普通施法 |
| 法术位不足或环级非法 | 422 | 返回当前可用环级 |
| 材料缺失且未豁免 | 409 | 返回缺失材料清单 |
| 角色版本变化 | 409 | 返回最新成本，要求重新申报 |
| 申报已处理 | 409 | 返回当前状态；通过重复调用返回幂等结果 |
| 扣费批次失败 | 500 | 补偿后返回错误，不留下半完成状态 |

## Test Strategy

- 纯函数探针 `scripts/probes/probe-out-of-combat-cast.cjs`：
  - 已知法术按名称匹配、卷轴专属法术、未习得拒绝。
  - 法术位同环/升环/不足/戏法；仪式不扣位；卷轴只扣卷轴。
  - 材料包替代、法器职业匹配、价值材料、消耗材料、缺失材料、`ignoreScroll`。
  - 扣费后角色对象数量与移除规则；日志详情字段。
- 服务端探针扩展 `probe-table-spell-api.cjs`：
  - 玩家绑定校验、跨团 404、非 DM 403。
  - 通过扣费、驳回不扣、撤回不扣、重复通过幂等。
  - 版本冲突补偿：模拟 `updated_at` 变化，断言无日志、无结果、资源不变。
  - 材料豁免记录。
- 前端冒烟：角色详情打开弹窗、DM 审批卡渲染、玩家结果卡刷新；只断言数据落账，不维护长 UI 链。
- 构造验证：`npx tsc -p tsconfig.app.json --noEmit && npm run build`。

## Implementation Phases

| 阶段 | 内容 | 交付物 |
|------|------|--------|
| P0 | 需求与设计定稿 | 本文件 + `requirements.md` |
| P1 | 类型 + 双端成本引擎 + 请求/裁定/撤回 API + 数据级探针 | `spellCast.ts`、`_spellCost.ts`、`_spellSettle.ts`、三个端点 |
| P2 | 玩家申报弹窗 + DM 审批卡 + 结果回传 + 角色刷新 + 日志 | `OutOfCombatCastDialog`、`SpellDeclarationCard`、圆桌接入 |
| P3 | DM 代录、撤回入口、历史筛选、剧情账本候选联动、人工验收 | `spell-record`、筛选与验收记录 |

## Known Gaps

- 角色法术只存名称，不存 ID；首期按名称匹配并在申报中记录 `spellId`，库内改名会造成旧角色匹配失败。
- 准备法术与法术书未建模；首期以 `spells.cantrips`/`spells.custom` 为已知范围。
- 仪式施法职业能力未在数据中建模；系统只校验 `ritual` 标记，职业能力由 DM 审批确认。
- `sceneId` 为咨询字段，不校验剧情场景存在性；DM 通过圆桌文本判断场景是否合适。
- 战斗外专注不建状态实例；只记录标记与持续时间，由 DM 现场维护。
- D1 无跨语句条件事务；审批采用批次 + 条件更新 + 失败补偿，补偿路径必须由探针覆盖。
