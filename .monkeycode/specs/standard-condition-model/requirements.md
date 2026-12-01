# 标准状态（Condition）模型分离需求

## 背景

D&D 5e 的“状态/条件”（blinded、charmed、deafened、frightened、grappled、incapacitated、invisible、paralyzed、petrified、poisoned、prone、restrained、stunned、unconscious、exhaustion）共享一套标准语义：条件之间存在包含关系，条件会统一影响动作、反应、豁免、攻击判定、速度与免疫。

当前实现把这些标准条件与 `advantage`、`damage_affinity`、`check_modifier`、`rage`、`goaded`、`disarmed`、`dodging`、`hidden`、`slowed`、`no_heal` 等通用状态放在同一张 `statusLibrary` 扁平表里，定义层没有 `kind` 分类，条件包含关系靠重复 `effects` 与 `combatantPatch.isIncapacitated` 模拟。由此产生四类问题：

- 状态库、附加面板、免疫判定无法区分“标准条件”和“临时效果载体”。
- 条件语义不完整：`paralyzed/petrified/stunned` 缺少自动失败豁免与动作/反应门控，`grappled` 的 `effects` 为空，`exhaustion` 完全缺失。
- 条件包含关系没有单一事实源，新增条件或调整规则需要多处复制。
- `conditionImmunity` 按中文名匹配全部状态，通用状态可能被误当作条件免疫目标。

本项目把标准条件建模为独立分类与独立规则层，保留现有状态机、持久化格式和流程 DSL 的兼容性。

## 术语

- **标准条件（Condition）**：5e 规则书中定义的 14 种条件加力竭（Exhaustion），拥有标准规则的命名状态。
- **通用状态（Effect Status）**：由法术、职业能力或 DM 手动附加的效果载体，如伤害修饰、优劣势载体、无法恢复生命、躲藏等。
- **条件闭包（Condition Closure）**：目标当前活跃条件及其隐含条件组成的集合，如 `paralyzed` 的闭包包含 `incapacitated`。
- **条件规则（Condition Rule）**：由条件 ID 驱动的动作门控、豁免自动失败、攻击判定修正、速度限制与伤害修正。
- **状态实例（StatusInstance）**：运行时附着在角色或参战者上的活跃状态记录。

## 需求

### R1 定义分类

- R1.1 `StatusDefinition` 必须新增 `kind: 'condition' | 'effect'` 字段，所有内建状态定义必须显式声明分类。
- R1.2 14 种标准条件与 `exhaustion` 必须注册为 `kind: 'condition'`；`advantage`、`damage_affinity`、`check_modifier`、`rage`、`goaded`、`disarmed`、`dodging`、`disengaging`、`hidden`、`slowed`、`no_heal` 等必须注册为 `kind: 'effect'`。
- R1.3 `statusLibrary.get(id)` 必须保持全量查询兼容；`statusLibrary.list()` 必须支持按 `kind` 过滤，并提供 `listConditions()` 与 `listEffects()` 语义等价接口。
- R1.4 从 `localStorage` 载入的旧自定义状态缺少 `kind` 时，运行时必须按 `effect` 处理，不得阻断应用启动。
- R1.5 新增状态定义时，构建期或注册期必须校验 `kind` 值合法，非法值必须报错并拒绝注册。

### R2 条件闭包与包含关系

- R2.1 条件包含关系必须收敛到单一规则表，至少覆盖：
  - `paralyzed`、`petrified`、`stunned`、`unconscious` 包含 `incapacitated`。
  - `unconscious` 包含 `prone`。
- R2.2 `statusManager.getEffects()` 与 `deriveCombatantStatusFlags()` 必须读取条件闭包，使隐含条件的基础效果参与结算。
- R2.3 条件定义中不得再通过复制 `incapacitated` 的 `effects` 来维护包含关系；条件专属规则保留在自身定义中。
- R2.4 条件闭包必须是有向无环图；注册期检测到环时必须在开发/构建阶段报错。
- R2.5 条件闭包计算必须基于当前活跃实例，实例过期或被移除后闭包同步收缩。

### R3 标准条件规则

