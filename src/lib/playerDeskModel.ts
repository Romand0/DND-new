// 玩家圆桌「桌面」主题派生纯函数（状态驱动：投送出现 / 结束清空）
import type { ObjectiveTaskPayload, TableMessage } from '@/types/roundTable';
import type { Shop } from '@/types/shop';
import type { CurrentSpectateRoom } from '@/types/roundTable';

/** 桌面「休整」主题：待完成的休整活动任务（DM 派发的 downtime 任务，玩家未标记完成） */
export function pickDowntimeDeskTasks(
  messages: TableMessage[],
  completedTaskIds: Set<string>,
): TableMessage[] {
  return messages.filter(m => {
    if (m.type !== 'task') return false;
    if (m.status !== 'pending') return false;
    if (completedTaskIds.has(m.id)) return false;
    return (m.payload as ObjectiveTaskPayload).taskCategory === 'downtime';
  });
}

export interface PlayerDeskTopics {
  combat: CurrentSpectateRoom | null;
  shops: Shop[];
  downtimeTasks: TableMessage[];
  isEmpty: boolean;
}

/** 桌面主题聚合：三类入口任一非空即非空桌面 */
export function buildPlayerDeskTopics(input: {
  currentRoom: CurrentSpectateRoom | null;
  shops: Shop[];
  downtimeTasks: TableMessage[];
}): PlayerDeskTopics {
  const { currentRoom, shops, downtimeTasks } = input;
  return {
    combat: currentRoom,
    shops,
    downtimeTasks,
    isEmpty: !currentRoom && shops.length === 0 && downtimeTasks.length === 0,
  };
}
