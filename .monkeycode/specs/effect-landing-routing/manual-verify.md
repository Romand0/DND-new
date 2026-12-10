# 手动验证：effect-landing-routing（auto / hybrid / dm 三态）

> 自动化探针是 `scripts/probes/probe-effect-landing.cjs`（20/20）。本文给人做「眼见为实」的复核，分两条路：
> Track A 在浏览器控制台直接跑漏斗断言（快、可复现）；Track B 双开 DM+玩家看真实审核卡与落 HP。

## 前置

- 开发服务器在 `http://localhost:5174`（`npm run dev -- --port 5174 --strictPort`）。
- 先打开 `/combat` 点一次「沙盒试验场」，生成 proving-ground 记录（Track A 依赖它）。
- Track B 另需：管理员账号窗口1、绑定好角色的玩家账号窗口2，且该角色已学会火球术 / 圣火等法术。

## Track A：控制台数据级断言（推荐）

在 `/combat` 页面按 F12，把整段粘进 Console 回车。脚本会自动挑一个 `auto` 法术，避免依赖具体种子。

```js
(async () => {
  const combatStore = (await import('/src/data/combatStore.ts')).default;
  const { applyTurnCommit } = await import('/src/lib/turnCommitApply.ts');
  const { resolveSpellEffectLanding } = await import('/src/data/spellFlowBindingResolver.ts');

  const rec = combatStore.getAll().find(r => r.isProvingGround);
  if (!rec) throw new Error('请先点「沙盒试验场」再运行');

  combatStore.update(rec.id, {
    mode: 'simulation',
    combatants: [
      { id: 'el-pc',  name: '施法者',  isPc: true,  initiative: 10, actions: 1, bonusActions: 1, reactions: 0, currentHp: 30, maxHp: 30, movementUsed: 0, heldLeft: null, heldRight: null, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [] },
      { id: 'el-npc', name: '目标木桩', isPc: false, initiative: 5,  actions: 1, bonusActions: 1, reactions: 0, currentHp: 40, maxHp: 40, movementUsed: 0, heldLeft: null, heldRight: null, status: '', pendingAdvantageSources: [], pendingCheckModifiers: [] },
    ],
    rounds: [{}], updatedAt: Date.now(),
  });

  const getHp = () => combatStore.get(rec.id).combatants.find(c => c.id === 'el-npc').currentHp;
  const applyDamage = (e) => {
    const cur = combatStore.get(rec.id).combatants.find(c => c.id === e.targetId);
    const nhp = Math.max(0, cur.currentHp - e.amount);
    combatStore.update(rec.id, { combatants: combatStore.get(rec.id).combatants.map(c => c.id === e.targetId ? { ...c, currentHp: nhp } : c) });
    return { damage: e.amount, oldHp: cur.currentHp, newHp: nhp };
  };
  const run = (tag, op) => {
    const out = applyTurnCommit({
      record: combatStore.get(rec.id),
      request: { requestId: tag, round: 1, combatantId: 'el-pc', baseSeq: 0, action: { ops: [op] } },
      currentRound: 1, applyDamage, applyHealing: (id, a) => ({ healed: a }),
      consumeAction: () => {}, consumeBonusAction: () => {}, advanceTurn: () => {}, beginConcentration: () => {},
    });
    const row = (combatStore.get(rec.id).rounds?.[0] || {})['el-pc'] || '';
    return { tag, ok: out.ok, reason: out.reason || '', 木桩HP: getHp(), row };
  };

  const cands = ['fireball', 'burning-hands', 'sacred-flame'];
  const autoPick = cands.find(id => resolveSpellEffectLanding(id) === 'auto');
  const R = [];
  if (autoPick) R.push(run('auto', {
    kind: 'cast', spellId: autoPick, spellName: autoPick, slotLevel: 0, actionCost: null,
    targetId: 'el-npc', targetName: '目标木桩',
    effectDraft: { effectType: 'damage', amount: 20, damageType: '火焰', targets: [{ id: 'el-npc', name: '目标木桩' }] },
    roundText: '施放 ' + autoPick,
  }));
  R.push(run('dm-未finalize', {
    kind: 'cast', spellId: '__no_such_spell__', spellName: '无流程法术', slotLevel: 0, actionCost: null,
    targetId: 'el-npc', targetName: '目标木桩',
    effectDraft: { effectType: 'damage', amount: 15, damageType: '火焰', targets: [{ id: 'el-npc', name: '目标木桩' }] },
    roundText: '施放无流程法术',
  }));
  R.push(run('dm-finalize', {
    kind: 'cast', spellId: '__no_such_spell__', spellName: '无流程法术', slotLevel: 0, actionCost: null,
    targetId: 'el-npc', targetName: '目标木桩',
    effectDraft: { effectType: 'damage', amount: 15, damageType: '火焰', targets: [{ id: 'el-npc', name: '目标木桩' }], finalizedBy: 'dm' },
    roundText: '施放无流程法术',
  }));

  console.table(R.map(r => ({ tag: r.tag, ok: r.ok, reason: r.reason, 木桩HP: r.木桩HP })));
  console.log('路由: autoPick =', autoPick, '| __no_such_spell__ =', resolveSpellEffectLanding('__no_such_spell__'), '| sacred-flame =', resolveSpellEffectLanding('sacred-flame'));
  console.log('回合记录:\n' + R.map(r => `[${r.tag}] ${r.row}`).join('\n'));
})();
```

