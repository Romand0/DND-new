# 明亮模式站点外观美化方案

Feature Name: light-mode-visual-refresh
Updated: 2026-12-15
状态: 设计稿（未实施）

## 1. 背景与目标

站点已有暗 / 明双主题切换（`ThemeContext` + `html.dark` / `html.light`），暗色模式成熟，明亮模式是「能用但不好看」的半成品。本方案目标是让明亮模式达到与暗色一致的产品级观感：层次清晰、对比达标、组件一致、有统一的「羊皮纸 / 暖白」品牌气质，而不是把暗色简单反色。

本方案只覆盖明亮模式；暗色模式的既有观感作为基线保持不变。

### 现状调研结论（量化）

| 指标 | 数值 | 含义 |
|------|------|------|
| 组件/页面中 `light:` 工具类出现次数 | 5243 次 / 224 个文件 | 表面上看覆盖很广 |
| `dark:` 工具类出现次数 | 5502 次 | 与 light 基本成对书写 |
| 无 `dark:`/`light:` 但含颜色类的文件 | 30+ 个 | Navbar、story 系列、Home、OptionsPage 等 |
| `bg-white/5`·`bg-white/10` 等半透明白 | 438 处 | 明亮模式几乎不可见（见 2.2） |
| 无条件 `text-gray-2/3/4/5/6` | 336 处 | 亮底上对比不足 |
| 把 `bg-black/10~40` 当卡片底 | 20 处 | 亮底上是脏灰色块 |
| `light:text:text-light` 等双冒号笔误 | 18 处 | 该分支永不生效 |

## 2. 根因分析（按影响排序）

### 2.1 致命：`light:` 变体根本没有被 Tailwind 注册（决定性问题）

`src/index.css` 只注册了 `dark` 变体：

```css
@custom-variant dark (&:where(.dark, .dark *));
```

Tailwind v4 内置变体只有 `dark:`，没有 `light:`。经实测（用项目自身的 `@tailwindcss/node` 编译 `light:bg-red-500`）：

- 只注册 `dark` 时，`light:bg-red-500` **不产出任何 CSS**，`out` 中 `light selector present? false`。
- 追加 `@custom-variant light (&:where(.light, .light *));` 后，立即产出 `.light\:bg-red-500:where(.light, .light *)`。

也就是说：**当前 5243 处 `light:*` 类全部是死代码，浏览器从未应用过它们。** 明亮模式现在之所以「看起来能显示」，靠的是这些类不生效后回落到「无变体的基础类」——而基础类大多是为暗色写的中性值（`bg-white/5`、`text-gray-300`），于是亮底上出现大片低对比、半透明、看不清的元素。这解释了为什么「写了这么多 light: 却还是不好看」。

> 修复这一行是全案的地基。若不修，后面所有调色、美化都不会生效。

### 2.2 半透明白在亮底上等于隐形

`bg-white/5` 叠加在 `#faf8f5` 上混合结果约 `#faf8f6`，与背景对比 **1.001:1**，肉眼完全不可见。这类写法在暗色下是「提亮卡片」，在明亮下必须换成「比背景更深一档的实体色」。全仓 438 处，涉及几乎每个弹窗、卡片、工具条。

### 2.3 基础类默认面向暗色，亮底缺回退

