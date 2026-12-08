# 进度：module-seed-import（模组书怪物/NPC 接入种子库）

> 试点：一个经典模组《凡达林的失落矿坑》（数据源 `data/DND5e_chm/模组/矿坑`）。
> 数据源为 GBK Word 导出 HTML，只读；`skills/不全书搜索` 技能描述其检索方式。

## 阶段状态

| 阶段 | 状态 | 说明 |
|------|------|------|
| P0 数据勘察 | [x] | `模组/` 39 本仅含附录型数据（怪物/NPC 属性块、魔法物品、宝藏、种族/法术/背景），无章节叙事/场景正文；不能自动生成剧情树 |
| P1 解析器试点 | [x] | `scripts/parse-module.mjs` 模块感知解析器，跑通《凡达林的失落矿坑》3 张卡（信徒/邪恶法师/黑蜘蛛那兹纳尔） |
| P2 并入种子 | [x] | `--apply` 合并进 `src/data/npcTemplates.json`（幂等按 source）；`--seed` 写 `public/seed/<书>/怪物/<类> .json` 并外科式更新 `索引.json`；`npm run validate-seed` 通过 |
| P3 生产化（未做） | [ ] | 全量纳入导出快照后走 `build-seed.mjs` 正式重建；魔法物品 → 装备库；种族/法术/背景 → 选项库；圆桌搜索 provider（M-R6） |

## 关键决策

- 解析器独立于 `parse-monsters.mjs`：模组卡字段标签是 `AC/HP/生命/技能熟练/观察` 等变体、且“单文件单卡”，MM 解析器锚点（护甲等级/生命值）对不上；不改动已验证的 MM 解析器。
- `parse-monsters.mjs` 仅加一处保护：重生成时保留 `source !== '怪物图鉴 2014'` 的条目，避免覆盖模块数据。
- 模块怪物 `campaignId: null`（出版物行）、`source: '凡达林的失落矿坑'`、`sourceDir: '模组/矿坑'`、`templateId: 'lmop-<名>'`；种类枚举来自类型行（类人→humanoid）。
- 运行后怪物库 421 → 424，故同步 2 个探针计数（`probe-seed-query` / `probe-npc-dedupe`）。

## 运行方式

```bash
node scripts/parse-module.mjs --list          # 列出已配置模组
node scripts/parse-module.mjs lmop            # 解析 + 报告 + 写 scripts/out/module-lmop.json
node scripts/parse-module.mjs lmop --apply    # 追加进 src/data/npcTemplates.json（幂等）
node scripts/parse-module.mjs lmop --seed     # 写 public/seed 分片 + 更新索引（应用即时可见）
node scripts/validate-seed.cjs                # 构建门禁
```

新增模组：在 `parse-module.mjs` 的 `MODULES` 里加一项（slug/label/source/dir/statDirs），必要时补字段标签变体。

## 下一步

1. 用 `盐沼幽魂`（生物最全）等更大模组验证解析覆盖率，补充字段标签变体（远程攻击、法术攻击、抗性/免疫行）。
2. 若需长期存在于种子：在导出快照中包含模块怪物后统一跑 `build-seed.mjs`，使手工补索引成为历史。
3. 魔法物品解析 → 装备库（`parse-magic-items.mjs` 已有同类逻辑可借鉴）。
