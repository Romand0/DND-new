# 技术设计：圆桌全站搜索

Feature Name: round-table-search
Updated: 2026-11-30
关联需求：`.monkeycode/specs/round-table-search/requirements.md`

## 1. 设计目标与边界

- 在圆桌页提供统一搜索，阶段一完全在浏览器内完成索引与检索。
- 以 provider 注册表隔离数据源，新增库不改搜索 UI 与排序引擎。
- 权限以服务端现有列表 API 的团组过滤为第一道边界；阶段二服务端检索承担最终裁剪。
- 阶段一与阶段二共用 `SearchHit` 契约，阶段二只替换数据获取层。
- 不改动现有各库页面的独立搜索行为，搜索组件作为新增入口。

不在本设计范围：

- 跨团组全局搜索。
- 角色卡、战斗记录、故事日志、聊天消息检索。
- 语义向量检索与拼音首字母检索（可作为后续 provider/索引扩展）。

## 2. 现状与约束

### 2.1 现有数据入口

| 数据源 | 前端方法 | 服务端 GET | 现有页面搜索 |
|---|---|---|---|
| 装备库 | `fetchAllEquipments` | `/api/equipments`，`libraryFilterClause` / `publicLibraryClause` | `EquipmentList.tsx` 本地过滤 |
| 法术库 | `fetchAllSpells` | `/api/spells`，同上 | `SpellList.tsx` 本地过滤 |
| 角色选项 | `fetchAllOptions` | `/api/options`，按 `source` 列过滤 | `OptionsPage.tsx` 分类浏览 |
| 怪物图鉴 | `fetchAllNpcTemplates` | `/api/templates`，同上 | `MonsterList.tsx` 本地过滤 |

服务端列表接口已经处理「出版物 + 本团组私有」的可见范围，因此阶段一直接复用这些接口，不另建数据通道。

### 2.2 路由现状

- 公共资料库路由：`/equipment`、`/equipment/:id`、`/spells`、`/spells/:id`、`/options`、`/monsters`、`/monsters/:id`，由 `LibraryShellGate` 包裹，访客可见出版物。
- 圆桌路由：DM `/table`（`RoundTable`），玩家 `/player/table`（`PlayerRoundTable`）。
- `OptionsPage` 没有独立详情路由，现有交互是分类页中的手风琴展开（`expandedId`）。

### 2.3 已知约束

- 现有列表 API 返回完整对象，装备、法术、选项、怪物合计在千条量级，阶段一可全量载入。
- 中文没有词边界，阶段一使用子串匹配；拉丁文使用词元与前缀匹配。
- `npc_templates` 的公开接口当前对所有访客返回出版物条目，与 roadmap「怪物图鉴仅 DM」存在口径差，需在阶段二权限收口时决策。
- D1 支持 SQLite FTS5，但 trigram 分词器与 `bm25` 行为需在阶段二开工前用真实 D1 验证。

## 3. 总体架构

```mermaid
graph TD
  A["RoundTable / PlayerRoundTable"] --> B["GlobalSearch 组件"]
  B --> C["useGlobalSearch"]
  C --> D["SearchEngine"]
  C --> E["Provider Registry"]
  E --> F["equipmentProvider"]
  E --> G["spellProvider"]
  E --> H["optionProvider"]
  E --> I["npcProvider"]
  F --> J["fetchAllEquipments"]
  G --> K["fetchAllSpells"]
  H --> L["fetchAllOptions"]
  I --> M["fetchAllNpcTemplates"]
  D --> N["normalize + rank + snippet"]
  B --> O["SearchResults 分组列表"]
  O --> P["详情路由 / options 高亮参数"]
  Q["阶段二 /api/search"] -. "同 SearchHit 契约" .-> C
```

阶段一数据流：

```mermaid
sequenceDiagram
  participant U as User
  participant UI as GlobalSearch
  participant H as useGlobalSearch
  participant R as Provider Registry
  participant API as Library API
  participant E as SearchEngine
  U->>UI: 打开搜索或输入关键词
  UI->>H: setQuery(raw)
  H->>H: 120ms 防抖 + IME 组合守卫
  H->>R: ensureIndex(role, campaignKey)
  R->>API: 并行加载可见 provider
  API-->>R: 条目数组
  R->>E: buildIndex(docs)
  H->>E: search(query)
  E-->>H: SearchHit[]
  H-->>UI: 分组结果
```

