# 进度：combat-skill-card-ui（战斗面板主动技能卡片 UI）

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把 `CombatantInfoPanel`「操作」页主动技能区从单行按钮升级为可展开卡片：折叠态显示名称/规格/池量摘要，点击就地展开完整描述、资源池明细与规格（动作/附赠动作/反应），展开态内「使用」按钮复用既有 `onFeatureClick` 结算链路。纯 UI 改造，不改引擎语义。

## 阶段状态
- [x] P0 方案：requirements.md + design.md 已写入
- [x] P1 组件：新建 `CombatantSkillCard.tsx`（受控展示组件）
- [x] P2 接线：`CombatantInfoPanel` 增加展开状态、派生数据、替换技能区
- [x] P3 验证：`tsc -p tsconfig.app.json --noEmit` 通过；`sh scripts/qbuild.sh` BUILD OK
- [ ] P4 收尾：双端人工验收、按需补探针数据级断言

当前：已合并 main 并推送（提交 `a0a8f68` + merge `c6b5755`）；剩余 DM 侧栏 / Battleground / 玩家投影人工验收。

## 已决策（用户已确认 2026-12-05）
- 手风琴单开：同一时刻最多一张卡片展开。
- 布局：折叠态 `grid-cols-2`，展开卡片 `col-span-2`（参照攻击卡片选中态）。
- 使用后保持展开，不自动收起。
- 禁用态仍可展开查看详情；仅「使用」按钮禁用并显示原因。
- 纯展示组件放 `src/components/combat/CombatantSkillCard.tsx`，不读 store。

## 下一步
1. 进入 P1/P2 实现。
3. 验证：`npx tsc -p tsconfig.app.json --noEmit && sh scripts/qbuild.sh`；DM/玩家/`Battleground` 三处手工验收。

## 验证方式
- 类型检查：`npx tsc -p tsconfig.app.json --noEmit`
- 构建：`sh scripts/qbuild.sh`
- 手工：DM 侧栏、`Battleground` 双击面板、玩家投影；封存/锁定/死亡/资源不足禁用态
- 可选数据级探针：卡片数量、唯一展开、展开前后 `featureUses` 无变化

## 范围外
- 体系线索型资源池（`system:<体系名>`）按 `skill-fullcycle-engine/ui-design.md` §6.3 独立推进。
- 技能排序/分组/搜索/筛选。
- 结算弹窗形态调整。