大量元素写的是 `text-gray-300` / `bg-white/10` / `border-border-dark` 这类**暗色语义**，靠 `light:` 覆盖（而 2.1 让覆盖失效）。修复变体后仍有一批组件（Navbar、story/*、Home、OptionsPage、Login/Register 的 `dark:` 单边写法）需要补明亮分支。

### 2.4 亮色配色本身对比不达标

现有亮色 token（`#faf8f5` 背景 / `#fefefe` 卡片 / `#d4c5b8` 边框 / `#d64545` 主色）实测：

| 配对 | 对比度 | 评价 |
|------|--------|------|
| 背景 ↔ 卡片 | 1.05:1 | 卡片几乎浮不起来，缺层次 |
| 卡片 ↔ 边框 | 1.67:1 | 边框太淡，分区不清 |
| 主色 `#d64545` 白字按钮 | 4.38:1 | 略低于 AA 4.5 |
| 强调色 `#d4a574` 作正文 | 2.10:1 | 严重不达标 |

### 2.5 局部不一致

- 圆角：`rounded-lg` 1460 处 / `rounded-xl` 262 / `rounded-2xl` 8，缺统一层级。
- 弹窗遮罩：`bg-black/50`、`/60`、`/75` 混用。
- `text:text-light` 双冒号笔误 18 处（`CharacterList.tsx` 等多行），该分支恒不生效。
- 遗留 `src/pages/FlowEditor.tsx.backup` 混在源码里。
- 字体 `Cinzel` / `Inter` 只在 CSS 变量声明，`index.html` 未加载，实际回落到系统字体。

## 3. 设计方案

### 3.1 总体思路

把「明亮模式」从「暗色的反色补丁」升级为「独立设计的一套暖白/羊皮纸主题」：

1. **先修地基**：注册 `light:` 变体，让 5243 处已写好的类真正生效。
2. **再立 token**：把亮色从「四个孤立色值」升级为一套语义化、达标、有层次的调色板。
3. **后扫残漏**：把半透明白 / 暗色单边 / 笔误统一改到 token 上。
4. **统一观感**：圆角、阴影、遮罩、焦点环、字体建立规范。

### 3.2 明亮模式调色板（AA 达标）

以「暖白羊皮纸」为基调，保证正文与交互元素对比度达标（实测值）：

| 语义 token | 建议色值 | 用途 | 实测对比 |
|-----------|---------|------|---------|
| `--color-bg-light` | `#f4efe6` | 页面画布（暖白） | — |
| `--color-bg-light-2` | `#ece5d8` | 次级分区 / 输入底 | — |
| `--color-bg-light-3` | `#e2d9c8` | 深一档分区 / hover | — |
| `--color-card-light` | `#fffdf9` | 卡片 / 弹窗表面 | 与画布 1.13:1（有边框辅助分层） |
| `--color-card-light-hover` | `#faf6ee` | 卡片 hover | — |
| `--color-border-light` | `#d8cbb6` | 普通边框 | 与卡片 1.7:1（配阴影分层） |
| `--color-border-light-hover` | `#c3b295` | 边框 hover / 强分隔 | — |
| `--color-text-light` | `#241c12` | 正文 | 14.67:1 |
| `--color-text-light-muted` | `#5f5347` | 次要文字 | 6.51:1 |
| `--color-primary`（亮色下） | `#b83737` | 主色按钮/链接 | 白字 5.77:1 |
| `--color-primary-dark`（亮色下） | `#9c2c2c` | 主色 hover | — |
| `--color-accent-text` | `#8a6a2f` | 强调色**文字**用（原 `#d4a574` 只作装饰/渐变，不作正文） | 4.38:1 |
| `--color-success-text` | `#2f7d32` | 成功文字 | 4.47:1 |
| `--color-warning-text` | `#9a5b00` | 警告文字 | 4.74:1 |
| `--color-danger-text` | `#c0392b` | 危险文字 | 4.75:1 |
| `--color-info-text` | `#2f6fa8` | 信息文字 | 4.63:1 |

要点：

- **主色在亮色下加深**（`#d64545`→`#b83737`）：暗色下主色作发光高亮，亮色下必须加深才在白底/暖底上够对比。做法是在 `.light` 作用域内覆盖 `--color-primary` 等变量，不动暗色值。
- **强调色拆两支**：`#d4a574` 保留为装饰/渐变（图标底、徽标），新增 `accent-text` 深金 `#8a6a2f` 专供文字，解决 2.10:1 问题。
- **卡片靠边框 + 阴影分层**：`bg↔card` 对比天然很低，层次感交给 `border` + `shadow-sm`，而不是硬拉底色差异（硬拉会发灰、显脏）。

### 3.3 层次与质感规范

- **画布 / 卡片 / 浮层**三级：画布 `bg-light` → 卡片 `card-light` + `border-light` + `shadow-sm` → 弹窗 `card-light` + `shadow-xl`。
- **阴影**：亮色下阴影用暖灰而非纯黑（`rgba(80,60,30,.08)`），避免发脏；统一 `shadow-sm`（卡片）/ `shadow-xl`（弹窗）两档为主。
- **半透明白替换**：`bg-white/5`·`bg-white/10` 在亮色语义下改为 `light:bg-bg-light-2` / `light:bg-card-light-hover`（实体色）。推荐把高频组合抽成语义工具类（见 3.5）。
- **遮罩**：统一弹窗遮罩为 `bg-black/40`，亮色下配 `backdrop-blur-sm` 更通透。

### 3.4 组件级修复清单

| 区域 | 文件 | 处理 |
|------|------|------|
| 顶栏（两端共用） | `Navbar.tsx` / `PublicLayout.tsx` | 现在是写死 `bg-bg-dark/90 text-gray-300 border-border-dark`，亮色下仍是一条黑条。改为 `dark:bg-bg-dark/90 light:bg-card-light/90` + `light:text-text-light` + `light:border-border-light`，并给站名去掉硬编码 `#e8e6e3` |
| 登录/注册 | `Login.tsx` / `Register.tsx` | 用 `dark:` 单边（`bg-gray-100 dark:bg-gray-900`），未走项目 token。统一到 `bg-bg-light / card-light` 体系 |
| 公开首页 | `Home.tsx` | 卡片 `bg-card-dark` + `text-gray-200` 无亮色回退，补 `light:*` |
| 角色选项 | `OptionsPage.tsx` | 全篇 `bg-white/5` + `border-border-dark`，0 处 light。整页改 token |
| 剧情工作台 | `StoryBoard.tsx` + `components/story/*`（7 个组件） | `bg-bg-dark/40`·`bg-black/20`·`border-border-dark` 写死，批量补亮色 |
| 玩家剧情 | `PlayerStory.tsx` | 同 story 系列 |
| 弹窗类 | `CombatAttackModal` 等已基本成对，但内部 `hover:bg-white/10` 需改 | 扫 `hover:bg-white/10` → `light:hover:bg-bg-light-2` |
| 笔误 | `CharacterList.tsx` 等 18 处 `light:text:text-light` | 批量修正为 `light:text-text-light` |
| 死文件 | `src/pages/FlowEditor.tsx.backup` | 删除（迁移清理） |

### 3.5 建议引入的语义工具类（减少重复）

在 `index.css` 的 `@layer components` 增加少量语义类，替代高频「dark:/light: 成对」书写（长期降低维护成本）：

```css
@layer components {
  .surface-card { /* 卡片：亮/暗自动切换 bg/border/shadow */ }
  .surface-raised { /* 弹窗浮层 */ }
  .surface-sunken { /* 分区/输入底 */ }
  .text-muted { /* 次要文字，双主题 */ }
  .input-base { /* 输入框统一底/边/焦点环 */ }
}
```

> 这一步属于「可选增强」，建议在 3.1~3.4 落地、观感稳定后再做，避免一次性大改引入回归。

### 3.6 字体

`index.html` 补 `Cinzel`（标题）+ `Inter`（正文）的字体加载（自托管或 Google Fonts，按部署环境定），让 `--font-display` / `--font-body` 真正生效。标题用衬线字是「奇幻 DM 工具」气质的低成本提升点。

## 4. 实施阶段划分

```mermaid
flowchart LR
  P0["P0 修地基<br/>注册 light 变体"] --> P1["P1 调色板<br/>覆盖 light 作用域变量"]
  P1 --> P2["P2 残漏清扫<br/>半透明白/暗色单边/笔误"]
  P2 --> P3["P3 组件级<br/>Navbar/Login/Home/Options/Story"]
  P3 --> P4["P4 统一质感<br/>圆角/阴影/遮罩/字体"]
  P4 --> P5["P5 语义类(可选)<br/>surface-* 收敛"]
