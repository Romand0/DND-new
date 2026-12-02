# 任务清单：战斗投送管理

Feature Name: battle-push-hub
Updated: 2026-12-02

## 阶段 1：后端

- [x] T1.1 `spectate-invite` 支持可选 `userIds`，校验属于本团绑定玩家。
- [x] T1.2 显式筛选时不删除同房间其他接收者。
- [x] T1.3 新增 `spectate-overview`，返回玩家、角色与当前战局。

验收：接口返回当前 DM 的有效房间；筛选投送只改变所选玩家。

## 阶段 2：前端基础

- [x] T2.1 增加 `SpectateOverview` 类型。
- [x] T2.2 增加 `sendSpectateInvite.userIds` 与 `fetchSpectateOverview`。
- [x] T2.3 增加 `useSpectateOverview` 轮询。

## 阶段 3：圆桌

- [x] T3.1 检定面板移除战斗投送字段并改名。
- [x] T3.2 新增「战斗投送」跳转入口。
- [x] T3.3 新增管理面板：战斗选择、接收者筛选、投送、结束房间。
- [x] T3.4 任务流移除重复的当前战斗投送卡。

## 阶段 4：快捷投送

- [x] T4.1 新增可复用接收者选择器。
- [x] T4.2 新增快捷投送弹窗，默认全选、可筛选。
- [x] T4.3 战斗列表卡片接入投送按钮。
- [x] T4.4 战斗页「抛送观战」改为打开弹窗。

## 阶段 5：验证与收尾

- [x] T5.1 类型检查与构建通过。
- [ ] T5.2 数据级验证筛选/覆盖/结束（待部署后执行）。
- [x] T5.3 回写 `progress.md`。
- [x] T5.4 合并 main 并推送。
