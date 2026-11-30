# 进度：spell-seed-overrides（法术库种子 + D1 增量）

> 唯一状态源。需求与设计于 2026-11-30 起草，待用户确认 3 个开放问题后开工。
> 文档：`requirements.md`（6 条需求 + Out of Scope）/ `design.md`（双层合并 + 墓碑 + 版本失效 + 一次性核对）。

## 阶段状态

- [x] 现状核实：`public/spells-fallback.json` 已是仓库内 360 条种子，当前作 D1 空库托底
- [x] 需求草案 `requirements.md`
- [x] 设计草案 `design.md`
- [x] 开放问题确认
- [x] P0：种子合并 + 覆盖 + 墓碑 + 版本失效
- [x] P0.5：复用既有 `mergeBaseline` 后无需一次性核对脚本
- [x] P1：种子清单 `spells-seed-manifest.json` + 新探针 `probe-spell-seed.cjs`

## 已决策（实现口径，2026-11-30 修订）

> 实现时发现图鉴三库（装备/怪物/角色选项）已统一采用 `src/data/libraryMerge.ts` 的 `mergeBaseline` + `seedId`/`deleted` 覆盖行模式。法术直接复用同一模式，替代初稿的「data.override / data.deletedAt + 全局覆盖 + 核对脚本」。

1. **双层结构**：`public/seed/玩家手册2014/法术/<环阶>.json` 为唯一事实源（Git 审计，索引 `public/seed/索引.json` 登记 `spells`），D1 只存覆盖/墓碑/自建行；旧 `public/spells-fallback.json` 仅作历史快照保留。
2. **复用合并层**：`mergeBaseline(种子, 云端)` —— 覆盖行（`seedId`）赢、墓碑（`deleted`）剔除、自建行并入、无 `seedId` 的旧快照命中种子时种子赢。
3. **覆盖行**：编辑种子 → 派生 `ovl-<campaignId>-<seedId>`，`campaignId` 为当前团组（团组私有覆盖，天然支持）。
4. **墓碑行**：删除种子 → 派生 `del-<campaignId>-<seedId>`，`deleted:true`。
5. **自建行**：新法术按随机 UUID + `campaignId` 存 D1。
6. **种子加载**：`src/data/spellSeed.ts` 委托 `seedLoader` 读索引 `spells` 分片，索引版本作幂等键；缓存 `seed:spells:data` / `seed:spells:version` / `seed:spells:source`。
7. **无需服务端改动**：覆盖/墓碑是普通团组私有行，走既有 `POST/PUT/DELETE /api/spells`。
8. **无需核对脚本**：`mergeBaseline` 对「无 seedId + id 命中种子」的旧快照直接以种子为准，359 条丢失缺陷自动根治。
9. **id 稳定**：种子 id 沿用 `rawId.toLowerCase().replace(/_/g,'-')`，`getSpellMechanics` 与角色引用不受影响。

## 已定位并修复的缺陷

- 旧 `spellStore.fetchAll` 只要 D1 非空就整体替换缓存；用户从托底改一条落库后其余 359 条消失。现为种子∪增量合并，已消除。

## 开放问题结论

1. **旧快照**：不清理，合并层以种子为准（旧快照被忽略）。
2. **历史删除**：沿用升级后首次删除才写墓碑；升级前无墓碑的条目会复活，接受（旧快照被忽略后无更优信息）。
3. **团组私有覆盖**：由覆盖行天然支持（`ovl-<cid>-<seedId>`），无需复合主键。

## 分片化迁移记录（2026-11-30）

- 新增 `scripts/build-spell-seed.mjs`：首次 `--from public/spells-fallback.json` 按环阶生成 10 个分片；迁移后分片为源，默认重跑只校验分片并刷新索引；`--check` 挂 build 门禁。
- `public/seed/索引.json`：新增 `kinds.spells`（360 条 / 10 分片），版本 `2026-11-30.1`。
- `src/data/seedLoader.ts`：`SeedKind` 增加 `spells`。
- `src/data/spellSeed.ts`：改为 `seedLoader` 委托，保留 `loadSpellSeed/getCachedSpellSeed/subscribeSpellSeed/warmSpellSeed` 对外签名。
- `scripts/lib/seedQuery.cjs`：法术查询/校验改为读分片，`npm run seed -- spell` 可见 360 条。
- `npm run spell-seed` / `npm run validate-spell-seed`；build 前置 `build-spell-seed.mjs --check`。

## P0 实现记录（2026-11-30）

- 新增 `src/data/spellSeed.ts`：单文件种子加载/版本幂等/订阅/预热。
- 重写 `src/data/spellStore.ts`：种子∪云端合并且 memo 化；`saveItem` 派生覆盖行；`deleteItem` 写墓碑；`updateById` 临时补丁不落库。
- `src/types/spell.ts`：新增 `seedId?` / `deleted?`。
- `src/App.tsx`：启动 `warmSpellSeed()`。
- `src/pages/SpellList.tsx`：保存/删除改走 `spellStore.saveItem/deleteItem`（不再直连 CRUD API）。
- `scripts/export-spells-import.mjs`：生成 `public/spells-seed-manifest.json`（version+hash，内容不变不 bump）。
- 新增 `scripts/probes/probe-spell-seed.cjs`：9 项断言。

## 已知限制

- 「数据管理 → 法术导入」批量端点写入的是无 `seedId` 的出版物行，会被合并层当旧快照忽略；该端点注释已标为预留、当前无前端调用，暂不调整。
- 编辑纯种子条目对所有管理员都落到当前团组覆盖行；修改全局种子需走 GitHub（与装备/选项一致）。

## 验证命令

```bash
npx tsc -p tsconfig.app.json --noEmit
npm run build
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-spell-seed.cjs
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-out-of-combat-cast.cjs
NODE_PATH=$(npm root -g) QUIET=1 node scripts/probes/probe-passive2.cjs
```

## 分支

- 文档分支：`docs/spell-seed-overrides`
