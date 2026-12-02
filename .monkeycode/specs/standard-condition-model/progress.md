# 进度：standard-condition-model

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把 5e 标准条件从通用状态库中分离为独立分类与规则层，统一条件闭包、动作门控、自动失败豁免、攻击修正、速度限制、条件免疫与力竭等级，同时保持现有状态实例、持久化和流程 DSL 兼容。

## 阶段状态
- [x] 规划：`requirements.md` + `design.md`（EARS 需求、条件分类/闭包/力竭/免疫/集成与分批实施）
- [x] P1 分类与兼容：`StatusDefinition.kind`、`statusLibrary.list(kind)`、内建定义补齐、`conditionRules.ts` 骨架
- [x] P2 条件闭包与门控：`expandConditionClosure`、`getActiveConditionClosure`、`getEffects`/`statusRuntime`/`somaticCheck` 接入、移除重复效果
- [x] P3 战斗规则补全（核心）：自动失败豁免接入豁免结算、5 尺内致命一击、石化抗性、速度归零接入移动/疾走、恐惧源引用
- [x] P3 余项：倒地爬行/起身成本、恐惧源移动限制、`advantageRules` 攻击修正改读闭包
- [x] P4 力竭与免疫：`exhaustionRules.ts`、等级累积实例、长休降低、6 级致命、免疫只匹配条件
- [x] P5 展示与文档：`StatusAttachPanel` 标准条件/通用状态分组与力竭等级、`CharacterDetail` 状态分组、`docs/patterns` 5.18 与 `AGENTS.md` 索引

当前：全部阶段完成（探针 112 项）。标准条件模型已覆盖分类、闭包、动作/豁免/攻击/速度规则、力竭、免疫与展示层。

## 已决策
- 实例不物化隐含条件：`paralyzed` 只保留自身实例，`incapacitated` 由闭包派生，避免持续时间与展示重复。
- 力竭使用 `scope: 'global'` 实例 + `metadata.level`：力竭跨战斗与长休存在，不能只挂 combat 作用域。
- `statusLibrary.get(id)` 保持全量查询：现有调用方零改动，新分类通过 `list(kind)` 与条件规则逐步接入。
- 旧自定义定义缺少 `kind` 时按 `effect` 处理：保证历史 `localStorage` 数据可加载。
- 条件免疫只匹配 `kind === 'condition'`：避免 `damage_affinity` 等通用状态被“免疫伤害修饰”误拦截。
- 旧实例 `metadata.combatantPatch` 不再参与推导：历史数据保留但无消费方，能力标志以条件闭包为准。
- 放弃方案：直接把标准条件拆成独立 store —— 会破坏现有 `statusManager`/持久化/流程 `statusId` 接口，收益低于迁移成本。
- 石化对全部伤害为抗性（5e 规则），修正规划早期“易伤”表述；力竭按 1–6 级累积。
- P1 的 `conditionRules` 仅作为规则单一事实源，暂不替换 `statusRuntime` 当前推导，避免同阶段改变战斗行为。
- P2 的 `getEffects` 按 `effect.id` 去重静态定义效果，实例级效果独立追加（携带实例 config，不能合并）。
- 标准条件定义移除 `combatantPatch`；能力标志统一由条件闭包与规则表推导。
- `incapacitated` 不再阻断言语；言语封锁只由 `paralyzed/petrified/unconscious` 等明确条件声明。
- `grappled` 不再阻断手势，只保留速度归零；石化的全伤害抗性以 `damage_resistance` 定义效果落地。
- P3 用 `conditionRules` 纯函数推导（`deriveAutoFailSaveAbilities`/`deriveAttackFlags`/`deriveSpeedRestriction`），豁免结算与战斗速度消费推导结果，不复制条件语义。
- 自动失败豁免兼容仅 `isUnconscious` 标记、未挂状态实例的旧数据。
- 致命一击在 `CombatAttackModal` 按「目标闭包 autoCritWithin5ft + 距离 ≤1 格」计算并回传 `isAutoCrit`，战斗事件与伤害结算共同读取。
- 条件速度归零在 `consumeMovement` 中直接返回 0，避免未配置 `speed` 时回退放行；疾走与剩余移动力同步应用。
- 流程落地的状态实例写入 `metadata.sourceId`（施法者），`getFrightenedSourceId` 读取恐惧源。
- 力竭持久源是角色卡 `character.statuses`；战斗域提升只写内存实例，结算按继承流程回写，避免同一次力竭双份。
- `statusManager.applyEffect` 对带 `condition.exhaustion` 的定义走等级累积分支，重复施加不新增实例。
- 6 级力竭的死亡由施加方落地：`StatusAttachPanel` 将参战者置为死亡并提示。
- 条件免疫 `conditionNameOf` 仅接受 `kind === 'condition'`，别名补齐麻痹/瘫痪、俯卧/倒地、隐身/隐形、疲劳/力竭等。
- 倒地爬行每尺耗 2 尺移动力，必须整次支付，不足则拒绝且不消耗半截；撤回按倍率退还，剩余移动力按倍率折算实际距离。
- 起身消耗一半战斗速度的移动力并解除倒地；速度归零时成本 0；移动力不足拒绝且保持倒地。
- 恐惧移动限制只在放映/资源消耗模式生效：目标距离恐惧源必须不减小（切比雪夫距离），由 `Battleground.validateMove` 在移动前拦截。
- `advantageRules` 跳过 `kind==='condition'` 的定义 effects，统一由 `deriveAttackFlags` 闭包合并，避免重复计数。
- P5 展示层按 `kind` 分组（标准条件/通用状态），条件定义不复制能力语义；力竭在状态面板与角色卡均显示当前等级。

## 下一步
1. 全部规划阶段已完成；后续新增条件先改 `conditionRules` 规则表，再补探针断言。
2. `docs/generated/src/**` 由 docs workflow 重新生成，不手改。
3. 每批完成后跑 `probe-condition-model`、`probe-status-persistence`、`probe-status-projection`、`probe-flow-seed`。

## 验证方式
- 本功能探针：`NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-condition-model.cjs`（P1 起建）
- 回归探针：`probe-condition-immunity.cjs` / `probe-status-persistence.cjs` / `probe-status-projection.cjs` / `probe-flow-seed.cjs`
- 类型：`npx tsc -p tsconfig.app.json --noEmit`
- 构建：`npm run build`（含 seed 校验）
- 改源码后冷重启 dev server：`npm run dev -- --port 5174 --strictPort`

## 分支与提交
- 分支：`feature/standard-condition-model`（已合并入 main）
- 关键提交：`8089335` 规划文档；`7fade90` P1 分类与条件规则；`2955ce6` P1 进度与石化抗性修正；`651616d` P1 merge；`b6ef9a9` P2 条件闭包与门控；`6d12d6e` P2 merge；`59614c4` P3 核心 merge；`64aea16` P4 merge；`971488f` P3 余项 merge；P5 merge 见 git log
