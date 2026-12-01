# 技术设计：圆桌枢纽三区布局

Feature Name: round-table-hub-ui
Updated: 2026-11-30
关联需求：`.monkeycode/specs/round-table-hub-ui/requirements.md`

## 1. 目标

在不改后端与消息模型的前提下，重新组织 `/table` 与 `/player/table` 的页面结构：

- 搜索入口置顶，作为后续全站搜索的挂载点。
- 跳转卡横条展示动态快捷入口与待办角标。
- 环形桌面与任务流在桌面端并排，移动端堆叠。
- 现有卡片组件与业务回调保持原样。

## 2. 布局

```mermaid
graph TD
  A["Page Header: title + connection + refresh"] --> B["SearchEntry"]
  B --> C["JumpCard strip"]
  C --> D["Two-column hub"]
  D --> E["TableRing card"]
  D --> F["Task stream column"]
  F --> G["Pending sections"]
  F --> H["DM composer (collapsed)"]
  F --> I["History sections"]
```

桌面端使用 `grid grid-cols-1 lg:grid-cols-12 gap-4`：

- 左列 `lg:col-span-7`：环形桌面。
- 右列 `lg:col-span-5`：任务流标题、待办分区、DM 发起与投送折叠面板、历史记录。

移动端单列顺序：标题、搜索、跳转卡横条、环形桌面、任务流。跳转卡使用 `overflow-x-auto` 与 `min-w-*`，不换行挤压。

## 3. 新增组件

### 3.1 SearchEntry

`src/components/roundtable/SearchEntry.tsx`

- 外观是搜索框按钮，包含放大镜、占位文案、阶段提示与快捷键 `Ctrl K`。
- 点击或快捷键展开资料库快捷导航：装备、法术、角色选项、怪物图鉴；玩家圆桌传 `showMonsters={false}`，不展示怪物图鉴入口。
- 当前阶段不执行关键词检索，展开面板明确说明「关键词检索将在全站搜索阶段接入」。
- 监听 `keydown`：`Ctrl/Cmd + K` 切换展开，`Escape` 收起；输入框内不拦截。
- 资料库链接使用内部路由，点击后收起。

### 3.2 JumpCard

`src/components/roundtable/JumpCard.tsx`

```ts
interface Props {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  badge?: number | string;
  tone?: 'default' | 'emerald' | 'amber' | 'accent' | 'danger';
  to?: string;
  onClick?: () => void;
  disabled?: boolean;
}
```

- 有 `to` 时渲染 `Link`，否则渲染 `button`。
- 带 `badge` 时在右上角显示角标，数字为 0 时不渲染。
- `disabled` 时降低透明度并移除交互。
- 统一尺寸：桌面 `min-w-[10.5rem]`，移动端可横向滚动；高度自适应。

### 3.3 CollapsibleSection 受控扩展

给现有 `CollapsibleSection` 增加可选属性：

```ts
open?: boolean;
onToggle?: (next: boolean) => void;
id?: string;
```

- 未传 `open` 时保持现有内部状态行为。
- 传入 `open` 时由父组件控制展开状态，`onToggle` 回传目标状态。
- `id` 挂到根 `<section>`，供跳转卡滚动定位。

该扩展向后兼容现有所有调用。

## 4. 页面数据

### 4.1 DM 圆桌

保持现有状态与回调不变，新增：

- `composerOpen`：控制「发起检定与战斗投送」折叠面板。
- `scrollToSection(id)`：滚动到任务分区或发起面板。
- `pendingTotal = activeGrowthTasks + pendingSpells + pendingDecisions + pendingChecks`。

跳转卡：

| 卡片 | 条件 | 行为 |
|---|---|---|
| 发起检定 | 始终 | 展开 `composerOpen` 并滚动到 `check-composer` |
| 当前战斗 | 始终 | 有投送时滚动到 `hub-active-rooms`，否则进入 `/combat` |
| 战斗记录 | 始终 | `/combat` |
| 剧情工作台 | 始终 | `/story` |
| 装备库 | 始终 | `/equipment` |
| 法术库 | 始终 | `/spells` |
| 怪物图鉴 | 始终 | `/monsters` |
| 账号绑定 | 始终 | `/settings/accounts` |
| 成长任务 | 有待办 | 角标数量，滚动到 `hub-growth` |
| 待审批施法 | 有待办 | 角标数量，滚动到 `hub-pending-spells` |
| 待我裁定 | 有待办 | 角标数量，滚动到 `hub-pending-decisions` |
| 等待答复 | 有待办 | 角标数量，滚动到 `hub-pending-checks` |

任务流分区 ID：

- `hub-growth`
- `hub-pending-spells`
- `hub-pending-decisions`
- `hub-pending-checks`
- `hub-active-rooms`
- `hub-history`

DM 发起与投送面板默认折叠，位于待办分区之后、历史记录之前。跳转卡「发起检定」展开后滚动定位。原表单字段、校验、提交、战斗投送逻辑保持不变。

