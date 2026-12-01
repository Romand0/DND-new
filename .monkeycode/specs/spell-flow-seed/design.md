# 法术流程种子（spell-flow-seed）技术设计

## 1. 架构总览

```mermaid
graph TD
    A["src/data/flows/spell/<环阶>/*.flow.json"] --> B["scripts/build-flow-seed.ts"]
    B --> C["validateScript"]
    B --> D["compileScriptToGraph + ensureNodePositions"]
    B --> E["public/flows-seed.json"]
    B --> F["public/flows-seed-manifest.json"]
    E --> G["src/data/flowSeed.ts"]
    F --> G
    G --> H["flowStore 种子 ∪ 本地镜像"]
    H --> I["CombatSpellModal 流程解析"]
    H --> J["FlowList / 编辑器读取"]
```

复用 `src/data/libraryMerge.ts` 的既有约定，但流程种子只需「同 id 覆盖」，读取期不写回缓存。

## 2. 源码布局与 schema

- 目录：`src/data/flows/spell/<环阶>/<spellId>.flow.json`（戏法/1环…9环）
- 源文件 = `FlowDefinition` 子集，仅 `id`/`name`/`category`/`spellId`/`description?`/`script`
- `id` 约定 `spell:<spellId>`，与 `parseFlowId` 的 `spell` 类别一致
- `spellId` 用于运行期自绑定，必须与法术种子 id 一致

示例（fireball）：

```json
{
  "id": "spell:fireball",
  "name": "火球术",
  "category": "spell",
  "spellId": "fireball",
  "script": { "hat": { "kind": "hat", "id": "hat_start", "label": "开始施放", "config": {} }, "body": [] }
}
```

## 3. 构建期（scripts/build-flow-seed.ts）

入口由 `scripts/flow-seed-run.mjs` 用 esbuild 打包后执行（仓库历史上无 TS 运行时，独立打包脚本可同时供本地与 CI 使用）。

流程：

1. 递归读取 `src/data/flows/**/*.flow.json`
2. 校验必填字段与 `id`/`spellId` 唯一性
3. `validateScript(script)` 汇总错误，非空即抛出（含文件路径）
4. `compileScriptToGraph(structuredClone(script))` → `ensureNodePositions({ ...flow, nodes, edges })`
5. 组装种子 `FlowDefinition`：`status: 'published'`、`version`/`publishedVersion` 由 manifest 版本填充（占位 0，运行期以 manifest.version 覆盖）
6. `JSON.stringify` 稳定输出（按 id 排序，2 空格缩进）
7. 计算 `sha256` 前 16 位作为 `hash`
8. 读取旧 manifest：hash 相同则沿用 `version`，否则 `version + 1`
9. `--check`：对比内存结果与磁盘 `public/flows-seed.json`、manifest，任一不一致非零退出
10. 写模式：写入两个产物

**package.json**

- `flow-seed`: 生成产物
- `validate-flow-seed`: `--check`
- `build`: `node scripts/validate-seed.cjs && node scripts/flow-seed-run.mjs --check && tsc -b && vite build`

## 4. 运行期载入（src/data/flowSeed.ts）

对齐 `spellSeed.ts`：

- 常量 `SEED_URL = '/flows-seed.json'`、`MANIFEST_URL = '/flows-seed-manifest.json'`
- 模块状态：`seedFlows`、`manifestVersion`、`status: 'idle' | 'loading' | 'ready' | 'error'`、`waiters`、`listeners`
- `warmFlowSeed()`：并发去重；fetch manifest（必需）+ 数据；失败置 `error` 并 resolve，不抛出
- `version` 与缓存比较实现幂等：版本未变则跳过解析
- 载入后 `seedFlows = raw.map(f => ({ ...f, status: 'published', version: manifest.version, publishedVersion: manifest.version }))`
- `getSeedFlows()`、`getSeedFlow(id)`、`getSeedFlowBySpellId(spellId)`、`subscribeFlowSeed()`

## 5. flowStore 合并

新增模块级 `seedFlows`（来自 `flowSeed` 的 `getSeedFlows()` 快照），并在 `flowSeed.subscribeFlowSeed` 时刷新 + `notify()`。

合并规则：

```
mergedFlows = 本地镜像 flows  +  seedFlows.filter(s => !flows.some(f => f.id === s.id))
```

- 本地镜像 / D1 同 id 赢
- 读取接口统一走 `mergedFlows()`：`getAll`、`getById`、`getPublished`、`getAllPublished`、`getPublishedByName`
- 新增 `findPublishedBySpellId(spellId)`：先按 `spellId` 精确匹配，再回退 `id === 'spell:' + spellId`；仅返回 `publishedVersion > 0`
- `fetchRemote` 重建 `flows` 后无需特殊处理，读取期合并自动补回种子

写入路径（create/update/delete/publish）只操作本地镜像与 D1，不触碰种子，避免污染。

## 6. 战斗内解析（CombatSpellModal）

现有逻辑：`fetchBindingsBySpell(spell.id)` → 取首个 `flowId` → `handlePickSpell` → `flowStore.getPublished(flowId)`。

改动最小化：维护绑定时，若 D1 返回空，则 `flowStore.findPublishedBySpellId(spell.id)` 的 `id` 写入映射。优先级 D1 > 种子。无结果时保持现状（无流程提示）。

```ts
if (!flowId) {
  const seedFlow = flowStore.findPublishedBySpellId(spell.id);
  if (seedFlow) flowId = seedFlow.id;
}
```

`handlePickSpell` 的 `flowStore.getPublished(flowId)` 已能命中种子，无需另开分支；远程兜底 `pullRemote` 仅在本地找不到时触发。

## 7. 正确性与边界

- **版本幂等**：manifest hash 基于稳定序列化；避免 `generatedAt` 进入 hash
- **持久化隔离**：种子不写 localStorage；`writeCache` 只写 `flows`
- **失败降级**：种子 fetch 失败仅记录 `status='error'`，读取接口回退本地镜像
- **并发**：`warmFlowSeed` 单飞，重复调用复用同一 Promise
- **ID 稳定**：块 id 即编译节点 id，执行日志可对照

## 8. 测试策略

- **构建期**：故意制造非法块（缺失 `hat`、未知 `nodeType`）验证 `--check` 非零退出；正常源码验证可重复生成且 hash 不变
- **数据级探针** `scripts/probes/probe-flow-seed.cjs`：
  - 种子载入后 `getSeedFlow('spell:fireball')` 存在且 `publishedVersion > 0`
  - `findPublishedBySpellId('fireball')` 命中
  - 编译图含预期节点类型（`cast_start`/`select_target`/`saving_throw`/`apply_effect`）
  - D1 同 id 覆盖时本地镜像优先
- **冒烟**：`probe-out-of-combat-cast`、`probe-passive2` 保持通过
- UI 交互链（打开火球术施法弹窗、选择流程）按项目约定留人工验收

## 9. 参考

- `src/data/spellSeed.ts`（单文件种子 + manifest 幂等）
- `src/data/libraryMerge.ts`（覆盖语义）
- `src/types/flowScript.ts`、`src/lib/flowScriptCompile.ts`、`src/utils/flow-editor/validation.ts`
- `src/data/flowStore.ts`、`src/components/CombatSpellModal.tsx`
- `.monkeycode/specs/spell-seed-overrides/`（上一轮法术种子实现）