## 4. 核心数据结构

```ts
export type SearchRole = 'guest' | 'player' | 'dm';

export type SearchProviderId = 'equipment' | 'spells' | 'options' | 'npc';

export interface SearchField {
  key: string;
  label: string;
  text: string;
  weight: number;
}

export interface SearchDoc {
  providerId: SearchProviderId;
  id: string;
  title: string;
  titleEn?: string;
  subtitle?: string;
  route: string;
  fields: SearchField[];
  meta?: Record<string, string | number | undefined>;
  updatedAt?: number;
}

export interface SearchHit {
  doc: SearchDoc;
  score: number;
  snippet?: {
    fieldKey: string;
    label: string;
    before: string;
    match: string;
    after: string;
  };
  matchedFields: string[];
}

export interface SearchContext {
  role: SearchRole;
  campaignId?: string | null;
  signal?: AbortSignal;
}

export interface SearchProvider {
  id: SearchProviderId;
  label: string;
  roles: SearchRole[];
  load(ctx: SearchContext): Promise<SearchDoc[]>;
}
```

规范化后的文档在内部增加 `normalizedTitle`、`normalizedTitleEn`、`normalizedFields`，不进入对外类型。

## 5. Provider 注册与可见角色

| Provider | 角色 | 数据字段映射 | 跳转 |
|---|---|---|---|
| equipment | guest / player / dm | 标题 `name`，英文 `nameEn`，分类 `category` + `subtype`，稀有度 `rarity`，属性 `properties`，标签 `tags`，描述 `description` | `/equipment/:id` |
| spells | guest / player / dm | 标题 `name`，环级 `level`，学派 `school`，职业 `classes`，材料 `materialInfo`，描述 `description`，升阶 `heightenedEffect` | `/spells/:id` |
| options | guest / player / dm | 标题 `name`，英文 `nameEn`，分类 `category`，父项 `parentName`，描述 `description`，特质 `traits[].name/text/nameEn` | `/options?category=:category&highlight=:id` |
| npc | dm | 标题 `name`，模板 ID `templateId`，CR `cr`，类型 `type` / `creatureSize`，描述 `description`，特性 `features`，攻击 `attacks[].name` | `/monsters/:id` |

注册方式：

```ts
const registry = createProviderRegistry([
  equipmentProvider,
  spellProvider,
  optionProvider,
  npcProvider,
]);
```

`npcProvider.roles = ['dm']` 是产品口径。当前 `/api/templates` 对访客也返回出版物，阶段一属于前端范围限制，不是安全边界；阶段二必须由服务端按角色裁剪，或明确调整 `/monsters` 的公开策略。

空值与脏数据处理：

- 标题为空或 id 为空：丢弃文档，开发环境 `console.warn`。
- 描述超长：索引保留前 4000 字符，避免单条正文挤占内存。
- 重复 id：同 provider 内保留 `updatedAt` 较新者。
- 布尔值/数字字段统一转字符串后参与匹配。

## 6. 查询归一化与分词

```ts
function normalizeText(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\uFF01-\uFF5E]/g, ch =>
      String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\s+/g, ' ')
    .trim();
}
```

分词规则：

1. 归一化后按空白切分。
2. 对每个片段，把连续的 CJK 字符（含日文假名、韩文）视为一个不可再分的词元。
3. 拉丁片段按空白与常见分隔符切成词元，保留撇号与连字符内部字符。
4. 去重词元，保持首次出现顺序。
5. 单个词元长度上限 100 字符，查询总长度上限 200 字符。

匹配规则：

- CJK 词元：`field.includes(token)`。
- 拉丁词元：先做整词/词首匹配，再回退 `field.includes(token)`。
- 多词元：所有词元必须在文档任一字段中命中（AND）。
- 空查询：不检索，直接返回空结果。

## 7. 打分与排序

字段基础分：