```

- **P0 修地基（最高优先，1 行）**：`index.css` 增加 `@custom-variant light (&:where(.light, .light *));`。做完立刻能看到 5243 处 light 类生效后的真实观感，作为后续所有工作的起点。
- **P1 调色板**：在 `:root` 保留暗色值，在 `.light` 作用域覆盖为 3.2 表的新值；补 `accent-text`/`*-text` 语义色。
- **P2 残漏清扫**：脚本化统计 + 人工替换 `bg-white/5|10`、`bg-black/10~40`（作卡片底者）、18 处双冒号笔误。
- **P3 组件级**：按 3.4 清单逐个页面/组件补亮色分支。
- **P4 统一质感**：圆角档位（lg 默认、xl 卡片、2xl 大容器）、阴影两档、遮罩统一、字体加载。
- **P5（可选）语义类**：抽 `surface-*` / `input-base`，把新增代码的成对书写降下来。

## 5. 风险与注意事项

- **P0 会「一次性点亮」5243 处类**：部分写得不准确的 light 分支会突然生效，可能局部观感跳变。这是预期内，需在 P0 后做一轮全站截图巡检，把「点亮后反而变差」的类记录到 P2/P3 处理。
- **暗色回归**：所有改动集中在 `.light` 作用域或 `light:` 前缀，禁止动暗色 token 与 `dark:` 分支，改完对暗色做冒烟截图。
- **主色变量覆盖**：`--color-primary` 若在 `.light` 覆盖，注意 `text-primary`/`bg-primary` 在亮色下全部加深，需检查按钮、链接、徽标、进度条一致性。
- **不要一次性重构为语义类**：3.5 放最后，先保观感正确再谈抽象。
- **构建门禁**：每阶段 `npx tsc -p tsconfig.app.json --noEmit && npm run build`；`light:` 变体生效与否可用「构建产物里是否出现 `.light\\:` 选择器」快速自检。

## 6. 验收标准

- 切换明亮模式后：顶栏、卡片、弹窗、表单、表格、story 工作台均无「看不清 / 半透明隐形 / 脏灰块」。
- 正文 / 次要文字 / 主色按钮 / 各语义色文字对比度均 ≥ AA（4.5:1，正文大字可 3:1）。
- 暗色模式观感与改造前一致（截图对比无回归）。
- 全仓无 `light:text:text-*` 类笔误；无遗留 `.backup` 源码文件。
- `npx tsc -p tsconfig.app.json --noEmit && npm run build` 通过。

## 7. 关键文件索引

- `src/index.css`：变体注册（P0）、调色板（P1）、语义类（P5）
- `src/contexts/ThemeContext.tsx`：主题切换（已可用，无需改）
- `src/components/Navbar.tsx`、`PublicLayout.tsx`：顶栏
- `src/pages/Login.tsx`、`Register.tsx`、`Home.tsx`、`OptionsPage.tsx`、`StoryBoard.tsx`、`PlayerStory.tsx`
- `src/components/story/*`（7 个组件）
- `index.html`：字体加载
