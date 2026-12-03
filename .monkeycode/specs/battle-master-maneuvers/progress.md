# 进度：battle-master-maneuvers

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把战斗大师 16 条卓越战技整理为统一资源、统一状态语义、按触发时机分通道的复杂技能体系样板；先修正规则偏差，再逐步接入全部战技。

## 阶段状态
- [x] P0 规则正确性：豁免属性、推撞 15 尺、骰面成长、提示、探针
- [ ] P1 状态与物品：来源感知、缴械落地、起身 UI
- [ ] P2 简单主动通道：精准攻击、重整旗鼓、格挡
- [ ] P3 反应与盟友链：反击、指挥官奇袭、灵动攻击、扰乱打击
- [ ] P4 攻击形态与移动：诡诈、突刺、横扫、灵巧步法
- [ ] P5 全量回归与文档收尾

当前：P0 完成并已通过构建与战技探针，待合并推送；下一步 P1。

## 已决策
- 单一事实源：骰面/DC/豁免属性集中到 `src/data/battleMaster.ts`，注册表只声明通道与文案。
- 骰面按角色等级派生：L10 d10、L18 d12，其余 d8；不新增卡面字段。
- 纯位移 rider 不挂占位状态：`save.failStatus` 改为可选，推撞只走 `push`。
- 提示文案动态化：`hint` 支持函数形态，按攻击者展示当前骰面与正确豁免属性。
- 缴械不修改角色卡源数据：只清战斗层手持 + 生成地面物品 token。
- 状态来源写入 `metadata.sourceId/sourceName`，恐惧/挑衅按来源过滤。
- 未实现战技继续保持 manual 兜底，不因规划而改变现有语义。

## 下一步
1. 合并 `feature/battle-master-maneuvers` 到 main 并推送。
2. 进入 P1：状态来源感知（恐惧/挑衅）、缴械落地、起身入口与 P1 探针。
3. P1 完成后按同样门禁流程合并，并回填本文件。

## 验证方式
- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`，期望 exit 0。
- 战技探针：`scripts/probes/probe-p62.cjs`（需要本地 dev server，`BASE_URL` 默认 5174）。
- P0 断言：摔绊/缴械力量豁免；推撞失败移动 3 格；L5/L10/L18 骰面 `1d8/1d10/1d12`；提示含当前骰面。
- 全量基线：`sh scripts/probes/run.sh` 末行 `ALL PROBES OK`（P5 执行）。
- 2026-12-03 实测：`probe-p62.cjs` 26 pass / 0 fail；`npx tsc -p tsconfig.app.json --noEmit && npm run build` exit 0。

## 分支与提交
- 分支：`feature/battle-master-maneuvers`
- 关键提交：见 `git log --grep "battle master"`（P0 规则修正、共享事实源与探针）

## 踩坑记录
- Vite dev server 长时间运行后 HMR 会给模块 URL 加 `?t=`，探针里的动态 `import('/src/...')` 与源码里的 `@/...` 可能拿到两个模块实例（store 内存缓存不共享）。表现为落地写入成功但探针读不到状态/待办/池扣。跑探针前重启 dev server（`--force`）即可消除。
