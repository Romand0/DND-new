# 法术库种子数据源需求文档

## Introduction

把法术库的基础数据（玩家手册 2014 共 360 条）从「D1 全量存储」改为「仓库内版本化种子文件 + D1 增量覆盖」。种子随代码走 Git 历史，D1 只保存与种子不同的改动与自定义条目，客户端按 id 合并出统一视图。目标是修复「D1 出现任意一条后其余 359 条从视图消失」的缺陷，并让基础库具备可审计、可回滚能力。

## Glossary

- **种子（Seed）**：随仓库提交、随 Pages 构建发布的基础法术库文件 `public/spells-fallback.json`（360 条），另由 `public/spells-seed-manifest.json` 记录版本与内容哈希。
- **增量（Delta）**：D1 `spells` 表中相对于种子发生变化的记录，包含覆盖、自定义条目与墓碑。
- **覆盖（Override）**：管理员修改某条种子条目后写回 D1 的记录，`id` 与种子条目相同，`data.override=true`。
- **自定义（Custom）**：用户新建的、种子里不存在的法术条目，`id` 为随机 UUID。
- **墓碑（Tombstone）**：管理员删除某条种子条目后保留的记录，`data.deletedAt` 记录删除时间戳。
- **合并视图（Merged View）**：种子与增量按 id 合并、墓碑过滤后得到的法术列表。
- **团聚（Campaign）**：游戏团组；`campaignId` 为空表示出版物全局共享条目。

## Requirements

### Requirement 1：种子作为基础库

**User Story:** 作为站点维护者，我希望基础法术库以版本化文件随仓库发布，以便通过 Git 审计与回滚内容。

#### Acceptance Criteria

1. 系统 SHALL 从仓库内种子文件加载基础法术库。
2. 系统 SHALL 通过种子清单文件提供版本号与内容哈希。
3. WHEN 种子版本号或内容哈希与本地缓存不一致, 系统 SHALL 重新加载种子并重建合并视图。
4. 系统 SHALL 保持种子条目 id 在多次生成之间稳定。

### Requirement 2：D1 作为增量层

**User Story:** 作为管理员或团组 DM，我希望只把改动写入数据库，以便基础库更新不被旧快照遮蔽。

#### Acceptance Criteria

1. 系统 SHALL 仅将区别于种子的条目与删除标记写入 D1。
2. WHEN 站点管理员修改种子条目, 系统 SHALL 写入 `data.override=true` 且 id 等于该种子 id 的覆盖记录。
3. WHEN 团组成员新建法术, 系统 SHALL 写入带随机 id 与当前团组 id 的自定义记录。
4. WHEN 团组成员新建法术且团组 DM 要求全局共享, 系统 SHALL 由站点管理员创建 `campaignId=null` 的出版物记录。

### Requirement 3：合并视图

**User Story:** 作为使用者，我希望种子与改动合并成一份完整列表，以便看到既包含基础库又包含自定义的全部法术。

#### Acceptance Criteria

1. 系统 SHALL 按 id 合并种子与 D1 增量，覆盖记录替换同 id 的种子条目。
2. 系统 SHALL 将种子里不存在的 D1 自定义记录追加到合并结果。
3. 系统 SHALL 按 id 对合并结果去重。
4. WHEN 生成合并视图, 系统 SHALL 先过滤墓碑，再应用规则书来源与团组作用域过滤。

### Requirement 4：删除墓碑

**User Story:** 作为管理员，我希望删除的种子条目在刷新后保持删除状态，以便删除意图不被种子兜底覆盖。

#### Acceptance Criteria

1. WHEN 站点管理员删除出版物条目, 系统 SHALL 保留该 id 的记录并将删除时间戳写入 `data.deletedAt`。
2. 系统 SHALL 在合并视图中排除 id 命中墓碑的种子条目。
3. WHEN 站点管理员恢复某条种子条目, 系统 SHALL 清除该条目的墓碑标记。
4. WHEN 团组成员删除自定义条目, 系统 SHALL 从 D1 移除该自定义记录。

### Requirement 5：降级与离线

**User Story:** 作为使用者，我希望在网络或数据库不可用时仍能查看法术库，以便不中断使用。

#### Acceptance Criteria

1. IF D1 请求失败, 系统 SHALL 返回最近一次合并视图缓存。
2. IF 种子文件加载失败且 D1 返回条目, 系统 SHALL 返回 D1 增量与缓存种子合并的结果。
3. IF 种子文件与 D1 均不可用, 系统 SHALL 返回内置最小种子 `src/data/spells.json`。

### Requirement 6：兼容与迁移

**User Story:** 作为维护者，我希望现有法术 id 与角色引用继续有效，以便升级不影响既有数据。

#### Acceptance Criteria

1. 系统 SHALL 保持现有种子 id 规则不变。
2. WHEN 既有 D1 出版物记录与种子条目同 id 且内容一致, 系统 SHALL 在合并中忽略该 D1 记录并以种子为准。
3. WHEN 既有 D1 出版物记录与种子条目同 id 且内容不同, 系统 SHALL 将该 D1 记录标记为覆盖并在合并中优先生效。
4. 系统 SHALL 提供一次性核对报告，列出被删除的重复行与被标记为覆盖的行。

## Out of Scope

- 团组私有覆盖某条种子条目（同一出版条目在不同团组显示不同内容）。该能力需要复合主键，单列另立需求。
- 战斗中法术结算、机械表与流程图的改动。
- 全量替换 D1 表结构。
