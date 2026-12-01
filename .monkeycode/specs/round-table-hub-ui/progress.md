# 进度：圆桌枢纽三区布局

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标

把 DM `/table` 与玩家 `/player/table` 从纵向信息流改为「搜索入口 + 跳转卡横条 + 环形桌面 + 任务流」枢纽页：常用入口可一键跳转，待办数量可扫读，桌面与任务流在宽屏双列呈现。

## 阶段状态

- [x] P1 基础组件：`CollapsibleSection` 受控折叠、`SearchEntry`、`JumpCard`
- [x] P2 DM 圆桌：标题角标、搜索入口、12 张跳转卡、双列布局、任务流分区与滚动定位
- [x] P3 玩家圆桌：标题角标、搜索入口、绑定角色卡、当前战斗卡、任务流分区与滚动定位
- [x] P4 构建验证：`npx tsc -p tsconfig.app.json --noEmit && npm run build` 通过
- [ ] P5 手动冒烟：桌面/移动、暗黑/亮色、快捷键、滚动定位、角标
- [x] P6 合并 main 并推送（27a29aa）

当前：已合并 main 并推送（27a29aa），待手动冒烟。

## 已决策

- 复用现有接口：`/table/bound-characters`、`/table/my-characters`、`/campaigns/:id/members`、`useCurrentSpectate`；不新增 API 或迁移。
- 跳转卡只做导航与页面内滚动定位，不承载业务动作。
- DM 发起面板默认折叠；跳转卡「发起检定」展开后 `setTimeout(0)` 再滚动，避免折叠动画未展开。
- 玩家当前战斗从独立分区移入跳转卡，保留 `/player/spectate?room=` 路由与标题时间信息。
- 历史记录保留折叠与分页，不参与待办总数。
- 搜索框当前只打开资料库快捷导航并提示「关键词检索下一阶段接入」，检索能力归入 `round-table-search` 规格。
- 角色选项跳转先用 `/options`，`category`/`highlight` 深链归入搜索阶段一。
- 玩家圆桌不展示怪物图鉴入口：跳转卡与 `SearchEntry` 快捷导航均隐藏；`/monsters` 仍是现有公开资料库路由，若需硬性拦截玩家需另行调整公开访问策略。
- 「我的角色」不再提供汇总卡：有绑定时只展示逐角色卡，无绑定时显示禁用提示，避免与角色卡重复。

## 下一步

1. 手动冒烟：`npm run dev` 后分别进入 `/table` 与 `/player/table`，检查桌面/移动断点、暗黑/亮色、Ctrl/Cmd+K、Escape、跳转卡角标与滚动定位。
2. 冒烟通过后将本文件 P5 与 `tasklist.md` T4.2 标记完成。
3. 全站搜索阶段一从 `round-table-search/tasklist.md` 继续，优先确认怪物图鉴可见口径。

## 验证方式

- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`（2026-11-30 通过，exit 0）
- 基线：`BASE_URL=http://localhost:5174 sh scripts/probes/run.sh`
  - 本次结果：数据级探针全部通过；依赖 `playwright` 的 UI 探针因环境未安装该模块失败，与本次 UI 改动无关。
- 手动：上述 P5 冒烟项。

## 分支与提交

- 功能分支：`feature/round-table-hub-ui`（从 main 7fc3655 切出）
- 关键提交：`5d2e428` 功能实现；`27a29aa` 合并提交。

## 相关文件

- 需求：`.monkeycode/specs/round-table-hub-ui/requirements.md`
- 设计：`.monkeycode/specs/round-table-hub-ui/design.md`
- 任务：`.monkeycode/specs/round-table-hub-ui/tasklist.md`
- 页面：`src/pages/RoundTable.tsx`、`src/pages/PlayerRoundTable.tsx`
- 组件：`src/components/roundtable/CollapsibleSection.tsx`、`SearchEntry.tsx`、`JumpCard.tsx`
- 上游规划：`docs/roadmap/round-table-hub.md`、`docs/roadmap/v0.9.md`
- 后续搜索：`.monkeycode/specs/round-table-search/`
