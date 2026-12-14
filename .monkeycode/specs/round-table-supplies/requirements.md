# Requirements Document

Feature Name: round-table-supplies
Updated: 2026-12-14
关联规格：`round-table-checks`（信箱底座）、`round-table-hub-ui`（三区布局）、`character-growth-tasks`（服务端落卡先例）

## Introduction

「物资投送」是圆桌枢纽（`/table` 与 `/player/table`）下、与「任务投送」并列的物资流通功能域。它把玩家获得货币与装备的三类渠道接入圆桌，复用已交付的环形桌面投递目标区（`TableRing`）与 D1 信箱底座（`table_messages`）：

1. **交易入口（商店）**：DM 从装备库挑选商品并定价组成一家商店投放给全桌；玩家按自身需求与财力自助购买，物品直达自己绑定角色的背包。
2. **宝藏投送**：DM 把某份宝藏（`Treasure`）以只读清单投送全桌供玩家查阅；把物资分配入库的动作仍只由 DM 执行，写入端唯一。
3. **装备投送**：DM 把单件/多件装备定向投送给指定角色，覆盖剧情奖励、临时补给、纠错补发等难以提前规划的获取场景；服务端直接写入目标角色背包并回执通知。

本规格只覆盖物资投送；任务插件（M-R4）与角色成长任务（已交付）不在此范围。物资投送与宝藏、交易、剧情道具体系的边界在此一并约定，避免出现两套互斥的投递逻辑。

## Glossary

- **商店（Shop）**：DM 组织的一次物资售卖投放。由「装备库子集 + DM 定价」构成，首期生命周期为 `draft → open → closed`，`open` 时玩家可购买。
- **商品项（ShopItem）**：商店中的一条售卖条目，引用某件装备的快照（`equipmentSnapshot`）并携带 DM 设定的售价（可不同于装备库价格）。
- **购买（Purchase）**：玩家针对自己绑定角色、对某个商店商品项发起的自助交易。服务端校验归属、在售、定价与余额后，扣款并把装备写入该角色背包。
- **宝藏投送（Treasure Handout）**：把一份宝藏的只读快照作为圆桌消息投送，玩家可查阅但不可取用。
- **装备投送（Equipment Delivery）**：DM 向指定角色定向写入装备，同时生成一条物资通知消息。
- **物资通知（Supply Message）**：`table_messages` 中 `type = supply` 的不可变信息类消息，携带 `supplyKind`（`treasure` / `equipment`）区分投送形态。
- **定向投送（Targeted Delivery）**：以单个角色为目标的投送（装备投送），复用 `TableRing` 座位选择。
- **全桌投放（Broadcast Delivery）**：以团组内全部已绑定玩家为目标的投放（商店开放、宝藏预览），不针对单个座位。
- **绑定角色（Bound Character）**：`user_characters` 中与某账号关联的角色卡，是玩家自助购买唯一可写入的目标。
- **写入端收口（Single Write Endpoint）**：玩家自助购买只通过专用购买端点写入自己绑定角色，服务端承担校验与写入；其余角色卡写入仍仅在 DM 权限下发生。

## Requirements

### Requirement 1：商店创建与投放

**User Story:** AS 一名 DM，I want 从装备库挑选商品并定价组成商店后投放到全桌，so that 玩家能在一个明确、可审核的商品范围内自助购买。

#### Acceptance Criteria

1. WHEN DM 在圆桌发起面板创建商店，THE 系统 SHALL 允许 DM 指定商店标题并从装备库挑选一件或多件商品。
2. WHEN DM 为某件商品设定售价，THE 系统 SHALL 以 DM 设定的售价覆盖该商品的装备库默认价格用于结算。
3. WHEN DM 保存商店，THE 系统 SHALL 以 `draft` 状态持久化商店及其商品快照与售价。
4. WHEN DM 将 `draft` 商店设为 `open`，THE 系统 SHALL 向团组内每个已绑定角色的玩家投放一条商店已开放的投放记录。
5. WHEN DM 将 `open` 商店设为 `closed`，THE 系统 SHALL 停止该商店的新购买并保留已完成的购买记录。

### Requirement 2：自助购买与入库

**User Story:** AS 一名玩家，I want 用自己绑定角色的货币购买在售商品并让物品直接进入该角色背包，so that 我无需等待 DM 逐件发放即可获得补给。

#### Acceptance Criteria