### 4.2 玩家圆桌

新增：

- `myChars`：调用 `api.fetchMyCharacters()` 获取当前账号绑定角色。
- `pendingTotal = activeGrowthTasks + pendingSpells + pending.length`。
- `scrollToSection(id)`。

跳转卡：

| 卡片 | 条件 | 行为 |
|---|---|---|
| 当前战斗 | 有当前房间 | 点击进入 `/player/spectate?room=...`，角标「进行中」 |
| 成长任务 | 有待办 | 角标数量，滚动到 `hub-growth` |
| 待审批施法 | 有待办 | 角标数量，滚动到 `hub-pending-spells` |
| 待答复检定 | 有待办 | 角标数量，滚动到 `hub-pending-checks` |
| 我的角色 | 每个绑定角色 | `/player/:id`；仅无角色时显示禁用提示，避免与角色卡重复 |
| 剧情道具 | 始终 | `/player/story` |
| 装备库 / 法术库 / 角色选项 | 始终 | 对应资料库路由；玩家不提供怪物图鉴入口 |

任务流分区 ID：

- `hub-growth`
- `hub-pending-spells`
- `hub-pending-checks`
- `hub-history`

原当前战斗卡片从任务流移除，改由跳转卡承载；观战入口与标题、时间信息保留在跳转卡副标题。

## 5. 任务流结构

右列顶部：

```text
任务流                     待办 N
```

待办分区保持现有 `CollapsibleSection` 默认展开；历史分区默认折叠并保留分页：

- DM 历史：检定记录、裁定记录、施法记录。
- 玩家历史：历史记录、施法记录。

当待办与历史均为空时，展示统一空状态卡片。DM 的发起与投送面板不参与空状态判断，避免用户误以为无法发起检定。

## 6. 数据与权限

- 不新增 API，不新增数据库迁移。
- DM 绑定角色继续走 `/api/table/bound-characters`（管理员）。
- 玩家绑定角色走 `/api/table/my-characters`（当前账号）。
- 团组成员继续走 `/api/campaigns/:id/members`。
- 当前观战状态继续使用 `useCurrentSpectate` / `useActiveSpectateRooms`。
- 所有写操作仍由现有卡片组件调用原有 API，页面重构不新增写路径。

## 7. 状态与生命周期

- `myChars` 在玩家页挂载时加载一次，失败时静默降级为「未绑定」。
- `composerOpen` 只影响展示，不影响表单状态。
- 滚动定位使用 `document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })`；面板展开后使用 `setTimeout(..., 0)` 等待 DOM 更新。
- 折叠分区增加 `scroll-mt-4`，避免被顶部导航遮挡。
- 现有轮询、订阅、乐观撤回、自动关闭弹窗逻辑不变。

## 8. 可访问性

- `SearchEntry` 使用 `aria-expanded` 与 `aria-controls`。
- `JumpCard` 使用原生 `Link` / `button`，保留键盘焦点。
- 任务流标题使用 `h2`，分区沿用现有按钮语义。
- 跳转卡横条保留键盘 Tab 顺序；移动端横向滚动不阻止页面纵向滚动。

## 9. 错误处理

- 玩家角色加载失败：显示无角色提示卡，不阻塞任务流。
- 团组成员加载失败：沿用现状，环形桌面显示空成员状态。
- 现有操作失败提示保持不变。
- 跳转目标不存在时由目标页面处理，跳转卡不额外校验。

## 10. 回归风险

| 风险 | 缓解 |
|---|---|
| 检定弹窗依赖 `activeMessage` 与消息状态 | 不改消息配对逻辑，只移动展示位置 |
| 施法审批依赖 `spellResultById` | 保持原有 useMemo 与回调 |
| 成长任务审核依赖 `reviewTask` | 弹窗仍挂在页面根部 |
| 观战投送依赖 `activeRooms` / `currentRoom` | 数据源不变，仅移动卡片位置 |
| 受控 CollapsibleSection 影响现有调用 | `open` 为可选，未传时走内部状态 |
| 移动端跳转卡挤压 | 使用横向滚动与最小宽度 |

## 11. 验证

- `npx tsc -p tsconfig.app.json --noEmit`
- `npm run build`
- 手动冒烟：
  - 玩家答复检定、撤回施法、打开成长任务向导、进入当前观战。
  - DM 发起检定、审批施法、裁定请求、审核成长任务、投送/结束战斗。
  - 桌面与移动端布局、暗黑/亮色主题。
  - 跳转卡角标与滚动定位。
- 现有探针基线 `sh scripts/probes/run.sh`。

## 12. 文件清单

新增：

- `src/components/roundtable/SearchEntry.tsx`
- `src/components/roundtable/JumpCard.tsx`

修改：

- `src/components/roundtable/CollapsibleSection.tsx`（受控与 id）
- `src/pages/RoundTable.tsx`
- `src/pages/PlayerRoundTable.tsx`
