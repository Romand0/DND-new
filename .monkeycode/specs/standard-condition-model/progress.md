# 进度：standard-condition-model

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把 5e 标准条件从通用状态库中分离为独立分类与规则层，统一条件闭包、动作门控、自动失败豁免、攻击修正、速度限制、条件免疫与力竭等级，同时保持现有状态实例、持久化和流程 DSL 兼容。

## 阶段状态
- [x] 规划：`requirements.md` + `design.md`（EARS 需求、条件分类/闭包/力竭/免疫/集成与分批实施）
- [ ] P1 分类与兼容：`StatusDefinition.kind`、`statusLibrary.list(kind)`、内建定义补齐、`conditionRules.ts` 骨架
- [ ] P2 条件闭包与门控：`expandConditionClosure`、`getActiveConditionClosure`、`getEffects`/`statusRuntime`/`somaticCheck` 接入、移除重复效果
- [ ] P3 战斗规则补全：自动失败豁免、受击优势/致命一击、石化易伤、速度归零、倒地成本、恐惧源
- [ ] P4 力竭与免疫：`exhaustionRules.ts`、全局等级实例、长休降低、6 级死亡、免疫只匹配条件
- [ ] P5 展示与文档：`StatusAttachPanel` 分组与力竭控件、`CharacterDetail` 标签分组、docs 更新

当前：规划已完成，待进入 P1。

## 已决策
- 实例不物化隐含条件：`paralyzed` 只保留自身实例，`incapacitated` 由闭包派生，避免持续时间与展示重复。
- 力竭使用 `scope: 'global'` 实例 + `metadata.level`：力竭跨战斗与长休存在，不能只挂 combat 作用域。
- `statusLibrary.get(id)` 保持全量查询：现有调用方零改动，新分类通过 `list(kind)` 与条件规则逐步接入。
- 旧自定义定义缺少 `kind` 时按 `effect` 处理：保证历史 `localStorage` 数据可加载。
- 条件免疫只匹配 `kind === 'condition'`：避免 `damage_affinity` 等通用状态被“免疫伤害修饰”误拦截。
- 兼容旧实例 `metadata.combatantPatch`：读取保留，冲突时以条件闭包推导值为准。
- 放弃方案：直接把标准条件拆成独立 store —— 会破坏现有 `statusManager`/持久化/流程 `statusId` 接口，收益低于迁移成本。

## 下一步
1. 进入 P1：读 `src/types/status.ts`、`src/data/statusLibrary.ts`、`src/data/statusRuntime.ts`，补 `kind` 与 `ConditionRuleSpec`，实现注册校验与 `list(kind)`。
2. 新建 `src/data/conditionRules.ts`：先落 `STANDARD_CONDITION_IDS`、`CONDITION_IMPLIES`、`expandConditionClosure()`、`deriveConditionFlags()`。
3. P1 完成后补 `probe-condition-model.cjs` 的分类与闭包断言，跑 `probe-status-persistence` 回归。
4. 按 `design.md` 的 P2–P5 顺序推进，每阶段独立提交。

## 验证方式
- 本功能探针：`NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-condition-model.cjs`（P1 起建）
- 回归探针：`probe-condition-immunity.cjs` / `probe-status-persistence.cjs` / `probe-status-projection.cjs` / `probe-flow-seed.cjs`
- 类型：`npx tsc -p tsconfig.app.json --noEmit`
- 构建：`npm run build`（含 seed 校验）
- 改源码后冷重启 dev server：`npm run dev -- --port 5174 --strictPort`

## 分支与提交
- 分支：`feature/standard-condition-model`
- 关键提交：待 P1 提交后回填