| 命中方式 | 分数 |
|---|---|
| 标题完全等于词元 | 100 |
| 标题以词元开头 | 80 |
| 标题包含词元 | 60 |
| 英文名完全等于词元 | 55 |
| 英文名以词元开头 | 45 |
| 英文名包含词元 | 35 |
| 分类/学派/类型/标签命中 | 25 |
| 描述/特性/攻击命中 | 10 |

文档分数：

```text
docScore = sum(tokenBestFieldScore)
         + titleAllTokensBonus(20 if 所有词元都在标题)
         + titleCoverageBonus(每个命中标题的词元 +5)
         - min(titleLength, 40) * 0.05
```

约束：

- 同一词元在同一字段只计一次最高分。
- 描述命中最多计 3 次不同词元的分数，避免长文本刷分。
- 平局排序：`score` 降序，`providerId` 按注册顺序，`title.length` 升序，`title.localeCompare` 升序。
- 排序必须稳定，便于阶段一与阶段二结果对比。

阈值：

- `score < 20` 不返回，过滤弱相关描述命中。
- 单 provider 最多返回 20 条候选，UI 每组展示 10 条，可展开更多。

## 8. 摘要片段

1. 选择文档中权重最高且命中查询词的字段，标题命中时不生成摘要。
2. 在字段归一化文本定位首个命中位置，以原文切片，前后各取 30 个字符。
3. 命中文本按原文长度截取，保证高亮不破坏字符。
4. 片段渲染为 `{ before, match, after }` 三段，由 React 渲染 `<mark>`，不使用 `dangerouslySetInnerHTML`。
5. 前后被截断时补省略号。
6. 同一文档多个词元命中不同位置时，只展示权重最高字段的首个命中。

## 9. 索引生命周期与缓存

```ts
interface ProviderCacheEntry {
  key: string;
  docs: SearchDoc[];
  fetchedAt: number;
  promise?: Promise<SearchDoc[]>;
  error?: Error;
}
```

- 缓存键：`role + campaignId + providerId`，切换账号或团组立即清空。
- TTL：5 分钟；`window` 重新获得焦点且超过 TTL 时后台刷新。
- 并发去重：同一 provider 同时只保留一个 `promise`。
- 失败隔离：`Promise.allSettled`，单 provider 失败只影响该分组。
- 失效来源：`equipmentStore`、`spellStore`、`optionStore`、`npcTemplateStore` 的 `subscribe` 回调触发 `invalidateSearchProvider(id)`；同步按钮、导入接口、种子刷新后同样调用。
- 存储位置：模块级内存，不写 localStorage/IndexedDB，避免受限条目跨会话残留。
- 最近搜索：仅保存查询词到 `localStorage` 键 `dnd.search.recent`，最多 8 条，不保存结果。

索引构建：

```ts
function buildIndex(docs: SearchDoc[]): IndexedDoc[] {
  return docs.map(doc => ({
    ...doc,
    normalizedTitle: normalizeText(doc.title),
    normalizedTitleEn: normalizeText(doc.titleEn ?? ''),
    normalizedFields: doc.fields.map(field => ({
      ...field,
      normalizedText: normalizeText(field.text),
    })),
  }));
}
```

内存预算：1000 条文档、平均正文 2000 字符时，归一化文本约 2 MB，加上字段副本控制在 20 MB 内。超过 2000 条时记录警告，为阶段二迁移提供依据。

## 10. UI 设计

### 10.1 组件拆分

- `src/components/search/GlobalSearch.tsx`：入口按钮、弹层、键盘与焦点管理。
- `src/components/search/SearchResults.tsx`：分组、结果行、摘要高亮、加载/错误/空状态。
- `src/components/search/SearchSnippet.tsx`：安全高亮渲染。
- `src/hooks/useGlobalSearch.ts`：防抖、IME、provider 编排、结果状态。
- `src/lib/search/engine.ts`：归一化、分词、打分、摘要。
- `src/lib/search/providers/*.ts`：四个 provider。
- `src/lib/search/registry.ts`：注册表与缓存。

### 10.2 交互

