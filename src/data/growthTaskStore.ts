// 角色成长任务本地缓存 + 云端同步。
// 生成/提交都是「本地先落、云端幂等合并」：离线时任务仍可见，联网后按唯一键收敛。
import type { Character } from '@/types/character';
import type {
  GrowthTask,
  GrowthTaskChoices,
  GrowthTaskDraft,
} from '@/types/growthTask';
import { scopedKey, getCampaignId } from '@/data/campaignScope';
import { optionStore } from '@/data/optionStore';
import { buildGrowthPath } from '@/lib/growthPath';
import { planGrowthTasks } from '@/lib/growthTaskRules';
import * as api from '@/lib/api';

const STORAGE_KEY = 'DND-growth-tasks';
const storageKey = () => scopedKey(STORAGE_KEY);

let listeners: (() => void)[] = [];

function notify(): void {
  listeners.forEach((listener) => listener());
}

function normalizeTask(raw: any): GrowthTask | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
  if (typeof raw.characterId !== 'string' || typeof raw.targetLevel !== 'number') return null;
  return {
    id: raw.id,
    campaignId: typeof raw.campaignId === 'string' ? raw.campaignId : getCampaignId(),
    characterId: raw.characterId,
    characterName: typeof raw.characterName === 'string' ? raw.characterName : undefined,
    assignedUserId: typeof raw.assignedUserId === 'string' ? raw.assignedUserId : null,
    sceneId: typeof raw.sceneId === 'string' ? raw.sceneId : null,
    fromLevel: typeof raw.fromLevel === 'number' ? raw.fromLevel : Math.max(0, raw.targetLevel - 1),
    targetLevel: raw.targetLevel,
    status: typeof raw.status === 'string' ? raw.status : 'open',
    triggerSource: raw.triggerSource === 'manual' || raw.triggerSource === 'import' || raw.triggerSource === 'correction' ? raw.triggerSource : 'auto',
    pathVersion: typeof raw.pathVersion === 'string' ? raw.pathVersion : '',
    pathSnapshot: raw.pathSnapshot && typeof raw.pathSnapshot === 'object' ? raw.pathSnapshot : { level: raw.targetLevel, proficiencyBonus: 2, classFeatures: [], subclassFeatures: [], gaps: [] },
    items: Array.isArray(raw.items) ? raw.items : [],
    choices: raw.choices && typeof raw.choices === 'object' ? raw.choices : {},
    baseUpdatedAt: typeof raw.baseUpdatedAt === 'number' ? raw.baseUpdatedAt : 0,
    submittedAt: typeof raw.submittedAt === 'number' ? raw.submittedAt : null,
    reviewerId: typeof raw.reviewerId === 'string' ? raw.reviewerId : null,
    reviewedAt: typeof raw.reviewedAt === 'number' ? raw.reviewedAt : null,
    reviewNote: typeof raw.reviewNote === 'string' ? raw.reviewNote : null,
    createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : 'local',
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  } as GrowthTask;
}

function load(): GrowthTask[] {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeTask).filter((task): task is GrowthTask => task !== null);
  } catch {
    return [];
  }
}

function save(tasks: GrowthTask[]): void {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(tasks));
  } catch {
    // localStorage 不可用时保持内存内状态即可，不阻塞页面
  }
  notify();
}

function taskKey(task: Pick<GrowthTask, 'characterId' | 'targetLevel' | 'pathVersion'>): string {
  return `${task.characterId}|${task.targetLevel}|${task.pathVersion}`;
}

function mergeTasks(incoming: GrowthTask[]): void {
  const current = load();
  const byKey = new Map(current.map((task) => [taskKey(task), task]));
  for (const task of incoming) byKey.set(taskKey(task), task);
  save([...byKey.values()].sort((a, b) => a.targetLevel - b.targetLevel || a.createdAt - b.createdAt));
}

function replaceTask(task: GrowthTask): void {
  const current = load();
  const index = current.findIndex((entry) => entry.id === task.id);
  if (index === -1) current.push(task);
  else current[index] = task;
  save(current);
}

async function syncGenerated(characterId: string, drafts: GrowthTaskDraft[]): Promise<void> {
  if (drafts.length === 0) return;
  try {
    const remote = await api.generateGrowthTasks(characterId, drafts);
    if (Array.isArray(remote)) mergeTasks(remote);
  } catch (error) {
    // 离线或未部署 growth-tasks API 时保留本地草稿，下次刷新由云端幂等收敛
    console.warn('[growthTaskStore] 云端生成失败，保留本地任务:', error);
  }
}

