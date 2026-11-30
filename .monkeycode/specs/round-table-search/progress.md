# 进度：圆桌全站搜索

> 跨会话接力的唯一状态源。

## 目标

在 DM 圆桌 `/table` 与玩家圆桌 `/player/table` 提供统一搜索，聚合装备库、法术库、角色选项库与怪物图鉴，按权限返回结果并跳转对应条目。阶段一前端内存索引，阶段二 D1 FTS5，共用 provider 契约。

## 阶段状态

- [x] P0 现状调研：确认已有规划与各库数据入口
- [x] P1 需求文档：`.monkeycode/specs/round-table-search/requirements.md`
- [x] P2 技术设计：`.monkeycode/specs/round-table-search/design.md`
- [x] P3 任务拆解：`.monkeycode/specs/round-table-search/tasklist.md`
- [ ] P4 核心引擎实现（未开工）
- [ ] P5 Provider 与缓存（未开工）
- [ ] P6 UI 与页面集成（未开工）
- [ ] P7 阶段一验收（未开工）
- [ ] P8 阶段二服务端检索（未开工，可选）

当前：规划完成，代码未改动。优先级低于 v0.9 功能主线，待排期。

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

## 待确认

1. 怪物图鉴可见口径：当前 `/monsters` 与 `/api/templates` 对访客开放出版物，roadmap 写「NPC 模板仅 DM」。阶段一暂按 DM 门控，阶段二前必须确认是收紧公开访问还是扩大搜索角色。
2. 角色选项跳转：先用 `/options?category=...&highlight=...` 展开，还是新增独立详情路由。
3. 阶段二是否实施：需先在真实 D1 验证 FTS5 与 `trigram`。
4. 限流实现：D1 计数表与平台限流能力需评估。

## 下一步

1. 用户确认上述 4 个待确认项，尤其是怪物图鉴口径。
2. 排期后从最新 main 切 `feature/round-table-search`。
3. 按 `tasklist.md` 阶段 1 开始实现引擎与探针。
4. 每阶段结束回写本文件的状态与指标。

## 验证方式

- 类型与构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`
- 阶段一探针（待建）：`QUIET=1 node scripts/probes/probe-global-search.cjs`
- 基线回归：`sh scripts/probes/run.sh`
- 性能：2000 条合成文档，索引构建 < 2 秒，查询 P95 < 50 毫秒

## 分支与提交

- 规划文档提交：待创建分支后提交
- 功能分支：`feature/round-table-search`（未创建）
- 阶段二分支：`feature/round-table-search-server`（未创建）

## 相关文件

- 需求：`.monkeycode/specs/round-table-search/requirements.md`
- 设计：`.monkeycode/specs/round-table-search/design.md`
- 任务：`.monkeycode/specs/round-table-search/tasklist.md`
- 上游路线图：`docs/roadmap/round-table-hub.md`（第四节）、`docs/roadmap/v0.9.md`（M-R3/M-R6）
- 现有库页面：`src/pages/EquipmentList.tsx`、`SpellList.tsx`、`OptionsPage.tsx`、`MonsterList.tsx`
- 数据入口：`src/lib/api.ts`（`fetchAllEquipments`、`fetchAllSpells`、`fetchAllOptions`、`fetchAllNpcTemplates`）
