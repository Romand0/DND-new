// 战斗观战广播 hook（DM 端）：CombatRecord + 沙盘 变化 → 幂等快照广播到实时房间
// 房间名 = `combat-${recordId}`；payload 结构见 types/realtime.ts CombatDeltaPayload（唯一事实源）。
// 服务端（realtime Worker）对 payload 透传，本 hook 与玩家观战页是协议两端。
// 沙盘数据在 battlegroundStore（按 sessionId 索引），棋子移动只触发它——两个 store 的变更
// 都进入同一个防抖 flush，合并为一条快照（roster/turn/board 互为整体，避免半新半旧）。
import { useEffect, useRef, useState } from 'react';
import combatStore, { getCombatInventory } from '@/data/combatStore';
import battlegroundStore from '@/data/battlegroundStore';
import { characterStore } from '@/data/characterStore';
import { CombatRoomClient } from '@/lib/combatRoomClient';
import { useAuth } from '@/contexts/AuthContext';
import type { BoardProjection, CombatDeltaPayload, CombatRosterEntry, RosterActiveFeature, RosterHandInfo, RosterInventoryItem, RosterSpellEntry, RosterSpellSlot } from '@/types/realtime';
import { TURN_TODO_TYPE_LABELS } from '@/types/combat';
import type { CombatRecord, Combatant } from '@/types/combat';
import type { HandSlot } from '@/types/character';
import { deriveFeatureActivation, deriveFeatureRole } from '@/data/featureRole';
import { resolvePoolKey, getPoolCost } from '@/data/featurePool';
import { spellStore } from '@/data/spellStore';
import { globalStatusManager } from '@/data/statusManager';
import statusLibrary from '@/data/statusLibrary';
import type { RosterStatusEntry } from '@/types/realtime';

const BROADCAST_DEBOUNCE_MS = 300;

/** 参战者活跃状态 → 投影：与 DM 侧 CombatSession 同语义（scope 'combat'）。
 *  全量透传（含 hidden 的 stealthTotal），玩家端渲染层决定默认可见性。 */
function projectStatuses(combatantId: string): RosterStatusEntry[] {
  return globalStatusManager.getActiveStatuses(combatantId, 'combat').map((s) => ({
    definitionId: s.definitionId,
    name: statusLibrary.get(s.definitionId)?.name ?? s.definitionId,
    stealthTotal: typeof s.metadata?.stealthTotal === 'number' ? s.metadata.stealthTotal : undefined,
    unseenBy: Array.isArray(s.metadata?.unseenBy) ? s.metadata.unseenBy : undefined,
  }));
}

/** 手持槽 → 投影：从战斗背包解析武器名（combatInventory 是装备变更漏斗后的真实背包） */
function projectHand(record: CombatRecord, c: Combatant, slot: HandSlot | undefined): RosterHandInfo | null {
  const equipmentId = slot?.equipmentId;
  if (!equipmentId) return null;
  const eq = getCombatInventory(record, c).find((e) => (e.childId || e.id) === equipmentId);
  return { name: eq?.name ?? '未知装备', state: slot.state };
}

/** PC 战斗背包 → 投影：武器附带攻击属性快照（角色卡 attacks 按名匹配，玩家端零解析）。
 *  NPC 无角色卡源，返回 null。攻击属性属桌面公开信息（武器可见即骰面可见）。 */
function projectInventory(record: CombatRecord, c: Combatant): RosterInventoryItem[] | null {
  if (!c.isPc) return null;
  const character = c.characterId ? characterStore.get(c.characterId) : null;
  return getCombatInventory(record, c).map((eq) => {
    const atk = character?.attacks.find((a) => a.name === eq.name) ?? null;
    return {
      childId: eq.childId || eq.id,
      name: eq.name,
      quantity: eq.quantity ?? 1,
      category: eq.category,
      magicBonus: eq.magicBonus,
      attack: atk
        ? {
            damage: atk.damage,
            damageType: atk.damageType,
            properties: atk.properties,
            subtype: atk.subtype,
            normalRange: atk.normalRange,
            maxRange: atk.maxRange,
            twoHandedDamage: atk.twoHandedDamage,
            loaded: atk.loaded,
          }
        : null,
    };
  });
}

/** PC 战斗法术位 → 投影：getCombatSpellSlotView 已含 spellSlotChanges 漏斗后的实时可用数 */
function projectSpellSlots(record: CombatRecord, c: Combatant): RosterSpellSlot[] | null {
  if (!c.isPc || !c.characterId) return null;
  const view = combatStore.getCombatSpellSlotView(record.id, c.id);
  if (!view || view.length === 0) return null;
  return view.map((s) => ({ level: s.level, label: s.label, used: s.used, max: s.max }));
}

