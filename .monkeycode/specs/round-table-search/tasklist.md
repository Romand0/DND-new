# 任务清单：圆桌全站搜索

Feature Name: round-table-search
Updated: 2026-11-30
来源：`.monkeycode/specs/round-table-search/requirements.md` / `design.md`
优先级：阶段一 P2（M-R3 后半），阶段二 P5（M-R6）。当前只完成规划，不排期。

## 执行原则

- 每个阶段结束时运行 `npx tsc -p tsconfig.app.json --noEmit && npm run build`，构建必须通过。
- 允许先交付阶段一，阶段二独立分支，不阻塞其他功能。
- 探针以数据级断言优先，UI 交互链只做最小验收。
- 不修改现有各库页面的独立搜索行为，除非明确需要复用归一化工具。

## 阶段 0：确认与准备

- [ ] T0.1 确认怪物图鉴可见口径：阶段一按 DM 门控，还是跟随当前 `/monsters` 公开策略。
- [ ] T0.2 确认阶段二是否继续做；若做，先在 D1 验证 FTS5 与 `trigram` 分词器可用。
- [ ] T0.3 确认角色选项的跳转体验：查询参数展开，还是新增独立详情路由。
- [ ] T0.4 建立功能分支 `feature/round-table-search`，从最新 main 切出。
- [ ] T0.5 记录基线：`sh scripts/probes/run.sh` 全绿；记录当前圆桌页截图供回归对照。

验收：决策写入 `progress.md`；基线可复现。

## 阶段 1：搜索内核

- [ ] T1.1 新建 `src/lib/search/types.ts`，定义 `SearchRole`、`SearchField`、`SearchDoc`、`SearchHit`、`SearchProvider`、`SearchContext`。
- [ ] T1.2 新建 `src/lib/search/engine.ts`：
  - `normalizeText`：NFKC、大小写、全角转半角、空白折叠。
  - `tokenize`：CJK 连续段、拉丁词元、去重、长度限制。
  - `buildIndex`：预计算归一化标题与字段文本。
  - `searchIndex`：AND 语义、字段权重、稳定排序、阈值。
  - `buildSnippet`：定位、切片、前后省略、边界安全。
- [ ] T1.3 为引擎编写单元测试（若项目暂无测试框架，先写可执行的 `scripts/probes/probe-search-engine.cjs`，用 Node 直接 import 编译产物或使用 `tsx`）。
- [ ] T1.4 覆盖用例：全角「＋１」、大小写、CJK 子串、多词 AND、标题精确优先、英文名前缀、描述弱命中过滤、平局稳定、代理对摘要。

验收：引擎探针全绿；2000 条合成文档查询 P95 < 50 毫秒；索引构建 < 2 秒。

## 阶段 2：Provider 与缓存

- [ ] T2.1 新建 `src/lib/search/registry.ts`：注册、按角色过滤、缓存、TTL、并发去重、失败隔离、`invalidateSearchProvider`。
- [ ] T2.2 新建 `equipmentProvider.ts`：映射 `name`、`nameEn`、`category`、`subtype`、`rarity`、`properties`、`tags`、`description`；路由 `/equipment/:id`。
- [ ] T2.3 新建 `spellProvider.ts`：映射 `name`、`level`、`school`、`classes`、`materialInfo`、`description`、`heightenedEffect`；路由 `/spells/:id`。
- [ ] T2.4 新建 `optionProvider.ts`：映射 `name`、`nameEn`、`category`、`parentName`、`description`、`traits`；路由 `/options?category=...&highlight=...`。
- [ ] T2.5 新建 `npcProvider.ts`：仅 `dm` 角色；映射 `name`、`templateId`、`cr`、`type`、`creatureSize`、`description`、`features`、`attacks`；路由 `/monsters/:id`。
- [ ] T2.6 订阅 `equipmentStore`、`spellStore`、`optionStore`、`npcTemplateStore`，变更时失效对应 provider 缓存；账号或团组变化时清空全部缓存。
- [ ] T2.7 每个 provider 处理空字段、重复 id、超长描述；开发环境对丢弃文档输出警告。

验收：provider 契约探针通过；guest/player/dm 三种角色的 provider 集合正确；单 provider 失败不影响其他分组。

## 阶段 3：搜索 Hook 与 UI

- [ ] T3.1 新建 `src/hooks/useGlobalSearch.ts`：查询状态、120 毫秒防抖、IME 组合守卫、`useDeferredValue`、结果分组、加载/错误/重试、最近搜索。
- [ ] T3.2 新建 `src/components/search/SearchSnippet.tsx`：三段式安全高亮，不使用 `dangerouslySetInnerHTML`。
- [ ] T3.3 新建 `src/components/search/SearchResults.tsx`：分组、命中数、每组分页/展开、空状态、失败分组提示、总错误重试。
- [ ] T3.4 新建 `src/components/search/GlobalSearch.tsx`：入口按钮、弹层/移动端抽屉、快捷键 `/` 与 `Ctrl/Cmd+K`、焦点管理、Escape 关闭、ARIA combobox/listbox、方向键与 Enter。
- [ ] T3.5 键盘快捷键需排除输入框、文本域、`contentEditable` 与已有弹窗场景。
- [ ] T3.6 最近搜索写入 `localStorage` 键 `dnd.search.recent`，最多 8 条；登出时清空。

