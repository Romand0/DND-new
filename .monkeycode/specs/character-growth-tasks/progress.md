# 进度：character-growth-tasks

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标

把角色职业成长路径转换为自动化成长任务：有效等级提升时逐级生成任务，玩家填写升级选择，DM 审核 diff 后白名单落卡，并写入角色日志与剧情账本 growth 事件。

## 阶段状态

- [x] P0 需求与设计：`requirements.md` + `design.md` 初稿，三项决策已确认（2026-11-28）
- [x] P1 等级派生改造 + 纯函数成长路径 + 角色详情路径预览（2026-11-28）
- [x] P2 任务持久化 + 自动生成 + 玩家填写与提交（2026-11-29）
- [x] P3 DM 审核 + 白名单落卡 + 日志与剧情账本联动（2026-11-29）
- [ ] P4 手工任务 UI + 别名归一化收尾 + API 权限探针与线上 D1 验收

当前：P2/P3 已实现，`probe-growth-tasks` 18/18 与全量 `ALL PROBES OK`，tsc/build 通过；待 P4 手工任务 UI 与线上迁移验收。

## 已决策

- 触发方式：自动生成。经验值变化导致有效等级提升时直接生成成长任务，DM 保留取消与手工任务入口。
- 多级连升：逐级生成。每个目标等级一个独立任务，按等级升序处理。
- 等级权威源：经验推导。`getLevelFromExp(experience)` 为唯一事实源，`character.level` 作为派生缓存同步；成长路径、任务触发与审核校验统一读取有效等级。
- 落卡方式：专用成长任务表 + 白名单落卡接口；通用变更请求继续服务非结构化整卡修改。
- 自动触发点：本地角色保存与 `characterStore.update`（变更请求批准走此路径）已触发；外部直接 `PUT /api/characters/[id]` 暂未在服务端补生成，前端保存路径已覆盖。
- 放弃方案：用整卡快照提交成长任务 —— 玩家可构造任意字段，权限与校验成本高。

## 已实现

- 数据层：`migrations/0019_growth_tasks.sql`、`src/types/growthTask.ts`、`src/lib/growthTaskRules.ts`、`src/data/growthTaskStore.ts`
- 服务端：`functions/api/growth-tasks/{index,generate,manual}.ts`、`[id].ts`、`[id]/{submit,withdraw,approve,reject,cancel}.ts`、`_shared.ts`
- 前端：`GrowthTaskCard`、`GrowthTaskWizard`、`GrowthTaskReview`、`src/pages/GrowthTasks.tsx`，接入 DM/玩家圆桌与 DM 导航
- 落卡白名单：等级、熟练、HP、属性、特性、子职业、戏法/法术、法术位、生命骰；批准同批写 `growth_task` + `level_up` 日志
- 版本漂移：默认 409，DM 可确认 `force` 强制落卡

## 下一步

1. 补手工任务 UI（数据缺失时 DM 从成长路径创建 `trigger_source=manual` 任务），复用 `POST /api/growth-tasks/manual`。
2. 审核弹窗接入 `diffCharacter` 字段级差异预览，替换当前摘要展示。
3. 补 growth API 权限探针（玩家越权/非审核状态/版本漂移）；线上 D1 手动 apply `0017` / `0018` / `0019`。
4. 如需覆盖外部 API 写路径，再在 `PUT /api/characters/[id]` 增加服务端生成（需先把纯函数与选项展平抽到 `functions` 可复用层，避免路径版本分叉）。

## 验证方式

- 基线：`sh scripts/probes/run.sh`（期望末行 `ALL PROBES OK`）
- 本功能探针：`scripts/probes/probe-growth-path.cjs`、`scripts/probes/probe-growth-tasks.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`
- 服务端语法：`npx esbuild functions/api/growth-tasks/**/*.ts --bundle --external:* ...`（或本地 Pages 运行）

## 分支与提交

- P1 分支：`feature/character-growth-tasks`，提交 `1c8c312`，合并 `8dcfc66`
- P2/P3 分支：`feature/character-growth-tasks-p2`