- 圆桌页头部放置搜索按钮，展示快捷键提示 `Ctrl K`。
- 点击按钮或快捷键打开居中弹层；移动端使用全屏抽屉。
- 输入框使用 `role="combobox"`、`aria-expanded`、`aria-controls`、`aria-activedescendant`。
- 结果列表使用 `role="listbox"`，结果行使用 `role="option"`。
- 分组标题显示库名与命中数；加载中显示骨架行。
- 单 provider 失败时分组标题旁显示「该来源暂不可用」，并提供重试。
- 全部失败时显示统一错误与重试按钮。
- 键盘：上下移动、Enter 跳转、Escape 关闭、Tab 离开输入框后进入结果列表。
- IME：监听 `compositionstart` / `compositionend`，组合期间不触发查询。
- 防抖 120 毫秒，同时使用 `useDeferredValue` 保证输入流畅。
- 最近搜索点击后填入输入框并立即检索。
- 空状态展示「试试：火球术、+1 长剑、精灵」。

### 10.3 跳转与高亮

- 装备、法术、怪物：`navigate(route)` 后关闭弹层。
- 选项：`navigate('/options?category=' + encodeURIComponent(category) + '&highlight=' + id)`。
- `OptionsPage` 改造：
  - 读取 `category` 初始化分类页签。
  - 读取 `highlight`，将其设为 `expandedId`。
  - 使用 `scrollIntoView({ block: 'center' })` 滚动到目标卡片，并加 2 秒高亮描边。
  - 目标不存在时保留当前分类，不清空查询参数。

## 11. 阶段二：服务端检索

### 11.1 接口契约

```http
GET /api/search?q=fireball&limit=50
Authorization: Bearer <jwt>
```

响应：

```json
{
  "hits": [
    {
      "providerId": "spells",
      "id": "spell-fireball",
      "title": "火球术",
      "subtitle": "3 环 塑能",
      "route": "/spells/spell-fireball",
      "score": 98.2,
      "snippet": { "label": "描述", "before": "...", "match": "火焰", "after": "..." }
    }
  ],
  "partial": false
}
```

- `partial=true` 表示某个来源查询失败，前端展示其余结果。
- 结构复用阶段一 `SearchHit`，仅去掉前端内部字段。

### 11.2 D1 索引表

新增迁移 `migrations/0020_search_index.sql`：

```sql
CREATE TABLE IF NOT EXISTS search_documents (
  rowid INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  campaign_id TEXT,
  source TEXT,
  title TEXT NOT NULL,
  title_en TEXT,
  subtitle TEXT,
  body TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE(source_type, source_id)
);

CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
  title,
  title_en,
  subtitle,
  body,
  content='search_documents',
  content_rowid='rowid',
  tokenize='trigram'
);

CREATE TRIGGER IF NOT EXISTS search_documents_ai AFTER INSERT ON search_documents BEGIN
  INSERT INTO search_fts(rowid, title, title_en, subtitle, body)
  VALUES (new.rowid, new.title, new.title_en, new.subtitle, new.body);
END;

CREATE TRIGGER IF NOT EXISTS search_documents_ad AFTER DELETE ON search_documents BEGIN
  INSERT INTO search_fts(search_fts, rowid, title, title_en, subtitle, body)
  VALUES ('delete', old.rowid, old.title, old.title_en, old.subtitle, old.body);
END;

CREATE TRIGGER IF NOT EXISTS search_documents_au AFTER UPDATE ON search_documents BEGIN
  INSERT INTO search_fts(search_fts, rowid, title, title_en, subtitle, body)
  VALUES ('delete', old.rowid, old.title, old.title_en, old.subtitle, old.body);
  INSERT INTO search_fts(rowid, title, title_en, subtitle, body)
  VALUES (new.rowid, new.title, new.title_en, new.subtitle, new.body);
END;
```

说明：

- `trigram` 支持中文子串匹配，但要求查询长度至少 3 个字符；1 至 2 字符查询回退到 `search_documents` 的 `LIKE` 查询。
- 内容表与 FTS 表通过触发器同步；应用层只写 `search_documents`。
- 迁移前需在 D1 执行 `PRAGMA compile_options` 与最小 FTS5 建表验证，确认 `trigram` 可用。

