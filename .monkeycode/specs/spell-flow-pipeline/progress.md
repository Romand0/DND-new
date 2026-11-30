# 进度：spell-flow-pipeline

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把 360 条法术库中"机制可结构化"的部分，用 FlowScript 流程 + 绑定固化为可运行时消费的声明；评估其成本与可行性，决定是否值得规模化。

## 阶段状态
- [x] 侦查：法术库规模、DSL/校验器/编译器能力边界、成本模型
- [x] 10 条直伤法术真实批次实测（首过率 + 语义保真 + token 足迹）
- [ ] 依据实测结果定方向（掷骰派生模型 / seed 导出 / schema 补字段）

当前：评估完成，等待方向决策。

## 实测记录（10 条直伤法术，手工撰写第一版脚本）

环境：`buildSystemPrompt()` + `buildUserPrompt({name,level,text})` → FlowScript JSON → `validateScript` + `compileScriptToGraph`。

### 结构首过率
- **10/10 PASS**（validateScript 零错误，图编译成功）。

### 字符足迹（确定性）
- 系统提示词：8536 字符（每次调用固定重复）
- 用户提示词：合计 702 字符（均值约 70）
- 输出 JSON：合计约 6633 字符（均值约 663）
- 单批次 10 次调用总字符 ≈ 92.7k；其中系统提示词占 85.4k（≈92%）
- 外推 180 条单次生成 ≈ 1.67M 字符，系统提示词固定重复 ≈ 1.54M 字符（主要成本项）；按混合中英/JSON 粗估 0.5–0.9M tokens

### 伤害语义保真（按"直伤"口径）
- 立即正确 7/10：火焰箭、冷冻射线、毒气喷涌、燃烧之手、雷鸣波、火球术、闪电束
- 一次修正后正确 8/10：魔法飞弹（公式模式需写 `3d4+3` / `1d4+1` 才能带出每镖固定 +1；首版漏了固定值）
- 引擎/作者需额外工作 2/10：
  - 灼热射线：3 道**各自独立攻击**的射线，当前 DSL 只能表达"一次攻击 + 合并骰数"，攻击次数语义不符
  - 致病射线：命中后的"中毒"状态 rider 无对应 effectType，`saving_throw` 步骤无下游消费者（伤害本身正确）

### 关键引擎发现
- `attack_roll` 的 if 形态正确编译：`attack -> dmg [on_success]`、`attack -> end [on_failure]`，命中才结算伤害。
- `scaled_effect` 运行时支持 `halfDamageOnSave`，且 schema 已含该字段（`NODE_CONFIG_SCHEMA.scaled_effect`，`src/types/flow.ts:1184`），编辑器可正常配置。半伤法术无需额外改动。
- 公式模式 `baseDice`/`perLevelDice` 支持每级固定加值（`bonus + per.bonus*extra`），可表达"每镖 +1"这类升环。
- 多目标 `attack_roll` 命中混合时 `status='partial'`，`on_success`/`on_failure` 均不触发（群体攻击法术需注意）。

## 已决策
- 只评估"直伤"口径的自动化可行性；速度/推离/点燃/中毒等 rider 属长尾，不纳入本轮。
- 成本瓶颈不在 token，而在人工语义复核；系统提示词重复是最大可优化项（可批量多法术/次）。

## 下一步
1. 与用户确认方向：(a) 掷骰从绑定流程派生 vs 自由输入；(b) 是否导出 flow/bindings 为 seed；(c) 直伤"机械表"优先。
2. 若要规模化：优先做"标准原型机械表"（attack/save/damageDice/damageType/scaling）覆盖 7–8 成，流程图只兜底长尾（射线/多段攻击/状态 rider）。
3. 待修：多目标 `attack_roll` 的 `partial` 状态不触发 if 分支（群体攻击法术漏结算），需评估是否让 `partial` 视作 `on_success` 或拆分逐目标。

## 验证方式
- 复现批次：`/tmp/opencode/batch10.mjs`（esbuild `--alias:@=./src` 打包后 node 运行）
- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`

## 分支与提交
- 分支：`main`（本轮仅评估，未改源码）