/** PC 主动技能 → 投影：角色卡 features 按作用方式派生 + 池量漏斗实时值（玩家端按钮免解析） */
function projectActiveFeatures(record: CombatRecord, c: Combatant): RosterActiveFeature[] | null {
  if (!c.isPc || !c.characterId) return null;
  const character = characterStore.get(c.characterId);
  if (!character) return null;
  const active = (character.features ?? []).filter((f) => deriveFeatureRole(f) === 'active');
  if (active.length === 0) return null;
  const poolView = combatStore.getFeaturePoolView(record.id, c.id) ?? [];
  return active.map((f) => {
    const poolKey = resolvePoolKey(f);
    const cost = getPoolCost(f);
    const poolEntry = poolKey ? poolView.find((p) => p.featureKey === poolKey) : undefined;
    const hasPool = poolKey != null && poolEntry != null;
    return {
      name: f.name,
      description: f.description ?? '',
      activation: deriveFeatureActivation(f),
      resource: f.resource ?? (poolKey ? 'pool' : 'manual'),
      ...(hasPool
        ? {
            poolKey: poolKey!,
            poolLeft: poolEntry!.available,
            poolMax: poolEntry!.max,
            cost: Math.max(1, cost),
            disabled: poolEntry!.available < Math.max(1, cost),
          }
        : {}),
    };
  });
}

/** PC 法术 → 投影：角色卡只存法术名（cantrips + custom），按名匹配模板库取环阶/施法时间/专注标记 */
function projectSpells(c: Combatant): RosterSpellEntry[] | null {
  if (!c.isPc || !c.characterId) return null;
  const character = characterStore.get(c.characterId);
  const names = [...(character?.spells?.cantrips ?? []), ...(character?.spells?.custom ?? [])];
  if (names.length === 0) return null;
  const all = spellStore.getAll();
  const entries: RosterSpellEntry[] = [];
  for (const name of names) {
    const sp = all.find((s) => s.name === name);
    if (sp) {
      entries.push({
        id: sp.id,
        name: sp.name,
        level: sp.level ?? 0,
        castingTime: sp.castingTime ?? '',
        concentration: sp.concentration === true,
        damageType: sp.damageType,
      });
    } else {
      // 模板库缺失的记名法术仍可声明施放，DM 端按名字落表格
      entries.push({ id: `name:${name}`, name, level: -1, castingTime: '', concentration: false });
    }
  }
  return entries;
}

/** 沙盘 → 玩家投影：剔除 equipmentData（背包隐私）/moveHistory/hitRounds 等 DM 侧数据 */
export function buildBoardProjection(record: CombatRecord): BoardProjection | null {
  const bg = battlegroundStore.get(record.id);
  if (!bg) return null;
  const combatantIds = new Set(record.combatants.map((c) => c.id));
  return {
    size: bg.size,
    tokens: bg.tokens
      // 只投本记录参战者的棋子，避免历史脏 token 指向已删除参战者
      .filter((t) => combatantIds.has(t.combatantId))
      .map((t) => ({ combatantId: t.combatantId, col: t.col, row: t.row })),
    items: (bg.itemTokens ?? []).map((it) => ({ id: it.id, col: it.col, row: it.row, name: it.name })),
    painted: bg.paintedCells ?? [],
    zones: (bg.zones ?? []).map((z) => ({ id: z.id, cells: z.cells, color: z.color, label: z.label, type: z.type })),
  };
}

