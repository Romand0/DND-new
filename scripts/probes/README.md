# 回归探针

无头 Playwright 脚本，覆盖战斗沙盘、规则引擎、数据契约与界面冒烟。默认假设 dev server 在 5174。

```bash
# 全部跑（静默：只出失败与汇总）
BASE_URL=http://localhost:5174 sh scripts/probes/run.sh

# 单个跑，看完整 PASS 列表
NODE_PATH=$(npm root -g) node scripts/probes/probe-reaction.cjs
```

## 工作流：领域路由 + 三态结果 + 可靠度豁免

探针元数据与路由规则统一登记在 `scripts/probes/probes.json`，由 `scripts/probes/workflow.mjs` 执行（`run.sh` 是其入口封装）。

```bash
# 只跑受影响领域（可传多个变更文件）
node scripts/probes/workflow.mjs --changed src/data/combatStore.ts
node scripts/probes/workflow.mjs --domain combat-engine,manual-record

# 从 git 基线自动取变更并记录可靠度；单领域可尝试豁免
node scripts/probes/workflow.mjs --diff origin/main --task-type engine-logic --exempt

# 先看路由/豁免计划，不跑探针
node scripts/probes/workflow.mjs --plan --changed src/pages/SpellDetail.tsx --task-type seed-content --exempt

# 查看领域清单或可靠度账本；缺陷逃逸时撤销豁免
node scripts/probes/workflow.mjs --list-domains
node scripts/probes/reliability.mjs status --task-type engine-logic
node scripts/probes/reliability.mjs escape --task-type engine-logic --domain combat-engine --note "漏测回归"
```

规则：

- **领域预划分**：每个探针归属一个领域，`paths` 声明该领域源码路径。变更命中领域只跑该领域探针；多领域取并集。
- **升级全量**：命中 `basePaths`（共享类型、核心 store 契约、构建配置、探针工作流自身）或任何未归属路径时，自动升级全量并绕过豁免。
- **三态结果**：`PASS`（退出 0）、`ASSERT_FAIL`（断言/超时/脚本错误）、`ENV_INVALID`（连接拒绝、浏览器缺失/关闭等环境异常）。`ENV_INVALID` 不计入可靠度，需冷重启 dev server 后重跑（退出码 2）。
- **可靠度豁免**：账本默认在 `.monkeycode/probes/reliability.json`（本地运行数据，不入库）。按 `task-type × domain` 统计，须满足样本数 ≥20、Wilson 95% 置信下界 ≥0.90、`ENV_INVALID` 率 <10% 才可豁免；基础层或该领域 bundle hash（基础层 + 领域配置 + 该领域探针源码）变化自动失效。
- **豁免边界**：仅单领域路由可豁免；跨领域、全量、基础层变更一律绕过。只跳过 `kind` 为 `engine`/`data` 的探针；`ui`/`api`/`debug` 探针与所有不可豁免探针始终运行。豁免只表示低风险领域可跳过探针；推送门禁以探针为准（见 `AGENTS.md` §8），类型检查与种子校验可按需排查，不阻塞推送。
- **缺陷逃逸**：发现漏测立即执行 `reliability.mjs escape`，清空该 `task-type × domain` 样本并撤销豁免，重新累计合格样本后才恢复。
- **新增探针**：必须在 `scripts/probes/probes.json` 对应领域的 `probes` 中登记 `kind` / `cost`，未登记或登记了不存在的文件会直接报错。

约定：

- 新选择器先在临时 debug 脚本验证，再补进全量探针
- 探针依赖 `/src/**` 动态 import，`BASE_URL` 变化时同步改 store 注入逻辑
- 改了源码先冷重启 dev server，避免 HMR 模块实例分裂造成假失败
- 引擎/数据/结算逻辑用数据级断言；UI 交互链人工验收，探针只断言落账结果（见 `AGENTS.md` §8.2）
