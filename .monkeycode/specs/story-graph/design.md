# Story Graph — 技术设计

## 1. 总体

- 数据模型：场景即节点，`StoryScene.connections` 即邻接表；arc/chapter 降级为目录分组
- 放映：复用 story-now singleton（sceneId），放映移动 = `storyNowStore.update({ sceneId })`，玩家端投影自动联动（既有机制）
- 分期：P1 数据模型与连线编辑 → P2 StoryBoard 放映视图 → P3 圆桌翻页式

## 2. P1 数据模型

### 2.1 类型（`src/types/story.ts`）

```ts
export interface StorySceneConnection {
  toSceneId: string;
  label?: string; // 通道语义：北门 → 大厅
}
```

- `StoryScene` 增加 `connections?: StorySceneConnection[]`

### 2.2 模型层（`src/lib/storyModel.ts`）

- `createStoryScene` 兜底 `connections: []`
- 新增 `getAdjacentScenes(arcs, sceneId): { scene: StoryScene; arc: StoryArc; label?: string }[]`：
  - 按 `findArcOfScene` 定位当前节点 → 展开 connections → 跨线查目标节点（过滤已删除目标）
- 新增 `connectScenes(draft, fromId, toId, label, bidirectional)` / `disconnectScenes(draft, fromId, toId)`：纯函数改 draft，双向对称建/删边（删边时清理两端的重复连接）

### 2.3 编辑器（`src/components/story/SceneEditor.tsx`）

- 新 section「场景连接」：已有连接列表（label + 目标名 + 删除按钮）+ 添加行（目标场景下拉（全库场景，排除自身与已连）+ label 输入 + 「双向」checkbox）
- 目标下拉选项跨剧情线，按「线名 / 章节 / 场景标题」展示

### 2.4 云同步

- connections 是 StoryScene 字段，随现有 draft patch → `saveStoryArc` 全量提交；`_shared.ts` 的场景归一化函数补充 connections 兜底（数组校验 + 元素白名单字段）

## 3. P2 放映视图

### 3.1 组件划分

- 新建 `src/components/story/StoryProjector.tsx`：放映区容器（StoryBoard 页内，现在条下方）
  - **当前节点卡**：标题 / 类型徽标 / 状态 / 手边就绪面板
  - **邻接卡列表**：`getAdjacentScenes` 展开；每卡 = 类型图标 + 标题 + 挂钩徽标（⚔ 已挂战斗 / 🛌 休整 / 💰 宝藏——用 lucide 图标 Swords / BedDouble / Coins）+ label 通道标注；点击 → `onMoveScene(sceneId)`
- 手边就绪面板子块：
  - 战斗：`combatRecordId` 有值 → 「战斗就绪」+ Link 跳转 `/combat/:id`
  - 休整：入口状态文案 + 活动清单 + 投送按钮（复用 `dispatchDowntimeActivity` 通道，props 传入回调）
  - 宝藏：plannedReward 非空 → 「宝藏就绪」+ Link 跳转分配（`/treasures` 现有分配页）
- `StoryNowBar` 保持时间推进 / 休整推进 / 短休能力；「现在」的移动入口同时存在于放映卡点击

### 3.2 移动语义

- 点击邻接卡 = `storyNowStore.update({ sceneId })`（freeLabel 保留）；StoryBoard 本地 `setSceneId` 同步选中编辑器，便于就地微调

## 4. P3 圆桌翻页式

### 4.1 页结构（`src/pages/RoundTable.tsx`）

- 顶部页级切换：「操作」/「剧情」两页（大按钮 tab，区别于现有 RT_TABS 页内小 tab）
- **操作页**：现有全部内容不动（检定 / 裁定 / 物资 / 休整期聚合 tab 等）
- **剧情页**：复用 `StoryProjector`（props 传入 onMoveScene / 投送回调）；页脚提供「去剧情工作台编辑」Link

## 5. 探针（P2 完成后）

- `scripts/probes/probe-story-graph.cjs`：
  - 连接建/删与双向对称（数据级，直调 storyModel 纯函数）
  - getAdjacentScenes 过滤悬空目标
  - 归一化兜底（无 connections 老数据）
  - 放映移动落账（storyNowStore.update → 玩家投影 sceneId 联动，探针 evaluate 直调）

## 6. 风险

- StoryBoard 与圆桌两处复用放映组件，投送回调依赖 CampaignContext（圆桌已有）；StoryBoard 需确认同 context 可用
- connections 全量随 draft 提交，多端并发编辑场景时以最后保存为准（与现状一致，不额外处理）