### 11.3 索引写入

- 在 `/api/equipments`、`/api/spells`、`/api/options`、`/api/templates` 的 POST/PUT/DELETE 与批量导入路径中，写入业务表后同步 upsert/delete `search_documents`。
- 统一封装 `functions/api/_searchIndex.ts`：
  - `toSearchDocument(sourceType, item)`：按 provider 字段映射生成 title/subtitle/body。
  - `upsertSearchDocument(env, doc)`。
  - `deleteSearchDocument(env, sourceType, sourceId)`。
- 删除采用墓碑（现有 `deleted` 字段）时，同步删除索引行。
- 批量导入按批写入，单批 50 条，失败不回滚业务数据，记录错误并在响应中返回 `indexed` 数量。

### 11.4 查询与权限

```sql
SELECT d.source_type, d.source_id, d.campaign_id, d.title, d.subtitle,
       bm25(search_fts, 10.0, 8.0, 4.0, 1.0) AS rank
FROM search_fts
JOIN search_documents d ON d.rowid = search_fts.rowid
WHERE search_fts MATCH ?
  AND (? IS NULL OR d.campaign_id IS NULL OR d.campaign_id = ?)
ORDER BY rank ASC
LIMIT 200;
```

- 先取 200 条候选，再在应用层用 `canReadEntry` 与团组规则书集合做二次裁剪，最后按 `limit` 截断。
- 角色裁剪：
  - 访客：仅 `campaign_id IS NULL`。
  - 玩家：出版物 + 本团组私有，`source_type='npc'` 是否可见由产品决策决定。
  - DM：在玩家范围上增加本团组 DM 内容与怪物图鉴。
- 查询长度超过 100 字符时截断，不返回 400。
- 速率限制：按 `userId + IP` 固定窗口，单窗口 30 次；超限返回 429 与 `Retry-After`。阶段二开工前确认 D1 计数表或平台限流能力。

### 11.5 回填与一致性

- 新增 `scripts/rebuild-search-index.mjs`：分页读取四张业务表，重建 `search_documents`，每 100 条提交一次。
- 迁移后执行一次回填；后续由写入路径增量同步。
- 每个写入路径记录 `updated_at`，每日巡检对比业务表与索引表数量差异，差异超过 0 时告警。

### 11.6 阶段切换

- 前端 `searchTransport` 配置为 `memory` 或 `server`。
- `server` 模式下 `useGlobalSearch` 不预加载全量文档，直接请求 `/api/search`，保留 provider 标签用于分组。
- 阶段切换通过环境变量或站点设置控制，默认 `memory`，回滚无需改代码。

## 12. 错误处理

| 场景 | 处理 |
|---|---|
| 单个 provider 401/403 | 标记该来源不可用，提示重新登录，清空该 provider 缓存 |
| 单个 provider 网络失败 | 保留其他结果，分组显示重试；下一次查询自动重试 |
| 全部 provider 失败 | 统一错误状态与重试按钮 |
| 阶段二 429 | 展示「搜索过于频繁，请稍后再试」，保留上次结果 |
| 阶段二 5xx | 回退到阶段一内存索引（若已有缓存），否则展示错误 |
| 选项高亮目标不存在 | 保留分类页，顶部提示「条目已变更」 |
| 文档字段缺失 | 丢弃或降级，不阻塞整批索引 |

## 13. 安全与隐私

- 权限边界以服务端为准；阶段一前端角色门控只影响 UI。
- 不在 localStorage、URL 或日志中保存搜索结果与受限文档正文。
- 查询词不写入服务端日志；阶段二如需统计，只记录长度与来源数量，不记录原文。
- 摘要高亮使用 React 文本节点，避免 XSS。
- 结果跳转使用内部路由，禁止使用用户可控的绝对 URL。
- 切换账号、登出、切换团组时清空内存索引与最近搜索的可访问性状态。

## 14. 测试策略

### 14.1 单元测试

