# 法术库种子数据源技术设计

Feature Name: spell-seed-overrides
Updated: 2026-11-30

## Description

把法术库基础数据改为「仓库内种子 + D1 增量」双层结构：

- **种子层**：`public/spells-fallback.json`（360 条，随构建发布），配 `public/spells-seed-manifest.json`（版本 + 内容哈希）。种子随 Git 审计、随部署更新。
- **增量层**：D1 `spells` 表只存三类相对种子的差异——覆盖（`data.override=true`，id 同种子）、墓碑（`data.deletedAt`，id 同种子）、自定义（新 id）。
- **合并**：客户端 `fetchAll` 拉取种子与当前作用域 D1 增量，按 id 合并、过滤墓碑、应用既有规则书/团组过滤，得到唯一视图。

本设计不新增数据库迁移：墓碑与覆盖标记复用现有 `spells.data` JSON 列，避免改动 `0001_init.sql` 的表结构。

> **实现修订（2026-11-30）**：实现阶段发现图鉴三库已统一使用 `src/data/libraryMerge.ts` 的 `mergeBaseline` + `seedId`/`deleted` 覆盖行模式。法术改为直接复用该模式，**替代**下文初稿中的「`data.override` / `data.deletedAt` 全局覆盖 + 一次性核对脚本」。实际口径以 `progress.md` 的「已决策（实现口径）」为准：覆盖行为 `ovl-<campaignId>-<seedId>` 团组私有行，墓碑行为 `del-<campaignId>-<seedId>`，无需服务端改动与迁移脚本。

## Architecture

```mermaid
flowchart TB
  subgraph Repo["仓库 / 构建"]
    S1["public/spells-fallback.json (360)"]
    S2["public/spells-seed-manifest.json (version+hash)"]
    GEN["scripts/export-spells-import.mjs"]
    GEN --> S1
    GEN --> S2
  end
  subgraph Client["浏览器 spellStore"]
    F["fetchAll()"]
    SD["loadSeed()"]
    DD["fetchAllSpells() /api/spells"]
    MERGE["mergeSeedAndDeltas()"]
    CACHE["localStorage DND-spells"]
    F --> SD
    F --> DD
    SD --> MERGE
    DD --> MERGE
    MERGE --> CACHE
  end
  subgraph Server["Cloudflare Pages Functions"]
    GET["GET /api/spells (scope 过滤)"]
    PUT["PUT /api/spells/:id (标记 override)"]
    DEL["DELETE /api/spells/:id (出版物转墓碑)"]
  end
  DD --> GET
  S1 -.同源静态.-> SD
  S2 -.同源静态.-> SD
  GET --> DB[("D1 spells")]
  PUT --> DB
  DEL --> DB
```

## Components and Interfaces

### 种子生成 `scripts/export-spells-import.mjs`

在现有输出基础上追加清单文件。`id` 规则沿用 `rawId.toLowerCase().replace(/_/g, '-')`（第 85 行），保证跨次生成稳定。

```ts
type SeedManifest = {
  version: number;      // 每次种子内容变更 +1，或使用生成日期
  hash: string;         // sha256(JSON.stringify(spells))，用于兜底比对
  count: number;
  generatedAt: string;  // ISO 时间
};
```

### 客户端 `src/data/spellStore.ts`

现有权威链（`fetchAll` 第 97 行）从「D1 > localStorage > fallback > builtin」改为「seed 与 D1 增量合并 > localStorage > builtin」。

```ts
type MergeInput = {
  seed: Spell[];
  deltas: Spell[];      // 当前 scope 的 D1 行（含覆盖/墓碑/自定义）
};

function mergeSeedAndDeltas({ seed, deltas }: MergeInput): Spell[] {
  const byId = new Map(seed.map((s) => [s.id, s]));
  const custom: Spell[] = [];
  for (const d of deltas) {
    if ((d as any).deletedAt) { byId.delete(d.id); continue; }
    if (byId.has(d.id)) { byId.set(d.id, d); continue; }  // 覆盖
    if ((d as any).override) continue;                     // 孤儿覆盖（种子已移除）忽略
    custom.push(d);                                        // 自定义
  }
  return [...byId.values(), ...custom];
}
```

种子加载与版本失效：

```ts
const SEED_VERSION_KEY = 'DND-spells-seed-version';

async function loadSeed(): Promise<Spell[]> {
  const manifest: SeedManifest = await fetch('/spells-seed-manifest.json').then(r => r.json());
  const cachedVersion = localStorage.getItem(SEED_VERSION_KEY);
  const tag = `${manifest.version}:${manifest.hash}`;
  const seedCache = readSeedCache();            // 独立键 DND-spells-seed，避免与合并缓存混用
  if (cachedVersion === tag && seedCache) return seedCache;
  const seed = await fetch('/spells-fallback.json').then(r => r.json());
  writeSeedCache(seed);
  localStorage.setItem(SEED_VERSION_KEY, tag);
  return seed;
}
```

缓存分两键：`DND-spells-seed`（原样种子）、`DND-spells`（合并视图，供离线展示）。合并视图不写回种子缓存。

### 服务端写路径