- R3.1 `incapacitated` 必须阻断动作、附赠动作、反应、言语与专注，并含有先攻劣势规则。
- R3.2 `paralyzed`、`petrified`、`stunned`、`unconscious` 必须自动失败力量与敏捷豁免，`unconscious` 还必须阻断反应。
- R3.3 针对 `paralyzed`、`petrified`、`stunned`、`unconscious` 的攻击必须具有优势；5 尺内的攻击命中必须标记为致命一击候选。
- R3.4 `petrified` 必须对全部伤害具有易伤语义，并在攻击判定中体现自动命中候选。
- R3.5 `grappled` 与 `restrained` 必须将速度设为 0；`prone` 必须体现爬行移动成本、起身消耗与攻击判定修正。
- R3.6 `frightened` 必须体现对恐惧源的攻击劣势，并保留恐惧源引用供移动限制判定。
- R3.7 `blinded`、`deafened`、`charmed`、`invisible`、`poisoned` 必须保留现有规则语义，并统一走条件规则读取路径。
- R3.8 `exhaustion` 必须以 1 至 6 级模型存在：每次施加提升 1 级，长休降低 1 级，6 级触发死亡；等级必须持久化在状态实例元数据中。
- R3.9 条件实例默认采用 `replace` 叠加规则；`exhaustion` 采用等级累积规则，重复施加必须提升等级而非新增第二条力竭实例。

### R4 条件免疫

- R4.1 条件免疫判定必须只匹配 `kind: 'condition'` 的状态定义。
- R4.2 通用状态（如 `damage_affinity`、`advantage`、`no_heal`）不得被条件免疫拦截。
- R4.3 中文名变体归一必须保留，至少覆盖“受擒/擒抱”“恐慌/惊恐/恐惧”，并补充标准条件别名。
- R4.4 免疫拦截必须发生在条件附加入口，流程施法、战技 rider、手动附加面板共用同一判定。

### R5 现有系统集成

- R5.1 `statusRuntime.deriveCombatantStatusFlags()` 必须由条件闭包推导动作、言语、手势与专注标志，不得回读旧的 `combatantPatch` 写入值作为唯一依据。
- R5.2 `somaticCheck` 必须从标准条件的规则配置推导手势阻断集合。
- R5.3 `advantageRules` 必须能够读取条件闭包产生的攻击/检定修正。
- R5.4 `flowCompiler` 的 `statusId` 挂载与 `remove_status` 必须继续支持标准条件与通用状态；条件免疫只对标准条件生效。
- R5.5 `StatusAttachPanel` 必须分组展示“标准条件”和“通用状态”，力竭提供等级增减控件。
- R5.6 `CharacterDetail` 等只读视图必须能区分条件与通用状态标签。
- R5.7 战斗记录、状态持久化与状态投影格式保持向后兼容；新增字段必须可选或可回退。

### R6 验证与可观测性

- R6.1 必须新增数据级探针，覆盖条件分类、闭包、动作门控、自动失败豁免、攻击修正、速度限制、力竭等级与条件免疫。
- R6.2 现有 `probe-condition-immunity`、`probe-status-persistence`、`probe-status-projection`、`probe-flow-seed` 必须保持通过。
- R6.3 条件闭包环、非法 `kind`、未知条件 ID 必须产生可定位的日志或探针失败信息。
- R6.4 `npm run build` 必须继续通过，且不新增运行时错误。

## 非目标

- 本期不实现全部法术与怪物能力的自动化条件裁定。
- 本期不重写状态实例存储格式，不要求迁移已有 `StatusInstance`。
- 本期不提供 DM 自定义条件编辑器；自定义状态继续按通用状态处理。
- 本期不覆盖心灵控制、凝视、光环等需要战斗外持续裁定的复杂条件来源。

## 验收口径

- 标准条件数量为 15（14 种条件 + 力竭），且全部为 `kind: 'condition'`。
- `paralyzed` 的闭包包含 `incapacitated`，动作门控与自动失败豁免均可由数据级探针验证。
- `petrified` 的易伤与致命一击候选可被攻击结算读取。
- 通用状态不会被条件免疫拦截。
- 力竭 1 至 6 级可累积、可长休降低、6 级触发死亡。
