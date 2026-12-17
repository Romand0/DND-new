# Story Graph — 进度

## 阶段状态

- [x] 需求 / 设计定稿（requirements.md + design.md）
- [x] P1 节点图数据模型（connections + 连线编辑 + 归一化）—— `33599ba`
- [x] P2 StoryBoard 放映视图（StoryProjector）—— `0c6fbdc`
- [x] P3 DM 圆桌翻页式（操作 / 剧情两页 + StoryPage）—— `55b9b33`
- [x] 探针 probe-story-graph.cjs（18 断言全过）+ 合并推 main

## 已决策

- 剧情是节点网：arc/chapter 降级为分组目录（管理用），放映跨全部剧情线自由跳转
- 连线手动单向 + 「双向连接」快捷勾选（对称建边 / 删边对称清理）；跨线双向连接经 StoryBoard crossDrafts 暂存随保存一并落库
- 放映视图位于 StoryBoard 页内（现在条下方）；DM 圆桌翻页式「操作 / 剧情」两页，剧情页复用 StoryProjector（只读放映 + 编辑入口链接）
- 手边就绪面板分期范围：战斗 / 休整 / 宝藏；旅行暂缓
- 放映移动 = storyNowStore.update({ sceneId })，玩家端投影既有联动机制不变；StoryBoard 编辑器无未保存修改时跟随移动（dirty 时提示保留草稿）
- 删除场景清理指入连接（本线 removeConnectionsTo + 跨线经 crossDrafts 随保存落库）
- 圆桌剧情页只读：编辑上下文不同步提示，写操作去剧情工作台

## 下一步

- 人工验收：连线编辑（双向/跨线/删除清理）→ 放映移动 → 手边就绪面板 → 圆桌翻页
- 分期外待定：旅行手边卡、图形化连线画布

## 验证命令

```bash
npx tsc -p tsconfig.app.json --noEmit
sh scripts/qbuild.sh
QUIET=1 node scripts/probes/probe-story-graph.cjs   # P2 后
```
