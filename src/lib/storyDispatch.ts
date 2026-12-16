// 休整计划活动 → 圆桌目标委托任务（type=task, taskCategory=downtime）投送桥。
// 纯编排层：只负责把一条计划活动按其承担角色逐个派发，并返回成功/失败明细；落库与回填由页面调用方完成。
// 旅行检定不经过本模块，直接复用 api.sendCheckRequest。
import { assignObjectiveTask } from '@/lib/api';
import type { StoryDowntimeActivity, StoryScene } from '@/types/story';

export interface DowntimeDispatchItem {
  characterId: string;
  messageId: string;
}

export interface DowntimeDispatchResult {
  /** 本次成功派发的消息（characterId → messageId） */
  dispatched: DowntimeDispatchItem[];
  /** 派发失败的明细，便于逐角色重试 */
  failed: { characterId: string; error: string }[];
  /** 活动已派发过（taskMessageIds 非空），整条跳过 */
  skipped: boolean;
}

function buildDetail(scene: StoryScene, activity: StoryDowntimeActivity): string {
  const parts: string[] = [];
  if (scene.title) parts.push(`场景：${scene.title}`);
  parts.push(`占用 ${activity.costDays} 天`);
  if (activity.checkKind) parts.push(`检定「${activity.checkKind}」${activity.dc ? ` DC ${activity.dc}` : ''}`);
  return parts.join(' · ');
}

/**
 * 把一条休整活动投送给其全部承担角色。
 * 幂等：activity.taskMessageIds 非空即视为已派发，整条跳过。
 * 失败隔离：单个角色失败不影响其余角色，成功项照常返回。
 */
export async function dispatchDowntimeActivity(
  scene: StoryScene,
  activity: StoryDowntimeActivity,
): Promise<DowntimeDispatchResult> {
  if ((activity.taskMessageIds ?? []).length > 0) {
    return { dispatched: [], failed: [], skipped: true };
  }

  const assignees = activity.assigneeCharacterIds ?? [];
  const dispatched: DowntimeDispatchItem[] = [];
  const failed: { characterId: string; error: string }[] = [];

  for (const characterId of assignees) {
    try {
      const res = await assignObjectiveTask({
        characterId,
        title: activity.label.trim() || '休整活动',
        detail: buildDetail(scene, activity),
        reward: activity.rewardNote ?? '',
        taskCategory: 'downtime',
        sceneId: scene.id,
      });
      dispatched.push({ characterId, messageId: res.id });
    } catch (err) {
      failed.push({ characterId, error: err instanceof Error ? err.message : String(err) });
    }
  }

  return { dispatched, failed, skipped: false };
}
