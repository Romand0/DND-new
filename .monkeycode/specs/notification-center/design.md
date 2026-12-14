# Notification Center — Technical Design

Feature Name: notification-center
Updated: 2026-12-14
Related: `requirements.md`（本目录）、`docs/roadmap/v0.9.md`（V9-4）、`.monkeycode/specs/creative-workshop/design.md`（workshop_events 先例）

## Description

统一通知流 + Navbar 铃铛 + 通知中心页。写入端：各事件源模块在动作发生时调用共享 writer 落一行通知（幂等键约束）；读取端：合并轮询接口供铃铛角标，分页列表接口供通知中心，已读与偏好在服务端存储保证跨设备一致。

## Architecture

```mermaid
graph TD
    SRC1["圆桌检定<br/>table_messages"] --> W
    SRC2["变更审批<br/>character_change_requests"] --> W
    SRC3["成长任务<br/>growth_tasks"] --> W
    SRC4["道具投送<br/>story_handouts"] --> W
    SRC5["工坊事件<br/>workshop_events"] --> W
    W["共享 writer<br/>functions/api/notifications/_writer.ts<br/>幂等 + 自我抑制 + 偏好过滤"] --> DB[("notifications<br/>notification_prefs")]
    DB --> POLL["GET /api/notifications/poll<br/>增量 + 游标 + 未读数"]
    DB --> LIST["GET /api/notifications<br/>分页 + 过滤"]
    DB --> READ["POST /api/notifications/read<br/>单条 / 全部已读"]
    DB --> PREF["GET/PATCH /api/notifications/prefs"]
    POLL --> HOOK["useNotificationPoll<br/>3s/15s/10s 退避"] --> BELL["NotificationBell<br/>Navbar 双端常驻"]
    LIST --> PAGE["NotificationsPage<br/>/notifications 与 /player/notifications"]
    BELL --> PAGE
```

设计原则（对齐 roadmap V9-4 与 v0.9 跨任务约束）：

1. **索引层**：通知行只存 `{event_type, event_key, source_type, source_id, recipient_id, actor_id, summary, link, read_at}`；消息体、条目内容留在源表。
2. **写入时展开接收者**：广播语义（如工坊 DM 事件）由 writer 查团组成员展开为具体账号行；`recipient_id` 恒为具体用户，读取端恒定按 `recipient_id = auth.sub` 裁剪。
3. **幂等**：`UNIQUE(event_key, recipient_id)` + `INSERT ... ON CONFLICT DO NOTHING`；writer 对调用方暴露幂等语义，源模块可安全重试。
4. **读状态在行上**：`read_at` 单列支持单条已读与全部已读（批量 UPDATE），跨设备一致由服务端存储保证；增量拉取游标沿用信箱 `${created_at}:${id}` 复合游标（`functions/api/table/inbox.ts:63` 先例），与已读语义解耦。
5. **偏好写入时过滤**：writer 每批查询一次接收者偏好，总开关关闭或类型静音直接跳过写入；已落库通知不受偏好变更影响。

## Components and Interfaces

### 后端（Cloudflare Pages Functions + D1）

| 端点 | 方法 | 说明 |
|------|------|------|
| `/api/notifications/poll` | GET | 合并轮询：`?after=<cursor>&limit=` → `{ notifications, cursor, unreadCount }`；复用 `authenticateRequest` |
| `/api/notifications` | GET | 通知中心分页列表：`?limit=&offset=&unread=1&type=&campaignId=` |
| `/api/notifications/read` | POST | `{ ids?: string[], all?: boolean, campaignId?: string }` → 置 `read_at` |
| `/api/notifications/prefs` | GET / PATCH | 读 / 更新 `{ enabled, mutedTypes }`（PATCH 仅本人） |

- `functions/api/notifications/_writer.ts`：`pushNotifications(env, rows[])`（幂等批量写入 + 偏好过滤 + 自我抑制）、`expandDmRecipients(env, campaignId)`（广播展开）、`NOTIFICATION_EVENT_TYPES` 常量。
- 游标实现照抄 `functions/api/table/inbox.ts:26-63` 的解析与 `(created_at > a) OR (created_at = a AND id > b)` 落地。

### 前端（React + TS）

| 模块 | 路径 | 职责 |
|------|------|------|
| 类型 | `src/types/notification.ts` | `NotificationItem` / `NotificationPrefs` / 事件类型联合 |
| API 客户端 | `src/lib/api.ts` | `fetchNotificationPoll` / `fetchNotifications` / `markNotificationsRead` / notification prefs 读写，均走 `authHeaders()` |
| 轮询 Hook | `src/hooks/useNotificationPoll.ts` | 复用 `useRoundTableInbox` 的退避模型（3s 聚焦 / 15s 隐藏 / 10s 空轮退避），暴露 `unreadCount`、`items`、`refresh` |
| 铃铛 | `src/components/NotificationBell.tsx` | Navbar 双端常驻铃铛 + 未读角标（样式对齐 `RoundTableBadge`），点击进通知中心 |
| 通知中心 | `src/pages/Notifications.tsx` | 列表 / 类型过滤 / 仅未读 / 全部已读 / 点击跳转；DM 与玩家两端复用 |
| 路由 | `src/App.tsx` | DM 组 `/notifications`；玩家组 `/player/notifications`；Navbar 加铃铛入口 |

