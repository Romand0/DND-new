// 休整计划活动 → 圆桌目标委托任务（type=task, taskCategory=downtime）投送桥。
// 纯编排层：活动独立于剧情场景，投送不携带 sceneId；投送记录写运行态，收回时清除记录并允许重投。
// 旅行检定不经过本模块，直接复用 api.sendCheckRequest。
import { assignObjectiveTask, cancelTableTask } from '@/lib/api';
import type { DowntimeActivity } from '@/types/story';
import downtimeRuntimeStore from '@/data/downtimeRuntimeStore';

export interface DowntimeDispatchItem {
  characterId: string;
  messageId: string;
}

export interface DowntimeDispatchResult {
  /** 本次成功派发的消息（characterId → messageId） */
  dispatched: DowntimeDispatchItem[];
  /** 派发失败的明细，便于逐角色重试 */
  failed: { characterId: string; error: string }[];
}

export interface DowntimeRecallResult {
  cancelled: string[];
  failed: { messageId: string; error: string }[];
}

function buildDetail(activity: DowntimeActivity): string {
  const parts: string[] = [];
  parts.push(`占用 ${activity.costDays} 天`);
  if (activity.targetText) parts.push(`目标：${activity.targetText}`);
  if (activity.checkKind) parts.push(`检定「${activity.checkKind}」${activity.dc ? ` DC ${activity.dc}` : ''}`);
  return parts.join(' · ');
}

/**
 * 把一条休整活动投送给其全部承担角色。
 * 失败隔离：单个角色失败不影响其余角色，成功项照常返回；有成功项时写投送记录。
 */
export async function dispatchDowntimeActivity(activity: DowntimeActivity): Promise<DowntimeDispatchResult> {
  const assignees = activity.assigneeCharacterIds ?? [];
  const dispatched: DowntimeDispatchItem[] = [];
  const failed: { characterId: string; error: string }[] = [];

  for (const characterId of assignees) {
    try {
      const res = await assignObjectiveTask({
        characterId,
        title: activity.label.trim() || '休整活动',
        detail: buildDetail(activity),
        reward: activity.rewardNote ?? '',
        taskCategory: 'downtime',
      });
      dispatched.push({ characterId, messageId: res.id });
    } catch (err) {
      failed.push({ characterId, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (dispatched.length > 0) {
    const prev = downtimeRuntimeStore.get().dispatches?.[activity.id]?.messageIds ?? [];
    downtimeRuntimeStore.setDispatch(activity.id, {
      messageIds: [...prev, ...dispatched.map(d => d.messageId)],
      dispatchedAt: Date.now(),
    });
  }

  return { dispatched, failed };
}

/**
 * 收回一条活动的投送任务：逐个取消圆桌任务（仅 pending 状态可撤回）。
 * 全部成功或没有待撤回任务时清除该活动的投送记录（允许整体重投）。
 */
export async function recallDowntimeActivity(activityId: string, messageIds?: string[]): Promise<DowntimeRecallResult> {
  const ids = messageIds ?? downtimeRuntimeStore.get().dispatches?.[activityId]?.messageIds ?? [];
  const cancelled: string[] = [];
  const failed: { messageId: string; error: string }[] = [];

  for (const messageId of ids) {
    try {
      await cancelTableTask(messageId);
      cancelled.push(messageId);
    } catch (err) {
      failed.push({ messageId, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (failed.length === 0) {
    downtimeRuntimeStore.clearDispatch(activityId);
  } else {
    const remaining = failed.map(f => f.messageId);
    downtimeRuntimeStore.setDispatch(activityId, {
      messageIds: remaining,
      dispatchedAt: Date.now(),
    });
  }

  return { cancelled, failed };
}