验收：手动验收桌面与移动端；键盘全流程可用；无 XSS 风险；输入法组合不触发中间查询。

## 阶段 4：页面集成

- [ ] T4.1 `RoundTable.tsx` 首屏挂载搜索入口，位置遵循三区布局（任务流 / 搜索 / 跳转）。
- [ ] T4.2 `PlayerRoundTable.tsx` 挂载同一组件，使用 `player` 角色上下文。
- [ ] T4.3 `OptionsPage.tsx` 读取 `category` 初始化页签，读取 `highlight` 展开对应条目并滚动高亮；目标不存在时降级提示。
- [ ] T4.4 确认跳转后返回搜索状态保留：查询词保留，结果层关闭。
- [ ] T4.5 处理团组切换与登出：清空索引、最近搜索、结果状态。

验收：四个来源的结果均能跳转正确页面；选项条目自动展开；切换账号后不显示上一账号的受限结果。

## 阶段 5：验收与探针

- [ ] T5.1 新建 `scripts/probes/probe-global-search.cjs`，以数据断言为主：
  - 命中 provider、id、顺序。
  - 「火球」命中法术；「精灵」命中选项；「+1 长剑」命中装备；DM 下「哥布林」命中怪物。
  - AND 语义与空查询。
  - provider 失败隔离。
- [ ] T5.2 手动验收：快捷键、输入法、方向键、Enter、Escape、移动端抽屉、选项高亮。
- [ ] T5.3 性能验收：2000 条合成数据下索引构建与查询指标达标；记录实际数字到 `progress.md`。
- [ ] T5.4 回归：`sh scripts/probes/run.sh` 全绿；`npm run build` 通过。

验收：探针与手动验收清单全部通过；构建门禁通过。

## 阶段 6：阶段二服务端检索（可选，P5）

- [ ] T6.1 在真实 D1 验证 FTS5 与 `trigram`；不可用则记录替代方案后再决定是否继续。
- [ ] T6.2 新增 `migrations/0020_search_index.sql`：`search_documents`、`search_fts`、同步触发器。
- [ ] T6.3 新增 `functions/api/_searchIndex.ts`：`toSearchDocument`、`upsertSearchDocument`、`deleteSearchDocument`。
- [ ] T6.4 在装备、法术、选项、模板的 POST/PUT/DELETE 与批量导入路径同步索引；失败不回滚业务数据，返回 `indexed` 数量。
- [ ] T6.5 新增 `functions/api/search/index.ts`：FTS5 查询、1 至 2 字符 LIKE 回退、权限裁剪、`limit` 截断、429 限流、`partial` 标记。
- [ ] T6.6 新增 `scripts/rebuild-search-index.mjs` 并执行一次全量回填。
- [ ] T6.7 前端新增 `searchLibrary` API 客户端与 `server` transport 开关；默认 `memory`，可回滚。
- [ ] T6.8 阶段一/阶段二一致性探针：同一 fixture 前 20 条来源与标题一致。
- [ ] T6.9 压测与限流验证：100 并发、每秒 20 请求，确认 P95 与 429 行为。

验收：服务端结果与阶段一前 20 条一致；权限探针证明玩家无法检索未授权团组内容；索引增量同步延迟小于 1 分钟。

## 阶段 7：文档与收尾

- [ ] T7.1 回写 `progress.md` 阶段状态、决策、指标与下一步。
- [ ] T7.2 在 `docs/roadmap/round-table-hub.md` 与 `docs/roadmap/v0.9.md` 标注已开工/已交付状态。
- [ ] T7.3 若阶段二新增迁移，更新 `docs/README.md` 或数据库说明中的迁移编号。
- [ ] T7.4 合并功能分支：build 门禁 → `--no-ff` 合 main → main 门禁 → push → 删除本地分支。

## 依赖关系

```mermaid
graph LR
  A["阶段 0 确认"] --> B["阶段 1 内核"]
  B --> C["阶段 2 Provider"]
  C --> D["阶段 3 Hook + UI"]
  D --> E["阶段 4 页面集成"]
  E --> F["阶段 5 验收"]
  B --> G["阶段 6 阶段二（可选）"]
  F --> H["阶段 7 文档收尾"]
  G --> H
```

## 风险检查点

- 阶段 1 结束时若查询 P95 超过 50 毫秒，先优化索引结构，再进入 UI。
- 阶段 3 结束时若移动端交互阻塞，先降级为全屏结果页，不阻塞阶段 4。
- 阶段 6 开工前必须完成 FTS5 可用性验证，否则不写迁移。
- 任何阶段发现权限口径无法统一，停止阶段 6，先解决 `/monsters` 公开策略。
