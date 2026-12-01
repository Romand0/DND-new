# 进度：圆桌全站搜索

> 跨会话接力的唯一状态源。

## 目标

在 DM 圆桌 `/table` 与玩家圆桌 `/player/table` 提供统一搜索，聚合装备库、法术库、角色选项库与怪物图鉴，按权限返回结果并跳转对应条目。阶段一前端内存索引，阶段二 D1 FTS5，共用 provider 契约。

## 阶段状态

- [x] P0 现状调研：确认已有规划与各库数据入口
- [x] P1 需求文档：`.monkeycode/specs/round-table-search/requirements.md`
- [x] P2 技术设计：`.monkeycode/specs/round-table-search/design.md`
- [x] P3 任务拆解：`.monkeycode/specs/round-table-search/tasklist.md`
- [x] P4 核心引擎实现（引擎、分词、排序、摘要 + 引擎探针）
- [x] P5 Provider 与缓存（四类 provider、TTL、失效、并发去重）
- [x] P6 UI 与页面集成（GlobalSearch、结果分组、圆桌挂载、选项高亮）
- [ ] P7 阶段一验收（引擎探针已绿；手动验收未做）
- [ ] P8 阶段二服务端检索（未开工，可选）

当前：P4-P6 已实现并通过构建；引擎探针 18/18 通过。剩余人工键盘/移动端验收与可选全局探针。

## 已决策

- 复用现有列表 API（`/equipments`、`/spells`、`/options`、`/templates`），阶段一不新增数据通道。
- 阶段一按 provider 注册表接入四类数据源；新增库只加 provider，不改 UI 与排序引擎。
- 中文使用子串匹配，拉丁文使用词元与前缀匹配；多词元 AND 语义。
- 排序以标题精确、前缀、子串、英文名、分类、描述依次降权，稳定排序。
- 摘要使用 React 文本节点高亮，不使用 `dangerouslySetInnerHTML`。
- 索引仅保存在内存，不写持久化存储；最近搜索只保存查询词。
- 缓存 TTL 5 分钟，store 变更、账号切换、团组切换时失效。
- 阶段二新增 `0020_search_index.sql`，使用 FTS5 `trigram`；1 至 2 字符查询回退 LIKE。
- 阶段一/阶段二共用 `SearchHit` 契约，阶段二通过 transport 开关切换，可回滚。
- 怪物图鉴搜索仅 `dm` 角色可见；玩家端不展示怪物入口与怪物结果，`/monsters` 公开策略保持不变。
- 角色选项跳转使用 `/options?category=...&highlight=...`；亚种结果映射到种族页并随种族列表展示。
- 阶段二暂不开工，先完成阶段一人工验收与真实数据体量观察。

## 待确认

1. 阶段二是否实施：需先在真实 D1 验证 FTS5 与 `trigram` 可用性。
2. 限流实现：D1 计数表与平台限流能力需评估。
3. 怪物图鉴是否长期维持「搜索仅 DM、页面公开」的口径。

## 下一步

1. 完成手动验收：桌面/移动端、Ctrl/Cmd+K、`/`、方向键、Enter、Escape、输入法、选项高亮。
2. 补 `scripts/probes/probe-global-search.cjs` 的浏览器链路断言（当前环境无 Playwright）。
3. 观察真实条目体量；超过 2000 条时再启动阶段二。
4. 合并功能分支并更新 roadmap。

## 验证方式

- 类型与构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`
- 引擎探针：`node scripts/probes/probe-search-engine.cjs`（2000 条构建约 36-54ms，查询 P95 约 6.4ms）
- 全局探针（待建）：`QUIET=1 node scripts/probes/probe-global-search.cjs`
- 基线回归：`sh scripts/probes/run.sh`
- 性能：2000 条合成文档，索引构建 < 2 秒，查询 P95 < 50 毫秒

## 分支与提交

- 功能分支：`feature/round-table-search`
- 阶段二分支：`feature/round-table-search-server`（未创建）

## 相关文件

- 需求：`.monkeycode/specs/round-table-search/requirements.md`
- 设计：`.monkeycode/specs/round-table-search/design.md`
- 任务：`.monkeycode/specs/round-table-search/tasklist.md`
- 上游路线图：`docs/roadmap/round-table-hub.md`（第四节）、`docs/roadmap/v0.9.md`（M-R3/M-R6）
- 现有库页面：`src/pages/EquipmentList.tsx`、`SpellList.tsx`、`OptionsPage.tsx`、`MonsterList.tsx`
- 数据入口：`src/lib/api.ts`（`fetchAllEquipments`、`fetchAllSpells`、`fetchAllOptions`、`fetchAllNpcTemplates`）
