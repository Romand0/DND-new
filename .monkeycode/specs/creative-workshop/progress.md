# 进度：creative-workshop

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
团组内自制装备、法术复合条目与技能模板的草稿、提案、审核与发布，内容只在当前团组流通。

## 阶段状态
- [x] P1 骨架：migration 0020、类型、状态机、清单/草稿/提交/撤回/发布/审核/技能模板读取 API、`workshopApi`、`workshopStore`、纯函数探针
- [x] P2 装备工坊：编辑 UI（`Workshop.tsx` / `PlayerWorkshop.tsx`）、种子覆盖、恢复种子端点、DM 直发 + 玩家提案审核界面、导航与路由
- [x] P3 技能模板：`AbilityEditor`、工坊技能模板提案/直发、角色卡「从工坊添加特性」选择器（`WorkshopAbilityPicker`）
- [x] P4 法术复合条目：DM 工坊新建法术（复用 `SpellEditor`）、绑定/更换已发布流程（`FlowBindingPicker`）、复合事务发布与绑定幂等（`_shared.publishSubmission`）。**玩家侧不做法术提案**（本轮收敛）
- [x] P5 归档/永久删除/引用检查：`items/:kind/:id` 的 archive/unarchive/DELETE 端点（DM 权限、种子覆盖走恢复种子、引用命中 409 + 摘要）、选择器过滤归档（`getById` 保持引用完整性）、旧自建无元数据按已发布读取、`workshop_events` 事件流（migration 0021，供 V9-4 通知消费）、工坊卡片归档/恢复/删除入口

当前：P1 已合并入 main（`44a7773`）；P2 已合并入 main（`8663ab1`）；P3 已合并入 main（`3be7230`）；P4 已合并入 main（`cb7a351`）；P5 已合并入 main（`feature/creative-workshop-p5`）。v0.9 创意工坊全阶段完成。

## 已决策
- 状态机集中在 `src/lib/workshopState.ts`；服务端 `functions/api/workshop/_shared.ts` 做同语义校验（Functions 不跨目录 import src）。
- 已发布内容落原生表：装备/法术写 `equipments`/`spells`，技能模板写 `workshop_abilities`，法术流程写 `flows` + `spell_flow_bindings`。
- 发布使用 D1 `batch` 作为事务边界，状态回写与业务写入同批。
- `rejected`/`withdrawn` 再次提交由服务端克隆新版本，旧版本保持冻结。
- `flows.campaign_id` 为 NULL 表示既有全局流程。
- 放弃方案：单独建工坊内容表存已发布装备/法术 —— 会让既有选择器与流程消费端分叉。

## 下一步
1. v0.9 创意工坊 P1–P5 已全部完成。后续可接入 V9-4 通知系统消费 `workshop_events`。

## 验证方式
- 基线：相关探针按需执行，不默认跑全量 `scripts/probes/run.sh`。
- 本功能探针：`NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-workshop-state.cjs`（35 passed）
- 构建：`sh scripts/qbuild.sh`（tsc -b + vite build，静默；完整日志 `/tmp/qbuild.log`）
- 探针前冷重启 dev server：`npm run dev -- --port 5174 --strictPort`

## 分支与提交
- 分支：`feature/creative-workshop-p1` ~ `feature/creative-workshop-p5`（均已合并删除）
- 关键提交：`c52909a` P1 骨架与提交审核 API；`01cf623` P2 装备编辑器/恢复种子/玩家提案页（合并 `8663ab1`）；`d384a58` P3 技能模板编辑器与角色卡选择器（合并 `3be7230`）；`ea7ea90` P4 法术复合条目与流程绑定（合并 `cb7a351`）；P5 归档/删除/引用检查/事件流（合并 `feature/creative-workshop-p5`）
