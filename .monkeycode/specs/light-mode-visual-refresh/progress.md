# 进度：light-mode-visual-refresh

> 跨会话接力的唯一状态源。每段会话收尾时更新本文件，会话历史不作为交接依据。

## 目标
把明亮模式从「暗色反色半成品」升级为独立设计的产品级暖白主题：先修地基（`light:` 变体未注册），再立调色板、扫残漏、统一质感。

## 阶段状态
- [x] P0 修地基：`index.css` 注册 `light:` 变体（已验证产物出现 `.light\:` 选择器）
- [x] P1 调色板：`.light` 作用域覆盖语义色变量 + 暖白 token（对比度实测 AA）
- [x] P2 残漏清扫：18 处双冒号笔误、半透明白、错误 light 边框、CampaignSwitcher/UserProfile/NotificationBell
- [x] P3 组件级：Navbar/PublicLayout/Login/Register/Home/OptionsPage/DmHome/Story 系列
- [ ] P4 统一质感：圆角/阴影/遮罩/字体（可选增强，未做）
- [ ] P5（可选）语义类 surface-*

当前：P0~P3 已完成并合并推送。P4/P5 为可选增强。

## 已决策
- **根因**：`light:` 非 Tailwind 内置变体，全仓 5243 处 `light:*` 原本是死代码（实测编译无产出）。P0 已修。
- **调色板走「暖白羊皮纸」**：主色亮色下加深到 `#b83737`（白字 5.77:1）；accent→`#856426`；success/warning/danger/info 均加深。卡片靠 border+shadow 分层。
- **改动只落 `.light` 作用域 / `light:` 前缀**，暗色作为基线不动。
- 用脚本（`/tmp/opencode/themify.py` 思路）批量把暗色单边 token 转成 `dark:… light:…`，避免手改遗漏；仅对结构性 token 转换，跳过 isDark 三元与遮罩 `bg-black/NN`。

## 下一步（可选增强，新会话开）
1. P4：统一圆角档位（lg 默认/xl 卡片/2xl 大容器）、阴影两档、弹窗遮罩统一 `bg-black/40`；`index.html` 加载 Cinzel/Inter 字体。
2. P5：抽 `.surface-card / .surface-raised / .input-base` 语义类，收敛新增代码的成对书写。

## 验证方式
- 构建：`npx tsc -p tsconfig.app.json --noEmit && npm run build`（已过）
- 变体自检：`grep -oE "\.light\\\\:" dist/assets/*.css | wc -l`（124 个，已确认）
- 变量自检：产物中 `.light{--color-primary:#b83737…}` 位于 `:root` 之后（级联生效）
- 观感：建议真机切明亮模式巡检 Home/OptionsPage/Story/战斗弹窗

## 分支与提交
- 分支：`feature/light-mode-visual-refresh`（已合并入 main）
- 关键提交：P0+P1（index.css 变体+调色板）/ shells / story / sweep 四个原子提交
