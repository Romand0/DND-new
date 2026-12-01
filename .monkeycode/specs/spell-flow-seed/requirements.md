# 法术流程种子（spell-flow-seed）需求

## 背景

法术流程（`FlowDefinition.script`）当前只存在于 D1 `flows` 表与本地镜像，新增/修订必须经由编辑器逐条发布。Agent 与开发者在脱离运行环境时无法批量贡献流程，流程与法术的绑定又依赖 `spell_flow_bindings` 表，维护成本高且易漏。

本项目已有成熟的种子模式：三宝书 `seedLoader` 分片 + `libraryMerge.mergeBaseline`，法术库 `spellSeed` 单文件 + 覆盖行/墓碑。流程种子复用同一套思路：源码进 Git，构建期校验并编译，运行期与 D1 合并。

## 术语

- **流程种子**：随仓库分发、只读的 `FlowDefinition`，源码为 `src/data/flows/**/*.flow.json`。
- **种子流程**：运行期从 `/flows-seed.json` 载入的流程种子实例，`publishedVersion > 0`。
- **自绑定**：种子流程通过 `spellId` 字段直接声明所属法术，无需 `spell_flow_bindings` 行。
- **D1 覆盖**：云端同 id 流程存在时，以云端为准（`flowStore` 现有镜像语义）。

## 需求

### R1 Git 为流程种子唯一来源

- R1.1 每条种子流程必须是独立 JSON 文件，位于 `src/data/flows/spell/<环阶>/<spellId>.flow.json`（环阶目录与法术等级一致）。
- R1.2 文件必须包含 `id`、`name`、`category`、`spellId` 与 `script`（`FlowScript` 树）。
- R1.3 文件内不写 `nodes`/`edges`；由构建期从 `script` 编译生成，禁止手写图数据。
- R1.4 同一 `id` 或同一 `spellId` 在种子集合内必须唯一。

### R2 构建期校验与编译

- R2.1 构建必须对每条种子流程执行 `validateScript`，任一错误阻断构建并输出文件路径与错误消息。
- R2.2 构建必须执行 `compileScriptToGraph` 并经 `ensureNodePositions` 补齐布局，失败即阻断。
- R2.3 构建产出 `public/flows-seed.json`（数组）与 `public/flows-seed-manifest.json`（`version`/`hash`/`count`）。
- R2.4 内容未变化时 `version` 保持不变；内容变化时 `version` 递增（单调整数）。
- R2.5 构建以 `--check` 模式运行时不得写文件；产物与源码不一致时以非零码退出。

### R3 运行期种子解析

- R3.1 应用启动时预热流程种子，完成后通知订阅者。
- R3.2 `flowStore` 的读取接口必须同时覆盖本地镜像与种子流程。
- R3.3 种子流程以 `publishedVersion = manifest.version` 对外呈现为已发布。
- R3.4 同 `id` 时本地镜像优先于种子流程。
- R3.5 提供按 `spellId` 查找已发布种子流程的能力（`findPublishedBySpellId`）。

### R4 战斗内流程解析

- R4.1 战斗内施法解析流程时，优先使用 D1 `spell_flow_bindings`；无绑定时回退到种子 `spellId` 自绑定。
- R4.2 两者皆无时保持现有行为：不阻断施法，仅无流程图。

### R5 失败降级

- R5.1 种子文件缺失或解析失败时，应用照常启动，`flowStore` 仅使用本地镜像与 D1。
- R5.2 种子载入失败不得写坏本地流程缓存。

## 非目标

- 本期不做团组私有的种子流程覆盖行/墓碑删除（沿用流程既有 D1 覆盖语义即可）。
- 本期不做流程编辑器对种子流程的只读门禁或「种子/自建」徽标。
- 本期不做逐段射线结算、多目标 `attack_roll` partial 修复等引擎改动。
- 本期只交付 `fireball` 一条端到端原型，铺量在原型验证通过后另行推进。