/** 有效等级提升后补齐目标等级任务（同步返回本地草稿，云端异步收敛）。 */
function generateForCharacter(character: Character, fromLevel: number, toLevel: number): GrowthTask[] {
  if (character.isSandbox || !Number.isFinite(fromLevel) || !Number.isFinite(toLevel) || toLevel <= fromLevel) return [];
  const options = optionStore.getAll();
  if (!Array.isArray(options) || options.length === 0) return [];
  const path = buildGrowthPath(character, options);
  const existing = load()
    .filter((task) => task.characterId === character.id)
    .map((task) => ({ targetLevel: task.targetLevel, pathVersion: task.pathVersion, status: task.status }));
  const drafts = planGrowthTasks({ path, fromLevel, toLevel, existing });
  if (drafts.length === 0) return [];

  const now = Date.now();
  const localTasks: GrowthTask[] = drafts.map((draft) => ({
    id: crypto.randomUUID(),
    campaignId: getCampaignId(),
    characterId: character.id,
    assignedUserId: null,
    sceneId: null,
    fromLevel: draft.fromLevel,
    targetLevel: draft.targetLevel,
    status: 'open',
    triggerSource: draft.triggerSource,
    pathVersion: draft.pathVersion,
    pathSnapshot: draft.pathSnapshot,
    items: draft.items,
    choices: {},
    baseUpdatedAt: character.updatedAt ?? now,
    submittedAt: null,
    reviewerId: null,
    reviewedAt: null,
    reviewNote: null,
    createdBy: 'local',
    createdAt: now,
    updatedAt: now,
  }));
  save([...load(), ...localTasks]);
  void syncGenerated(character.id, drafts);
  return localTasks;
}

function getAll(): GrowthTask[] {
  return load().slice().sort((a, b) => a.targetLevel - b.targetLevel || a.createdAt - b.createdAt);
}

function get(id: string): GrowthTask | null {
  return load().find((task) => task.id === id) ?? null;
}

function getForCharacter(characterId: string): GrowthTask[] {
  return getAll().filter((task) => task.characterId === characterId);
}

async function refresh(): Promise<GrowthTask[]> {
  try {
    const remote = await api.fetchGrowthTasks();
    if (Array.isArray(remote)) mergeTasks(remote);
  } catch (error) {
    console.warn('[growthTaskStore] 云端刷新失败，使用本地缓存:', error);
  }
  return getAll();
}

function saveChoicesLocal(id: string, choices: GrowthTaskChoices): GrowthTask | null {
  const current = get(id);
  if (!current) return null;
  if (current.status !== 'open' && current.status !== 'in_progress' && current.status !== 'rejected') return current;
  const next: GrowthTask = {
    ...current,
    choices,
    status: 'in_progress',
    updatedAt: Date.now(),
  };
  replaceTask(next);
  return next;
}

async function saveChoices(id: string, choices: GrowthTaskChoices): Promise<GrowthTask | null> {
  const local = saveChoicesLocal(id, choices);
  if (!local) return null;
  try {
    const remote = await api.updateGrowthTaskChoices(id, choices);
    if (remote) replaceTask(remote);
  } catch (error) {
    console.warn('[growthTaskStore] 保存选择失败，保留本地草稿:', error);
  }
  return local;
}

async function submit(id: string): Promise<GrowthTask | null> {
  const current = get(id);
  if (!current) return null;
  const local: GrowthTask = { ...current, status: 'review', submittedAt: Date.now(), updatedAt: Date.now() };
  replaceTask(local);
  try {
    const remote = await api.submitGrowthTask(id);
    if (remote) replaceTask(remote);
  } catch (error) {
    console.warn('[growthTaskStore] 提交失败，保留本地待审状态:', error);
    throw error;
  }
  return get(id);
}

async function withdraw(id: string): Promise<GrowthTask | null> {
  const current = get(id);
  if (!current) return null;
  const local: GrowthTask = { ...current, status: 'in_progress', submittedAt: null, updatedAt: Date.now() };
  replaceTask(local);
  try {
    const remote = await api.withdrawGrowthTask(id);
    if (remote) replaceTask(remote);
  } catch (error) {
    console.warn('[growthTaskStore] 撤回失败，保留本地编辑状态:', error);
  }
  return get(id);
}

async function createManual(input: api.CreateManualGrowthTaskInput): Promise<GrowthTask | null> {
  const remote = await api.createManualGrowthTask<GrowthTask>(input);
  if (remote) replaceTask(remote);
  return remote ?? null;
}

async function createCorrection(input: api.CreateCorrectionGrowthTaskInput): Promise<GrowthTask | null> {
  const remote = await api.createCorrectionGrowthTask<GrowthTask>(input);
  if (remote) replaceTask(remote);
  for (const id of input.sourceTaskIds ?? []) {
    const previous = get(id);
    if (previous) replaceTask({ ...previous, status: 'cancelled', updatedAt: Date.now() });
  }
  return remote ?? null;
}

async function approve(id: string, force = false): Promise<api.GrowthTaskApproveResult | null> {
  const result = await api.approveGrowthTask(id, force);
  if (result?.task) replaceTask(result.task);
  return result;
}

async function reject(id: string, note: string): Promise<GrowthTask | null> {
  const remote = await api.rejectGrowthTask<GrowthTask>(id, note);
  if (remote) replaceTask(remote);
  return remote ?? null;
}

async function cancel(id: string): Promise<GrowthTask | null> {
  const remote = await api.cancelGrowthTask<GrowthTask>(id);
  if (remote) replaceTask(remote);
  return remote ?? null;
}

function subscribe(listener: () => void): () => void {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter((entry) => entry !== listener);
  };
}

function reset(): void {
  save([]);
}

export const growthTaskStore = {
  getAll,
  get,
  getForCharacter,
  generateForCharacter,
  refresh,
  saveChoices,
  submit,
  withdraw,
  createManual,
  createCorrection,
  approve,
  reject,
  cancel,
  subscribe,
  reset,
};

export default growthTaskStore;