1. WHEN 玩家在已开放商店对某个商品项发起购买，THE 系统 SHALL 校验该角色属于当前玩家（`user_characters` 绑定关系）。
2. WHEN 玩家发起购买，THE 系统 SHALL 以商店设定的售价计算总价并在角色货币不足时拒绝购买。
3. WHEN 购买校验通过，THE 系统 SHALL 在同一服务端事务中扣除角色货币并把商品生成一条带唯一实例 ID 的装备写入该绑定角色背包。
4. WHEN 购买成功，THE 系统 SHALL 为该角色写入一条可追溯的购买日志。
5. IF 角色卡在购买发起后被其他操作修改，THE 系统 SHALL 以版本比对拒绝本次购买并提示刷新重试。
6. WHERE 购买目标角色不属于当前玩家，THE 系统 SHALL 拒绝写入并向请求方返回无权限结果。

### Requirement 3：宝藏只读投送

**User Story:** AS 一名 DM，I want 把宝藏以只读清单投送全桌供玩家查阅，同时保留入库分配权，so that 玩家能了解战利品内容而写入端保持在 DM 手中。

#### Acceptance Criteria

1. WHEN DM 选择某份宝藏并投送到全桌，THE 系统 SHALL 生成一条携带该宝藏只读快照的物资通知消息投放给团组内已绑定角色的玩家。
2. WHILE 玩家查看宝藏投送消息，THE 系统 SHALL 以只读方式展示宝藏标题、货币、物品清单与经验值。
3. WHILE 玩家查看宝藏投送消息，THE 系统 SHALL 不提供任何把宝藏物品或货币写入角色背包的操作入口。
4. WHEN DM 通过既有宝藏分配流程把宝藏分配给角色，THE 系统 SHALL 继续由 DM 端作为该写入的发起方。
5. IF 宝藏投送所引用的宝藏随后被修改或删除，THE 系统 SHALL 保持已投送消息的快照内容不变。

### Requirement 4：装备定向投送

**User Story:** AS 一名 DM，I want 把装备定向投送给某个角色并让玩家收到通知，so that 我能覆盖剧情奖励、临时补给、纠错补发等难以提前规划的获取场景。

#### Acceptance Criteria

1. WHEN DM 选定目标座位（角色）与一件或多件装备并发起投送，THE 系统 SHALL 校验该角色属于当前团组及当前 DM 的可见范围。
2. WHEN 装备投送校验通过，THE 系统 SHALL 在同一服务端事务中把装备写入目标角色背包并向该角色绑定账号投放一条物资通知消息。
3. WHEN 装备投送成功，THE 系统 SHALL 为该角色写入一条可追溯的投送日志。
4. IF 目标角色在投送发起后被其他操作修改，THE 系统 SHALL 以版本比对拒绝本次投送并提示刷新重试。
5. WHERE 目标角色在当前团组之外，THE 系统 SHALL 拒绝投送并返回无权限结果。

### Requirement 5：圆桌接入与权限

**User Story:** AS 使用圆桌的一员，I want 物资投送与既有检定投送共享同一套桌面与信箱交互，so that 我不需要学习新的投递方式且看不到不属于我的内容。

#### Acceptance Criteria

1. WHEN DM 在环形桌面把某件待投送物资拖到成员头像或先点选投送物再点头像，THE 系统 SHALL 选中该成员绑定角色作为装备投送目标。
2. WHEN DM 使用发起面板的装备投送表单，THE 系统 SHALL 允许 DM 在面板内依次选择装备与目标角色并直接投送，不依赖拖拽。
3. WHEN 投送物为商店或宝藏（全桌投放），THE 系统 SHALL 通过发起面板投放而不要求选择单个座位。
4. WHILE 玩家未绑定任何角色，THE 系统 SHALL 在桌面隐藏该玩家的座位作为装备定向投送目标。
5. WHEN 玩家打开圆桌，THE 系统 SHALL 只展示发往当前账号的物资通知与该团组对玩家开放的商店。
6. WHERE 内容发往其他玩家，THE 系统 SHALL 不在当前玩家视图中展示该内容。
7. WHEN 玩家在顶栏铃铛或圆桌任务流收到新物资通知，THE 系统 SHALL 沿用既有游标增量拉取，断线重连不丢不重。

### Requirement 6：可追溯与一致性

**User Story:** AS 一名 DM，I want 每次物资流入都留下可核对的服务端记录，so that 经济账目与角色背包可以相互对账。

#### Acceptance Criteria

1. WHEN 购买、装备投送或宝藏投送发生，THE 系统 SHALL 记录发起账号、目标角色、内容摘要与发生时间。
2. WHEN 同一购买请求被重复提交，THE 系统 SHALL 依据角色卡版本比对只接受一次扣款与写入。
3. WHEN 货币结算涉及多种面额，THE 系统 SHALL 以铜币为统一结算基准并按既有面额换算规则换算。
4. WHEN 物资通知写入完成，THE 系统 SHALL 保持消息内容不可变，仅允许状态类字段回填。