- `normalizeText`：全角、大小写、空白、NFKC、CJK。
- `tokenize`：中英混合、撇号、连字符、超长词元。
- 打分：标题精确、前缀、子串、英文名、分类、描述的权重顺序。
- AND 语义：缺一词元不命中。
- 平局稳定排序。
- 摘要切片：UTF-16 代理对、边界截断、HTML 特殊字符。
- 缓存：TTL、并发去重、失效、失败隔离。

### 14.2 Provider 契约测试

- 每个 provider 返回非空数组，必填字段齐全。
- 路由生成正确，选项路由带 `category` 与 `highlight`。
- 角色矩阵：guest 不含 npc，player 不含 npc，dm 含 npc。
- API 401/403 时 provider 抛错且不返回缓存数据。

### 14.3 E2E 探针

- 打开圆桌页，`Ctrl+K` 聚焦搜索框。
- 输入「火球」，法术分组出现「火球术」，点击跳转 `/spells/:id`。
- 输入「精灵」，选项分组出现种族条目，点击跳转并展开。
- 输入无意义字符串，出现空状态。
- 模拟单个 provider 失败，其他分组仍展示。
- 移动端视口打开全屏抽屉。

探针以数据断言为主：断言命中数组的 `providerId`、`id`、顺序；UI 交互链只做最小可用性检查。

### 14.4 性能与阶段二

- 生成 2000 条合成文档，测量索引构建与查询 P95。
- 阶段一性能门槛：索引构建 < 2 秒，查询 P95 < 50 毫秒。
- 阶段二用同一批 fixture 比较前 20 条来源与标题一致性。
- 压测 `/api/search`：100 并发、每秒 20 请求，确认 P95 与 429 行为。

## 15. 文件清单

新增：

- `src/components/search/GlobalSearch.tsx`
- `src/components/search/SearchResults.tsx`
- `src/components/search/SearchSnippet.tsx`
- `src/hooks/useGlobalSearch.ts`
- `src/lib/search/engine.ts`
- `src/lib/search/registry.ts`
- `src/lib/search/types.ts`
- `src/lib/search/providers/equipmentProvider.ts`
- `src/lib/search/providers/spellProvider.ts`
- `src/lib/search/providers/optionProvider.ts`
- `src/lib/search/providers/npcProvider.ts`
- `scripts/probes/probe-global-search.cjs`（阶段一验收）
- `migrations/0020_search_index.sql`（阶段二）
- `functions/api/search/index.ts`（阶段二）
- `functions/api/_searchIndex.ts`（阶段二）
- `scripts/rebuild-search-index.mjs`（阶段二）

修改：

- `src/pages/RoundTable.tsx`：挂载搜索入口。
- `src/pages/PlayerRoundTable.tsx`：挂载搜索入口。
- `src/pages/OptionsPage.tsx`：读取 `category` / `highlight`，展开与滚动高亮。
- `functions/api/equipments/index.ts`、`[id].ts`：写入后同步索引（阶段二）。
- `functions/api/spells/index.ts`、`[id].ts`：同上。
- `functions/api/options/index.ts`、`[id].ts`：同上。
- `functions/api/templates/index.ts`、`[id].ts`：同上。
- `src/lib/api.ts`：新增 `searchLibrary` 客户端（阶段二）。

## 16. 风险与待确认

1. **怪物图鉴公开口径**：当前 `/monsters` 与 `/api/templates` 对访客开放出版物，roadmap 又写「NPC 模板仅 DM」。阶段一按 DM 门控，阶段二需产品确认是收紧公开访问还是扩大搜索角色。
2. **FTS5 trigram 可用性**：D1 的 SQLite 版本与分词器行为需实测；不可用时改为 `unicode61` + 前端子串兜底，或独立搜索服务。
3. **角色选项详情**：`OptionsPage` 需要用查询参数实现展开与滚动，若后续新增选项详情路由，provider 只需改 `route`。
4. **缓存一致性**：本地 store 与云端列表可能短暂不一致；搜索以 API 为准，store 失效只作为刷新触发。
5. **索引体积**：若条目数超过 2000，阶段一内存与构建时间将逼近上限，应提前切阶段二。
6. **限流实现**：D1 计数表会增加写放大，需评估是否使用平台限流或仅在阶段二引入。