### 通过判据

| 用例 | 期望 |
|------|------|
| `auto` | `ok:true`，木桩 HP `40→20`（火焰 20 落账），记录含 `[引擎] ... -20` |
| `dm-未finalize` | `ok:false`，`reason` 含「需 DM 落地」，HP 仍 `20` |
| `dm-finalize` | `ok:true`，HP `20→5`（草稿 15 落账），记录含 `[DM 落地] ... -15` |
| 路由打印 | `__no_such_spell__ = dm`，`sacred-flame = hybrid` |

若 `autoPick` 为 `undefined`，说明种子 flow 未加载：重开一次 `/combat` 再跑。

## Track B：双开 UI，三态审核卡 + 真实落 HP

1. 窗口1 `/combat` →「沙盒试验场」→「选择PC参战」加入角色，放两个 NPC 到沙盘。
2. 设先攻（角色最高）→ 开始战斗 → 推进到该角色回合。
3. 点「战斗投送」拿房间号 `combat-<id>`。
4. 窗口2 `/player/combat` 输入房间号加入，确认顶栏房间号一致、进入「我的回合」。
5. 关闭审核窗口的「直接放行」（保持人工审核）。
6. 玩家「施法」：先放一个 `auto` 法术、再放圣火，各选木桩，结束后「结束回合并提交」。
7. 回窗口1「玩家操作审阅」卡看两行徽标：
   - auto 法术 → 「引擎结算（无需干预）」
   - 圣火 → 「引擎草稿 · 可改」（数值预填，可改）
8. 点「应用并广播」→ 木桩 HP 下降；操作日志两行分别带 `[引擎]`。

### 路由感知加测（直接放行）

9. 打开「直接放行」，再提交一条只含 `auto` 法术的回合 → 应自动入账，不弹审核卡。
10. 让角色施放一个无 flow 的伤害法术（审核卡显示「待落地（DM 结算）」即为 `dm`）并提交 → 即使开着「直接放行」，这条也转人工进审核卡；DM 在编辑器填数值 →「应用并广播」→ 记录带 `[DM 落地]`。

### dm 二次结算弹窗（用完整法术结算）

11. 对 `dm`/`hybrid` 路由的施法 op，审核卡编辑器里有「用完整法术结算」按钮；点开复用战斗施法弹窗（自动预选该法术）。
12. 弹窗内走一遍 前置/目标/检定/伤害 步骤（预览结算模式：不扣法术位、不写 castLogs、不落 HP），收尾后数值回填到编辑器（效果类型/数值/伤害类型）。
13. 若在弹窗内改换了目标，草稿目标随之切换（应用时按新目标结算）。
14. 再点「应用并广播」→ 木桩 HP 按回填数值下降，记录带 `[DM 落地]`（只落一次，无双扣）。

### 通过判据

- 三态徽标文案正确；auto/圣火应用后木桩 HP 真实下降。
- `dm` 法术在「直接放行」下仍被拦去人工（不被自动放行）。
- 来源标记 `[引擎]` / `[DM 落地]` 与操作一致。
- 「用完整法术结算」弹窗回填后应用，HP 只扣一次（预览不落账，应用才落账）。

## 已知限制

- 玩家端 `MyTurnPanel` 只暴露特定攻击 rider（如「精准攻击」），没有通用「特性」按钮，因此 `feature-use` 的 `dm` 落地在 UI 上暂不可达；验证 feature 路由走 Track A 或注册面探针。
- 战斗状态存 DM 本地（localStorage + artifact），非服务端权威；Track B 以 DM 端显示为准。

## 召唤双开验收（summon-engine）

### 准备
1. DM 端在一场「放映中」的战斗施放「魔邓肯之剑」（7 环）或「召唤林地妖精」（4 环）。
2. 玩家端用同一记录号 join 观战。

### 造兵与先攻
3. 施法结算后：沙盘在施法者邻近空格出现召唤物 token；先攻表新增同名单位并按其先攻值排序。
4. 多只召唤共享同一先攻值；token 互不重叠。

### 控制权
5. `controller=player`（PC 施法者）的召唤物轮到其回合时，玩家端可移动它，DM 端同步可见。
6. `controller=dm` 的召唤物不进玩家可操作集（仅 DM 端可动）。

### 生命周期
7. 时长到期（如之剑 10 回合）：进入该回合时召唤物自动从先攻表与沙盘移除。
8. 专注断裂（施法者失能/昏迷/死亡、专注豁免失败、主动结束维持）：随专注的召唤物一并消散。
9. DM 遣散：移除该召唤物（单只），token 与先攻列同步消失。
10. 回溯到召唤前：召唤物与其 token 一并不复存在（快照对齐）。

### 通过判据
- 造兵/落位/先攻/控制权/到期/专注联动/遣散/回溯全部与 DM 端一致，无残留孤立 token 或先攻空列。
