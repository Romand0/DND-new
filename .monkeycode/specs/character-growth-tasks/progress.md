# 进度：character-growth-tasks

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标

把角色职业成长路径转换为自动化成长任务：有效等级提升时逐级生成任务，玩家填写升级选择，DM 审核 diff 后白名单落卡，并写入角色日志与剧情账本 growth 事件。

## 阶段状态

- [x] P0 需求与设计：`requirements.md` + `design.md` 初稿，三项决策已确认（2026-11-28）
- [x] P1 等级派生改造 + 纯函数成长路径 + 角色详情路径预览（2026-11-28）
- [x] P2 任务持久化 + 自动生成 + 玩家填写与提交（2026-11-29）
- [x] P3 DM 审核 + 白名单落卡 + 日志与剧情账本联动（2026-11-29）
- [x] P4 手工任务 UI + 审核字段级 diff + API 权限探针 + 线上 D1 验收（2026-11-29）

当前：P0-P4 全部完成；战技选择超发修复与「发布校正任务」已实现。相关探针：`probe-growth-api` 27/27、`probe-growth-tasks` 18/18、`probe-growth-path` 29/29、`probe-p61` 12/12、`probe-p62` 23/23；tsc/build 通过。

## 已决策

- 触发方式：自动生成。经验值变化导致有效等级提升时直接生成成长任务，DM 保留取消与手工任务入口。
- 多级连升：逐级生成。每个目标等级一个独立任务，按等级升序处理。
- 等级权威源：经验推导。`getLevelFromExp(experience)` 为唯一事实源，`character.level` 作为派生缓存同步；成长路径、任务触发与审核校验统一读取有效等级。
- 落卡方式：专用成长任务表 + 白名单落卡接口；通用变更请求继续服务非结构化整卡修改。
- 自动触发点：本地角色保存与 `characterStore.update`（变更请求批准走此路径）已触发；外部直接 `PUT /api/characters/[id]` 暂未在服务端补生成，前端保存路径已覆盖。
- 放弃方案：用整卡快照提交成长任务 —— 玩家可构造任意字段，权限与校验成本高。
- 生命值提升改为掷骰：升级时按生命骰掷骰（`1..hitDie`）叠加体质调整值，5e 每级至少 +1；不再使用固定平均值。掷骰原始点数存 `GrowthTaskChoices.hpRoll`，落卡时计算 `max(1, hpRoll + conMod)`。旧任务快照保留 `hpGain.fixed` 作为无掷骰时的兼容兜底。

## 已实现

- 数据层：`migrations/0019_growth_tasks.sql`、`src/types/growthTask.ts`、`src/lib/growthTaskRules.ts`、`src/data/growthTaskStore.ts`
- 服务端：`functions/api/growth-tasks/{index,generate,manual}.ts`、`[id].ts`、`[id]/{submit,withdraw,approve,reject,cancel,preview}.ts`、`_shared.ts`
- 前端：`GrowthTaskCard`、`GrowthTaskWizard`、`GrowthTaskReview`、`GrowthTaskManualDialog`、`src/lib/growthTaskManual.ts`、`src/pages/GrowthTasks.tsx`，接入 DM/玩家圆桌与 DM 导航
- 子职业兼容：旧角色卡下划线 ID / 独立别名表（如 `battle_master`、`fighter`、`totem_warrior`）通过展示名反查选项库，全部旧子职业 ID 由探针逐一断言可解析
- P4：DM 手工任务从成长路径派生（缺口转手工补充项，目标等级限当前之上）；审核弹窗 GET preview 预演字段级 diff；手工补充文本进入审核摘要；批准拒绝目标等级低于当前角色等级（等级缓存已同步到目标等级时允许落卡）
- 落卡白名单：等级、熟练、HP、属性、特性、子职业、戏法/法术、法术位、生命骰；批准同批写 `growth_task` + `level_up` 日志
- 版本漂移：默认 409，DM 可确认 `force` 强制落卡
- 战技选择收敛：`src/lib/systemSelectionRules.ts` 声明卓越战技 L3=3、L7/10/15 各 +2；成长路径按等级生成必填多选项（`selectCount`），3/7 级探针断言；不再按 `options` 全量展开入卡（移除 `MEMBER_EXPAND_CONTAINERS` 与合并补全），只落玩家实选成员；`src/lib/systemSelection.ts` 审计已选/上限（超发或漏发），角色详情成长路径提供「校正选择」对话框按名单收敛并保留池容器
- 发布校正任务：`src/lib/growthCorrection.ts` 把异常体系初始化为 `feature-choice` 校正项（预填合法选择）；成长路径「发布校正任务」按钮把校正项与最早一条未完成任务合并（旧任务取消），无未完成任务时发布当前等级独立校正任务；服务端 `manual.ts` 支持 `correction`（允许目标等级等于当前、初始 choices、批量取消来源任务），`_shared.applyGrowthTaskToCharacter` 按选择移除超发成员并补齐漏选成员；批准日志标记为「完成校正任务」，等级不变时不写升级文案
- 生命值掷骰：`GrowthHpGain` 改为 `{ hitDie?, conMod, formula, fixed? }`（formula 如 `d10 + 2`）；`buildGrowthTaskItems` 的 hp 项改为必填掷骰输入，`GrowthTaskWizard` 提供数字输入 + 「掷骰」按钮（复用 `diceService.rollDice`）与结果预览；前后端 `validateGrowthTaskChoices` / `validateChoices` 校验掷骰范围 `1..hitDie`；`_shared.applyGrowthTaskToCharacter` 按 `max(1, hpRoll + conMod)` 增加 `maxHp`/`currentHp`，无掷骰时回退旧快照 `fixed`；审核弹窗与路径时间线展示掷骰公式

## 下一步

1. 人工验收：角色详情成长路径「发布校正任务」→ 玩家圆桌填写（校正项 + 并入的未完成项）→ DM 审核批准；确认成员收敛到规则数量、池容器保留、旧任务 cancelled。
2. 人工验收：DM `/growth-tasks` 手工创建 → 审核 diff 预演 → 批准落卡；玩家圆桌填写含手工补充项的任务并提交。
3. 如需覆盖外部 API 写路径，再在 `PUT /api/characters/[id]` 增加服务端生成（需先把纯函数与选项展平抽到 `functions` 可复用层，避免路径版本分叉）。
4. 后续迭代：专长库落地后替换属性值提升的手工专长补充。

## 验证方式

- 基线：`sh scripts/probes/run.sh`（期望末行 `ALL PROBES OK`）
- 本功能探针：`scripts/probes/probe-growth-path.cjs`、`scripts/probes/probe-growth-tasks.cjs`、`scripts/probes/probe-growth-api.cjs`
- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`
- 服务端语法：`npx esbuild functions/api/growth-tasks/**/*.ts --bundle --external:* ...`（或本地 Pages 运行）

## 分支与提交

- P1 分支：`feature/character-growth-tasks`，提交 `1c8c312`，合并 `8dcfc66`
- P2/P3 分支：`feature/character-growth-tasks-p2`
- P4 分支：`feature/character-growth-tasks-p4`
- 战技收敛分支：`fix/battle-master-maneuver-selection`，合并 `16890f4`
- 校正任务分支：`feat/growth-correction-task`，提交 `75abece`，合并 `93c1ba6`（已推送 main）
