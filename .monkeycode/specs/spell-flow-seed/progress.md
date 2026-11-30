# 进度：法术流程种子（spell-flow-seed）

## 阶段状态

- [x] 可行性评估（FlowDefinition 纯 JSON、validateScript + compileScriptToGraph 可 Node 跑、mergeBaseline 语义可复用）
- [x] 规格：`requirements.md` / `design.md`
- [x] 原型源码：`src/data/flows/spell/fireball.flow.json`
- [x] 构建期：`scripts/build-flow-seed.ts` + `scripts/flow-seed-run.mjs`（esbuild 打包执行）
- [x] 构建产物：`public/flows-seed.json`（1 条，v1，hash `c3639551f439cc2d`）+ `public/flows-seed-manifest.json`
- [x] 运行期：`src/data/flowSeed.ts`；`flowStore` 读取期合并 + `findPublishedBySpellId`；`App.tsx` 预热
- [x] 战斗内：`CombatSpellModal` 绑定解析 D1 优先、种子 `spellId` 回退
- [x] 门禁：`package.json` build 前置 `node scripts/flow-seed-run.mjs --check`
- [x] 探针：`scripts/probes/probe-flow-seed.cjs` 16/16；冒烟 `probe-out-of-combat-cast` 24/24、`probe-passive2` 45/45
- [x] tsc + build 验证（rebase 前后各一次）
- [x] 合并 main 并推送（`aeef321`）

## 已决策

- **源码布局**：`src/data/flows/spell/<spellId>.flow.json`，只写 `script`，不写 `nodes/edges`；构建期编译并补布局。
- **运行期不写缓存镜像**：种子单独存放，`flowStore` 读取期合并（本地镜像/D1 同 id 优先），写入路径不触碰种子。
- **自绑定**：种子流程以 `spellId` 字段绑定，`publishedVersion = manifest.version`，无需 `spell_flow_bindings`。
- **构建执行方式**：仓库无 TS 运行时，新增 `esbuild` devDependency，`flow-seed-run.mjs` 用 esbuild API 打包 `build-flow-seed.ts` 后动态 import。
- **产物门禁**：build 时 `--check` 只校验不写；源码改动后必须 `npm run flow-seed` 重新生成并提交产物。
- **原型范围**：只铺 `fireball`；铺量在端到端验证后另行推进。

## 已知限制（本期接受）

- 编辑器 `getAll()` 会显示种子流程，且无只读门禁；编辑后发布写 D1 覆盖（同 id 本地优先），删除种子会在下次读取时重现（暂无墓碑）。
- 种子变更依赖手动 `npm run flow-seed`；忘记重生成会在 build 阶段报错提示。

## 验证命令

```bash
npx tsc -p tsconfig.app.json --noEmit
npm run flow-seed
npm run validate-flow-seed
npm run build

# 冷启动 dev（改源码后必须重启，避免 HMR 模块双实例）
npm run dev -- --port 5174 --strictPort

NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-flow-seed.cjs
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-out-of-combat-cast.cjs
```

## 下一步

1. tsc + build 通过后跑 `probe-flow-seed` 与两条冒烟探针。
2. 功能分支合并 main（`--no-ff`）、push、删本地分支。
3. 铺量：按批次补 `src/data/flows/spell/*.flow.json`，每批跑 `npm run flow-seed` + 探针。
4. 后续可选项：种子流程编辑器只读徽标 / 删除墓碑 / 团组私有覆盖。
