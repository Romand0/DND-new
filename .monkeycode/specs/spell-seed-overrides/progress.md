# 进度：spell-seed-overrides（法术库种子 + D1 增量）

> 唯一状态源。需求与设计于 2026-11-30 起草，待用户确认 3 个开放问题后开工。
> 文档：`requirements.md`（6 条需求 + Out of Scope）/ `design.md`（双层合并 + 墓碑 + 版本失效 + 一次性核对）。

## 阶段状态

- [x] 现状核实：`public/spells-fallback.json` 已是仓库内 360 条种子，当前作 D1 空库托底
- [x] 需求草案 `requirements.md`
- [x] 设计草案 `design.md`
- [x] 开放问题确认
- [ ] P0：种子合并 + 覆盖 + 墓碑 + 版本失效（客户端 `spellStore` + 服务端写路径）
- [ ] P0.5：一次性核对脚本 `scripts/reconcile-spell-deltas.mjs`（含缺失 id 补墓碑）
- [ ] P1：种子清单与探针断言

## 已决策

1. **双层结构**：仓库内种子（Git 审计）+ D1 只存差异，客户端按 id 合并。
2. **不新增迁移**：墓碑/覆盖标记复用 `spells.data` JSON（`deletedAt` / `override`），避免改表结构。
3. **删除语义**：出版物删除转墓碑（`data.deletedAt`），团组私有条目物理删除。
4. **版本失效**：`public/spells-seed-manifest.json` 提供 `version + hash`，缓存键 `DND-spells-seed-version` 比对。
5. **缓存分键**：原样种子存 `DND-spells-seed`，合并视图存 `DND-spells`。
6. **id 稳定**：沿用 `rawId.toLowerCase().replace(/_/g,'-')`，保证旧引用与 `getSpellMechanics` 不受影响。
7. **团组私有覆盖种子**：本期不做（需复合主键，单列后续）。

## 已定位的现有缺陷

- `spellStore.fetchAll` 只要 D1 返回非空数组就整体替换缓存；用户从托底状态改一条会 `createSpell` 落库，导致其余 359 条从视图消失。双层合并可根治。

## 开放问题（已确认 2026-11-30）

1. **既有 D1 全量快照**：执行一次性核对脚本。一致行物理删除，差异行标记 `override`。
2. **历史删除的出版物**：升级时把「当前 D1 缺失的种子 id」一次性写成墓碑，保持原删除意图。
3. **团组私有覆盖**：本期不做。出版物仅管理员可改，团组只能新增自定义条目；复合主键另立需求。

## 核对脚本补充契约（P0.5）

`scripts/reconcile-spell-deltas.mjs` 在处理重复行之外，追加一步墓碑补偿：

- 输入：种子 id 全集 `S` + 当前 D1 出版物行 id 集 `D`。
- `S − D` 的 id 视为「升级前已被删除」→ 写入墓碑 `{id,name,deletedAt:now}`。
- 与 `duplicatesRemoved` / `overridesMarked` 一并输出 `tombstonesBackfilled`。
- 支持 `--dry-run`（默认）与 `--apply`；`--apply` 前生成 JSON 备份。

## 验证命令

```bash
npx tsc -p tsconfig.app.json --noEmit
npm run build
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-out-of-combat-cast.cjs
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-passive2.cjs
```

## 分支

- 文档分支：`docs/spell-seed-overrides`
