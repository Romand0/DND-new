# Story Graph — 进度

## 阶段状态

- [x] 需求 / 设计定稿（requirements.md + design.md）
- [ ] P1 节点图数据模型（connections + 连线编辑 + 归一化）
- [ ] P2 StoryBoard 放映视图
- [ ] P3 DM 圆桌翻页式
- [ ] 探针 + 验证

## 已决策

- 剧情是节点网：arc/chapter 降级为分组目录（管理用），放映跨全部剧情线自由跳转
- 连线手动单向 + 「双向连接」快捷勾选（对称建边 / 删边对称清理）
- 放映视图位于 StoryBoard 页内（现在条下方）；DM 圆桌翻页式「操作 / 剧情」两页，剧情页复用放映组件
- 手边就绪面板分期范围：战斗 / 休整 / 宝藏；旅行暂缓
- 放映移动 = storyNowStore.update({ sceneId })，玩家端投影既有联动机制不变

## 下一步

- P1 实施：types/story.ts → storyModel.ts（connect/disconnect/getAdjacentScenes）→ SceneEditor 连线 section → _shared 归一化 → 验证
- P2 实施：StoryProjector 组件 + StoryBoard 接线
- P3 实施：RoundTable 翻页

## 验证命令

```bash
npx tsc -p tsconfig.app.json --noEmit
sh scripts/qbuild.sh
QUIET=1 node scripts/probes/probe-story-graph.cjs   # P2 后
```