## Data Models

### migration `0023_notifications.sql`（编号顺延 0022）

```sql
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_key TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  actor_id TEXT,
  summary TEXT,
  link TEXT,
  read_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (event_key, recipient_id)
);
CREATE INDEX IF NOT EXISTS idx_notifications_inbox
  ON notifications(recipient_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON notifications(recipient_id, read_at);
CREATE INDEX IF NOT EXISTS idx_notifications_campaign
  ON notifications(campaign_id, created_at, id);

CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  muted_types TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);
```

- `id`：`crypto.randomUUID()`；排序与游标依赖 `(created_at, id)` 复合序，与 `table_messages` 一致（UUID 无单调性，配合复合游标正确）。
- `event_type` 首波枚举（写入端 P3 逐源接入）：`check_request` / `check_result` / `change_request_submitted` / `change_request_reviewed` / `growth_task_assigned` / `growth_task_submitted` / `growth_task_reviewed` / `handout_sent` / `workshop_proposal` / `workshop_reviewed` / `workshop_published`。
- `source_type`：源表名（`table_messages` / `character_change_requests` / `growth_tasks` / `story_handouts` / `workshop_events`）。
- `link`：前端路由路径（含定位参数，如 `/player/table`、`/player/story?handout=<id>`）。

### 前端类型（`src/types/notification.ts`）

```ts
interface NotificationItem {
  id: string;
  campaignId: string;
  eventType: string;
  sourceType: string;
  sourceId: string;
  actorId: string | null;
  summary: string;
  link: string;
  readAt: number | null;
  createdAt: number;
}
interface NotificationPrefs { enabled: boolean; mutedTypes: string[] }
```

## Correctness Properties

1. **幂等不变量**：对同一 `(event_key, recipient_id)` 重复写入任意次，表内行数不变且首次内容保留。
2. **隔离不变量**：任意读取路径（poll / list / read / prefs）结果集恒满足 `recipient_id = auth.sub`；越权请求返回空集或 403/401。
3. **接收者具体性**：`recipient_id` 恒为具体用户 ID；广播事件在写入时展开，读取端无 NULL 接收者语义。
4. **自我抑制**：`actor_id = recipient_id` 的通知行恒为零行。
5. **游标单调性**：poll 游标推进后重复调用返回零新行；游标回退（客户端重置）产生重复行时前端按 id 去重（`useRoundTableInbox.ts:54-59` 先例）。
6. **已读一致性**：全部已读后 `unreadCount = 0`；单条已读仅影响该行；未读计数与列表未读筛选始终一致。
7. **偏好不追溯**：偏好变更只影响新事件写入；已落库通知保留、可查看、可已读。

## Error Handling

| 场景 | 处理 |
|------|------|
| writer 批量写入部分冲突 | `ON CONFLICT DO NOTHING`，冲突行视为成功，不中断同批其余行 |
| 源模块写入通知失败 | writer 抛错由源端点返回 500；源模块自身事务不回滚（通知为附属写入，源记录已提交时记日志） |
| 游标格式非法 | 按 `inbox.ts` 先例回退为从头拉最近 limit 条 |
| 请求者无通知 | 返回空集 + `unreadCount: 0`，前端角标隐藏 |
| 未登录 | 401（复用 `authenticateRequest`） |
| 偏好 JSON 非法 | PATCH 校验 `mutedTypes` 为事件类型枚举子集，非法值 400 |

## Test Strategy

- **数据级探针**（`scripts/probes/probe-notifications.cjs`）：直调 D1 本地副本 / dev server——幂等重复写入、自我抑制、偏好静音跳过、poll 游标推进与回退、单条与全部已读、越权裁剪（他人通知恒空）。
- **构建门禁**：`npx tsc -p tsconfig.app.json --noEmit && npm run build`。
- **人工验收**：双端角标出现（30 秒内）、点击跳转定位、跨设备已读一致、通知中心过滤。

## References

- `.monkeycode/specs/_template/progress.md` — 进度文件模板
- `functions/api/table/inbox.ts` — 游标增量先例（26-63 行）
- `src/hooks/useRoundTableInbox.ts` — 轮询退避模型（3s/15s/10s）
- `src/components/roundtable/RoundTableBadge.tsx` — Navbar 角标先例
- `migrations/0021_workshop_events.sql` — 事件流表结构先例
- `docs/roadmap/v0.9.md` 第六节 — V9-4 原始规划