- `PUT /api/spells/:id`：若目标行 `campaign_id IS NULL` 且该 id 属于种子，写入时在 `data` 上强制 `override=true`；团组私有行保持原样。
- `DELETE /api/spells/:id`：
  - `campaign_id IS NULL`（出版物）→ 不物理删除，改为 `UPDATE data = {id,name,deletedAt:<now>}`，保留 `name` 与索引列。
  - `campaign_id = <cid>`（团组私有）→ 物理删除。
- `POST /api/spells`：新建自定义沿用现有 `resolveNewEntryCampaignId`（`functions/_utils.ts` 第 342 行），`override` 缺省 false。
- `GET /api/spells`：沿用 `libraryFilterClause`（`functions/_utils.ts` 第 299 行）的 scope 过滤；墓碑行 `campaign_id IS NULL` 会命中公开分支，客户端负责过滤，服务端无需特判。

## Data Models

### 种子文件

`public/spells-fallback.json` 保持现有裸数组形态，兼容 `probe-passive2.cjs`（第 243 行）与既有 fallback 逻辑。新增 `public/spells-seed-manifest.json` 承载版本元信息，避免改动数组结构。

### D1 行形态（复用现有表）

| 类型 | id | campaign_id | data 关键字段 | 读时处理 |
|---|---|---|---|---|
| 覆盖 | 同种子 id | null（出版物）或 cid（限团组，见 Out of Scope） | 完整 Spell + `override:true` | 替换种子 |
| 墓碑 | 同种子 id | null | `{id,name,deletedAt}` | 删除种子 |
| 自定义 | 随机 UUID | cid 或 null | 完整 Spell | 追加 |
| 旧快照 | 同种子 id | null | 完整 Spell，无 override 标记 | 与种子比对后清理或标记 |

## Correctness Properties

1. **幂等合并**：`merge(seed, deltas)` 对相同输入恒定产出相同顺序结果（种子顺序 + 自定义按 `createdAt`）。
2. **去重**：合并视图内 id 唯一。
3. **墓碑优先**：id 同时存在种子与墓碑时，结果不含该 id。
4. **覆盖优先**：id 同时存在种子、覆盖、自定义时，覆盖胜出。
5. **作用域隔离**：`campaignId` 非空的增量仅对该团组可见，其他团组仍见种子。
6. **无复活**：删除过的种子条目在刷新、换端、清缓存后仍不出现。
7. **降级不空库**：任一数据源失败时，优先返回非空的上一版合并视图。

## Migration and Reconciliation

既有部署的 D1 可能已全量导入 360 条出版物记录，会与种子重复或以旧快照遮蔽新种子。一次性核对流程：

1. 新增脚本 `scripts/reconcile-spell-deltas.mjs`，逐条比对 D1 出版物行与同 id 种子：
   - 规范化后内容一致 → 物理删除该行（视为重复导入）。
   - 内容不同 → `UPDATE data.override = true`（视为管理员编辑）。
2. 墓碑补偿：对 `种子 id − D1 出版物 id` 的差集写入墓碑 `{id,name,deletedAt:now}`，保持升级前的删除意图。
3. 输出报告：`duplicatesRemoved`、`overridesMarked`、`tombstonesBackfilled`、`orphans`（种子中已无该 id 的出版物行，保留为自定义）。
4. 脚本支持 `--dry-run`（默认只报告）与 `--apply`（写入前生成 D1 JSON 备份）。

核对只在升级时执行一次，之后新写入路径已保证增量语义。

## Error Handling

| 场景 | 处理 |
|---|---|
| 清单文件 404 | 跳过版本比对，直接拉种子数组；失败则用种子缓存 |
| 种子数组 404 或非法 | 用 `DND-spells-seed` 缓存；无缓存用 `src/data/spells.json` |
| D1 GET 失败 | 用 `DND-spells` 合并视图缓存（离线可读） |
| D1 GET 返回空 | 以种子 + 空增量合并 |
| 写 D1 失败 | 本地合并视图照常更新，记录 console 错误，下次 `fetchAll` 重试 |
| 覆盖孤儿（种子已移除） | 忽略，不进入视图 |

## Test Strategy

- 单元（`/tmp` esbuild 打包直跑）：`mergeSeedAndDeltas` 覆盖种子/覆盖/墓碑/自定义/孤儿/去重/顺序。
- 数据级探针：扩展 `probe-passive2.cjs` 断言 `/spells-seed-manifest.json` 存在且 hash 与种子一致；断言合并后条数 = 种子 − 墓碑 + 自定义。
- 回归：`probe-out-of-combat-cast.cjs`（依赖 `getSpellMechanics(spellId)`，id 稳定）保持 24/24。
- 手工验收：删除一条种子法术 → 刷新/换端/清 localStorage 后仍不出现；恢复后重新出现。
- 降级：断网后仍能展示上一版合并视图。

## References

[^1]: (Filename#L49) - spellStore fallback 加载与 `fallbackTried` 会话标记
[^2]: (Filename#L97) - spellStore `fetchAll` 当前权威链
[^3]: (Filename#L115) - spellStore `saveItem` 本地先行 + 回写 D1
[^4]: (Filename#L299) - `libraryFilterClause` 团组/规则书作用域 SQL
[^5]: (Filename#L342) - `resolveNewEntryCampaignId` 新建条目归属判定
[^6]: (Filename#L85) - 种子 id 生成规则
[^7]: (Filename#L217) - 种子与 fallback 写盘位置
