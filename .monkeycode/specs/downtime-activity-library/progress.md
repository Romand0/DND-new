# 休整活动库（downtime-activity-library）进度

## 阶段状态
实现完成，待验证（tsc / qbuild / 探针）与文档同步。

## 已决策
- 活动库列表制品 `downtime-activity` + 运行态单例制品 `downtime-state`；均沿用 artifactSync 本地优先同步。
- 收回即清除活动投送记录，允许重新投送；投送任务不带 sceneId，完成任务仅写角色日志不写账本索引。
- 后端运行态缺失时回落旧场景 downtimeInfo，前端首次加载做旧数据迁移。
- 玩家投影去掉 scene 字段，改返回 days。

## 下一步
- [x] 类型：`src/types/story.ts` 增 `DowntimeActivity` / `DowntimeDispatchRecord` / `DowntimeRuntimeState`
- [x] 存储：新增 `downtimeActivityStore.ts` / `downtimeRuntimeStore.ts`；改 `downtimeIsolation.ts`
- [x] 后端：`_downtime.ts` 读写助手、`_shared.ts` 归一化导出、artifacts KINDS、三端点改读写运行态、task-complete 无场景分支
- [x] 逻辑：`storyDispatch.ts`、`downtimeSettlementApply.ts`、`downtimePortalApi.ts`
- [x] UI：`DowntimePanel.tsx`、`SceneEditor.tsx`、`StoryProjector.tsx`、`StoryBoard.tsx`、`RoundTable.tsx`、`StoryNowBar.tsx`、`PlayerDowntime.tsx`
- [x] 探针：更新 `probe-travel-downtime.cjs`（22 断言）, 新增 `probe-downtime-library.cjs`（15 断言）; 既有 `probe-downtime-portal`(34) / story-graph(18) / player-desk(10) 仍通过
- [x] 验证：tsc -p tsconfig.app.json --noEmit、qbuild（BUILD OK）、functions esbuild bundle 均通过
- [x] 文档同步：已更新 `downtime-portal/progress.md` 与 `player-desk/progress.md`
- [x] git：feature 分支已 `--no-ff` 合并 main，已 push（069ac2e）并删除分支

## 验证命令
```bash
npx tsc -p tsconfig.app.json --noEmit
sh scripts/qbuild.sh
QUIET=1 node scripts/probes/probe-downtime-portal.cjs
QUIET=1 node scripts/probes/probe-travel-downtime.cjs
QUIET=1 node scripts/probes/probe-downtime-library.cjs
```
