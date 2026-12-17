# 休整期入口（downtime-portal）进度

## 阶段状态
**分期一已全部完成并推送 main（`9f8d73e`）**。追加完成「休整期投送聚合到 DM 圆桌」（`7a3334b`）。剩人工双浏览器 E2E 与分期二待定区。

## 追加（圆桌聚合）
- `src/lib/downtimeSettlementApply.ts`：共享结算编排层（applyPlanCompletion + applyDowntimeAdvance），StoryNowBar 与圆桌面板共用（StoryNowBar 已瘦身 141 行）
- `src/components/downtime/DowntimePanel.tsx`：圆桌「休整期」tab——场景概览、入口开关（关闭裁定）、活动投送（dispatchDowntimeActivity + taskMessageIds 回填）、推进天结算、计划进度总览
- 配置明细仍在剧情工作台 SceneEditor（面板「去配置」链接）；当前帷幕不在休整场景时空态提示
- 注意：characterStore 无 subscribe 机制，面板用 5s 轮询 tick 刷新角色名展示

## 已完成（分期一）
- P0 类型扩展：`types/story.ts`（DowntimeActivityKind/DowntimePlan/portalOpen/planHistory）+ 后端 `_shared.ts` 归一化同步
- P1 后端端点：
  - `story/downtime-portal.ts` GET 投影（story-now singleton → 休整场景公开子集 + 绑定角色计划）
  - `story/downtime-plan.ts` POST 声明（绑定角色 + portalOpen + 单计划占用；免审批 4 类即时生效，crafting 拒绝直通）
  - `story/downtime-recuperate.ts` POST 效果（恢复妨碍名单白名单 + isActive 校验 → patch statuses + character_logs）
  - `table/decision-request.ts` 扩展 `downtime_craft`（DowntimeCraftPayload 校验）
- P2 前端引擎：`downtimeSettlement.ts`（settlePlanDay/settlePlanDays/RECUPERATION_TRIGGER_WORKDAYS=3）、`recoveryBlockingRules.ts`（与 statusLibrary healing_block 镜像）、`downtimePortalApi.ts`
- P3 玩家端：`/player/downtime`（PlayerDowntime 页 + 路由 + Navbar 菜单「休整期」）、PlanCard、DeclareDialog（kind 分支：手作审批/抄卷轴选条目/训练选熟练项）、RecuperateEffectDialog
- P4 DM 端：SceneEditor（活动 kind 快捷添加/目标/每日支出/绑定条目/入口开关）、StoryNowBar 结算钩子（advanceTimer + settlePlanDays + 扣费 + 训练熟练落库 + 装备发放 + 休养解锁提示）、DecisionRequestCard 手作激活 + 背包工具展示、DowntimeCloseDialog 关闭入口当日裁定
- P5 探针：`probe-downtime-portal.cjs` 34 断言全过（名单同步/credit/欠费/完成即停/休养触发/产出落账语义）

## 已决策
- 检定流程：结算触发只置 `recuperationPending=true` + 通知 DM 建议检定（活动 checkKind/dc 作为提示文案）；检定本身 DM 在圆桌手动发起（sendCheckRequest 结构化枚举与活动自由文本 checkKind 不匹配）
- 恢复妨碍名单：后端常量 `RECOVERY_BLOCKING_STATUS_IDS=['no_heal']` 与前端派生镜像（statusLibrary 依赖 localStorage 不可入 Workers），探针断言两边与 healing_block effect 同步
- 持久 statuses 实例字段名是 `definitionId`（兼容 `statusId` 读取）；前后端一致
- 完成日的休养触发照常生效（needsRecuperationCheck 与 completed 同日可并存）；效果选择端点接受 active 或 completed 的 pending plan
- 手作审批激活失败（冲突/入口关闭）时中止裁定，DM 处理后重试
- 关闭裁定「计入当日」且当日超 16h 时不结算（本就 0 进度）
- 玩家声明目标：training 必须有 targetProficiencyName（端点校验）；scrollScribing 必须有 targetItemId；DM 预置 targetItemId 优先于玩家选择

## 下一步
- 人工 E2E：双浏览器（DM 开场景配置活动+开入口 → 玩家声明各 kind → 推进天看进度/扣费/产出 → 休养检定+效果选择 → 关闭入口裁定）
- 分期二待定区：生活方式系统（俭朴/舒适/富裕）、专业实践维持判定、疾病/毒素豁免优势（新 healing_block 定义入库后名单自动扩展）

## 验证命令
```bash
QUIET=1 node scripts/probes/probe-downtime-portal.cjs
QUIET=1 node scripts/probes/probe-travel-downtime.cjs
QUIET=1 node scripts/probes/probe-rest-service.cjs
sh scripts/qbuild.sh
```


## 后续变更（2026-12-17）
- 休整活动与运行态已拆分至独立制品 `downtime-activity` / `downtime-state`，见 `.monkeycode/specs/downtime-activity-library/`；本文档所述三端点已改读运行态（无从 `story-now` 场景读取），玩家投影去掉 `scene` 字段改为 `days`。
