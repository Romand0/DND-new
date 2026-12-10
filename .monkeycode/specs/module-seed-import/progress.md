# 进度：module-seed-import（模组书怪物/NPC 接入种子库）

> 试点：经典模组《凡达林的失落矿坑》（`模组/矿坑`，3 张卡）与《盐沼幽魂》（`模组/盐沼幽魂/怪物与NPC`，50 张卡）。
> 数据源为 GBK Word 导出 HTML，只读；`skills/不全书搜索` 技能描述其检索方式。

## 阶段状态

| 阶段 | 状态 | 说明 |
|------|------|------|
| P0 数据勘察 | [x] | `模组/` 39 本仅含附录型数据（怪物/NPC 属性块、魔法物品、宝藏、种族/法术/背景），无章节叙事/场景正文；不能自动生成剧情树 |
| P1 解析器试点 | [x] | `scripts/parse-module.mjs` 模块感知解析器，跑通《凡达林的失落矿坑》3 张卡 |
| P2 并入种子 | [x] | `--apply` 合并进 `src/data/npcTemplates.json`（幂等按 source）；`--seed` 写 `public/seed/<书>/怪物/<类> .json` 并外科式更新 `索引.json`；`npm run validate-seed` 通过 |
| P3 覆盖率压测 | [x] | 《盐沼幽魂》50/50 全解析（0 字段提示），解析器泛化：`护甲等级`/`AC`、全角 `＋－`、`动作Actions`、表格六维、折行标签、`近战/远程/武器/法术攻击` 多排版、`CR` 缩写、反向 `+6 命中`、伤害类型已知词表 |
| P4 魔法物品 → 装备库 | [x] | `parse-module.mjs` 增魔法物品解析：盐沼 `<h6>` 标题式、LMoP `<P><STRONG><FONT>` 段落式；类型行容忍「类别，稀有度」与「类别 稀有度」及跨行；无类型行按名称后缀兜底类别；id 加书前缀 `<slug>-magic-<名>` 防跨书撞名。盐沼 6 + LMoP 13 条，装备库 435 → 454 |
| P4.1 跨书重印展示去重 | [x] | 模组附录常重印核心书物品（LMoP 13 条中 11 条是 CG/通用重印，如魔法飞弹魔杖 = 城主指南版）。id 带书前缀后 id 查重抓不到，故 `equipmentStore.getAll` 在展示层按规范化 `nameEn` 折叠、优先核心书措辞（`libraryMerge.dedupeByContentIdentity`）；`getById` 仍读未去重全量保引用完整。全库折叠掉 9 条精确重印（454 → 445 视图） |
| P5 生产化（未做） | [ ] | 全量纳入导出快照后走 `build-seed.mjs` 正式重建；种族/法术/背景 → 选项库；圆桌搜索 provider（M-R6） |

## 关键决策

- 解析器独立于 `parse-monsters.mjs`：模组卡字段标签是 `AC/护甲等级`、`HP/生命值` 等变体、且“单文件单卡”，MM 解析器锚点对不上；不改动已验证的 MM 解析器。
- `parse-monsters.mjs` 仅加一处保护：重生成时保留 `source !== '怪物图鉴 2014'` 的条目，避免覆盖模块数据。
- 模块怪物 `campaignId: null`（出版物行）、`source: '<书名>'`、`sourceDir: '模组/<目录>'`、`templateId: '<slug>-<名>'`；种类枚举来自类型行。
- 书名与团组：种子层存出版物（campaignId 恒空），团组层在「设置 → 规则书集」勾选出版物即纳入该团组图鉴；`listPublications()` 从四库 source 自动汇总，故新模组无需改核心代码即出现在选集里。
- 运行后怪物库 421 → 424（LMoP）→ 474（+盐沼 50），故同步 2 个探针计数（`probe-seed-query` / `probe-npc-dedupe`）；地精家族子串断言 7 → 9（含海地精）。
- 装备接入沿用「出版物行 + 外科式分片」：`itemFiles` 配置定位模组魔法物品文件；装备种子 kind 为 `equipments`，索引 `kinds.equipments` 独立计数；`seedQuery.loadEquipments()` 扫描全部 `public/seed/<书>/装备/*.json` 合并。
- 模组装备 id 前缀 `<slug>-magic-<中文名>`（如 `saltmarsh-magic-命令植物护咒`）：现有城主指南用 `magic-<名>` 无书前缀，跨书同名（如治疗药水）会被错并，加前缀后全局唯一。
- 查重两层并行：**id 层**（种子/合并，键 `templateId ?? id`、`seedId ?? templateId ?? id`）保证条目身份稳定；**内容层**（展示，键规范化 `nameEn`，`dedupeByContentIdentity`）折叠跨书重印，优先三宝书措辞。仅装 `getAll` 展示去重，`getAllRaw` 与 `getById` 保留全量。
- 探针 `probe-equipment-reprint.cjs`：合成数据 + 真实种子双段断言（折叠后无残留同内容身份、魔法飞弹魔杖保留城主指南版、蜘蛛法杖/防护法杖独有保留）。

## 运行方式

```bash
node scripts/parse-module.mjs --list          # 列出已配置模组
node scripts/parse-module.mjs saltmarsh       # 解析 + 报告 + 写 scripts/out/module-saltmarsh.json
node scripts/parse-module.mjs saltmarsh --apply   # 追加进 src/data/npcTemplates.json（幂等）
node scripts/parse-module.mjs saltmarsh --seed    # 写 public/seed 分片（怪物 + 装备）+ 更新索引（应用即时可见）
node scripts/validate-seed.cjs                # 构建门禁
QUIET=1 node scripts/probes/probe-equipment-reprint.cjs  # 跨书重印去重探针
```

新增模组：在 `parse-module.mjs` 的 `MODULES` 里加一项（slug/label/source/dir/statDirs/itemFiles），必要时补字段标签变体。`itemFiles` 为空则跳过装备解析。

## 下一步

1. 剩余模组抽查，重点补：远程攻击 `射程/触及` 变体、法术攻击入口（「施法」内的攻击项）、抗性/免疫结构化（现仅存 traits 文本）。
2. 装备格式兜底扩充：目前 LMoP 无类型行靠名称后缀推断类别；遇到无法推断的条目应打印告警而非静默归「杂物/奇物」。通用重印 `+1 护甲/武器`（CG 为「护甲/武器 +1/+2/+3」通用表，nameEn 不同）暂未被精确 nameEn 折叠，需要时加模糊身份规则。
3. 若需长期存在于种子：在导出快照中包含模块怪物 + 装备后统一跑 `build-seed.mjs`，使手工补索引成为历史。
4. 种族/法术/背景 → 选项库（同构：出版物行 + 书前缀 id + 外科式分片）。
