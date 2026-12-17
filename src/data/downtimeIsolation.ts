// 角色级休整隔离态读取助手：从休整运行态 isolations 派生隔离角色集合。
// 供团队休息默认目标排除隔离角色（需求 11.1）；非休整耗时自动采集也经由这里写入运行态。
import downtimeRuntimeStore from '@/data/downtimeRuntimeStore';
import { recordTimeEntry } from '@/data/downtimeBudget';
import type { DowntimeTimeSource } from '@/types/story';

/** 处于隔离态的角色 id 集合 */
export function getActiveIsolatedCharacterIds(): Set<string> {
  const iso = downtimeRuntimeStore.get().isolations ?? {};
  const ids = new Set<string>();
  for (const [characterId, state] of Object.entries(iso)) {
    if (state?.isolated) ids.add(characterId);
  }
  return ids;
}

/**
 * 给隔离角色追加一条非休整耗时（休息/小时级施法自动采集）。
 * 角色未隔离、时长无效时不写入；返回是否产生写入。本地缓存同步更新并通知订阅者。
 */
export function recordIsolatedTimeEntry(
  characterId: string,
  source: DowntimeTimeSource,
  minutes: number,
  note?: string,
): boolean {
  const state = downtimeRuntimeStore.get().isolations?.[characterId];
  if (!state?.isolated) return false;
  const next = recordTimeEntry(state, source, minutes, note);
  if (next === state) return false;
  downtimeRuntimeStore.patchIsolations({ [characterId]: next });
  return true;
}