export function buildCombatDelta(record: CombatRecord): CombatDeltaPayload {
  const roster: CombatRosterEntry[] = record.combatants.map((c) => {
    const hasDeathSave = (c.deathSaveFailures ?? 0) > 0 || (c.deathSaveSuccesses ?? 0) > 0;
    return {
      id: c.id,
      name: c.name,
      isPc: c.isPc ?? false,
      hp: c.currentHp ?? 0,
      maxHp: c.maxHp ?? 0,
      tempHp: c.tempHp ?? 0,
      ac: c.ac ?? null,
      initiative: c.initiative,
      downed: c.isUnconscious === true,
      incapacitated: c.isIncapacitated === true,
      concentrating: c.concentration != null,
      dead: c.isDead === true,
      characterId: c.characterId ?? null,
      heldLeft: projectHand(record, c, c.heldLeft),
      heldRight: projectHand(record, c, c.heldRight),
      actions: c.actions ?? 0,
      bonusActions: c.bonusActions ?? 0,
      speed: c.speed ?? 0,
      speedModifier: c.speedModifier ?? 0,
      movementUsed: c.movementUsed ?? 0,
      dashExtraMovement: c.dashExtraMovement ?? 0,
      concentration: c.concentration
        ? { spellName: c.concentration.spellName, startedRound: c.concentration.startedRound }
        : null,
      deathSaves: hasDeathSave
        ? { failures: c.deathSaveFailures ?? 0, successes: c.deathSaveSuccesses ?? 0 }
        : null,
      todos: (record.turnTodos ?? [])
        .filter((t) => t.combatantId === c.id)
        .map((t) => ({
          name: t.name,
          typeLabel: t.type ? TURN_TODO_TYPE_LABELS[t.type] : '提醒',
          executed: t.executed,
        })),
      inventory: projectInventory(record, c),
      spellSlots: projectSpellSlots(record, c),
      activeFeatures: projectActiveFeatures(record, c),
      spells: projectSpells(c),
      statuses: projectStatuses(c.id),
      pendingReactions: (c.pendingReactions ?? []).filter((r) => !r.consumed),
      summonedBy: c.summonedBy,
      controller: c.controller,
      summonGroupId: c.summonGroupId,
    };
  });
  const turn = record.playbackState?.started
    ? {
        // 1-based 轮次（与 DM 端放映状态卡显示一致）；消费方注意 rounds 数组仍是 0-based 下标
        round: (record.playbackState.currentTurn?.round ?? 0) + 1,
        combatantId: record.playbackState.currentTurn?.combatantId ?? null,
        playback: true,
        paused: record.playbackState.paused === true,
      }
    : null;
  return {
    v: 1,
    recordId: record.id,
    title: record.title,
    at: Date.now(),
    roster,
    turn,
    board: buildBoardProjection(record),
    // 放映模式是专门投给玩家看的时刻：表格随快照下发；非放映投空（玩家端清空）
    rounds: turn ? (record.rounds ?? []) : [],
    // DM 明细通道（目标名/隐匿值等）：透传下发，玩家端默认渲染 rounds；DM 手动编辑过的格此通道为空
    roundsDm: turn ? (record.roundsDm ?? []) : [],
    // 战斗事件流（最近 50 条）：驱动玩家端回合摘要与动画
    events: (record.combatEvents ?? []).slice(-50),
  };}

export function useCombatBroadcast(record: CombatRecord | null): {
  connected: boolean;
  roomId: string | null;
  /** 暴露底层客户端：玩家操作回执等需要复用同一 WS 连接的消费方使用 */
  client: CombatRoomClient | null;
} {
  const { token, user } = useAuth();
  const [connected, setConnected] = useState(false);
  const clientRef = useRef<CombatRoomClient | null>(null);
  const [client, setClient] = useState<CombatRoomClient | null>(null);
  const debounceRef = useRef<number | null>(null);
  const recordRef = useRef<CombatRecord | null>(record);
  recordRef.current = record;

  const roomId = record ? `combat-${record.id}` : null;

  // 连接生命周期：roomId 变化（切换战斗记录）→ 重连
  useEffect(() => {
    if (!roomId || !token) {
      clientRef.current?.disconnect();
      clientRef.current = null;
      setConnected(false);
      setClient(null);
      return;
    }
    const client = new CombatRoomClient(roomId, {
      token,
      role: user?.role === 'dm' ? 'dm' : 'player',
    });
    clientRef.current = client;
    setClient(client);
    const offConn = client.onConnectionChange(setConnected);
    client.connect();
    return () => {
      offConn();
      client.disconnect();
      if (clientRef.current === client) clientRef.current = null;
    };
  }, [roomId, token, user?.role]);

  // 广播：combatStore / battlegroundStore 任一变更 → debounce → 投影 → combat.delta
  // 连接瞬断重连期间 store 变更会被 send() 丢弃（返回 false），下次任意变更自动补发；
  // 幂等快照语义下丢消息无状态损失。
  useEffect(() => {
    if (!roomId) return;
    const flush = () => {
      const current = combatStore.get(roomId.slice('combat-'.length));
      if (!current) return;
      // 玩家投影的唯一信息源是放映模式：模拟模式的实时改动不得下发。
      // 退出放映后保持最后一次放映快照，避免玩家端被模拟数据覆盖或清空。
      if (current.mode !== 'playback') return;
      const payload = buildCombatDelta(current);
      clientRef.current?.send({ t: 'combat.delta', payload });
    };
    const scheduleFlush = () => {
      if (debounceRef.current !== null) clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        flush();
      }, BROADCAST_DEBOUNCE_MS);
    };
    const unsubCombat = combatStore.subscribe(scheduleFlush);
    const unsubBoard = battlegroundStore.subscribe(scheduleFlush);
    // 状态实例存内存单例（非 store），不订阅则加/解状态永远推不出 delta
    const unsubStatus = globalStatusManager.subscribe(scheduleFlush);
    return () => {
      unsubCombat();
      unsubBoard();
      unsubStatus();
      if (debounceRef.current !== null) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [roomId]);

  return { connected, roomId, client };
}
