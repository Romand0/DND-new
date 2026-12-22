// 团组制品云同步：六类纯本地数据（combat/treasure/note/battleground/calendar/gametime）的
// 通用「本地优先 + 云端异步备份」通道。写路径失败重试（有限次），读路径惰性首拉一次、
// 失败可重试；列表型条目拉取后用 mergeByIdentity 按 updatedAt 合并，防止云端旧快照回退本地新写入。
import { fetchArtifacts, putArtifact, deleteArtifact, hasToken } from '@/lib/api';

// 防抖间隔：连续保存（拖拽/批量编辑）合并为一次上传
const FLUSH_DELAY_MS = 1500;

// 上云失败重试上限：超过后放弃该条并告警（数据保留在本地，避免 401/断网时无限请求风暴）
const MAX_FLUSH_RETRIES = 5;

type PendingOp = { kind: 'put' | 'delete'; payload: unknown };
const pending = new Map<string, PendingOp>();
const retryCounts = new Map<string, number>();
let flushTimer: number | null = null;

function opKey(artifactKind: string, id: string) {
  return `${artifactKind}:${id}`;
}

function scheduleFlush() {
  if (flushTimer !== null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    flush();
  }, FLUSH_DELAY_MS);
}

/**
 * 冲刷待上传队列。final=true 时用 fetch keepalive（页面卸载场景，浏览器尽力放行完成；
 * 超过 64KB 的请求体会被浏览器拒绝，与不发持平）。
 */
export async function flush(final = false): Promise<void> {
  if (pending.size === 0) return;
  const ops = Array.from(pending.entries());
  pending.clear();
  const failed: [string, PendingOp][] = [];
  for (const [key, op] of ops) {
    const sep = key.indexOf(':');
    const artifactKind = key.slice(0, sep);
    const id = key.slice(sep + 1);
    const fetchOpts = final ? { keepalive: true } : undefined;
    try {
      if (op.kind === 'put') {
        await putArtifact(artifactKind, id, op.payload, fetchOpts);
      } else {
        await deleteArtifact(artifactKind, id, fetchOpts);
      }
      retryCounts.delete(key);
    } catch {
      const count = (retryCounts.get(key) ?? 0) + 1;
      retryCounts.set(key, count);
      if (count >= MAX_FLUSH_RETRIES) {
        retryCounts.delete(key);
        console.warn(`[artifactSync] ${key} 连续 ${MAX_FLUSH_RETRIES} 次上云失败，已放弃（本地数据不受影响）`);
      } else {
        failed.push([key, op]);
      }
    }
  }
  if (failed.length) {
    for (const [key, op] of failed) if (!pending.has(key)) pending.set(key, op);
    scheduleFlush();
  }
}

/** 队列一条制品上传（data 为整包 JSON，含 id） */
export function queueArtifactPut(artifactKind: string, id: string, data: unknown) {
  if (!hasToken()) return;
  pending.set(opKey(artifactKind, id), { kind: 'put', payload: data });
  scheduleFlush();
}

/** 队列一条制品删除 */
export function queueArtifactDelete(artifactKind: string, id: string) {
  if (!hasToken()) return;
  pending.set(opKey(artifactKind, id), { kind: 'delete', payload: '' });
  scheduleFlush();
}

// 列表型制品的已同步快照基线：kind -> (业务 id -> 条目 JSON 指纹)。
// diff 不能依赖对象引用：store 写操作原地修改缓存数组/记录对象，save() 里的 oldList 与 newList
// 指向同一批引用，引用比较会漏掉所有新建与修改（数据只写本地、从未上云）。
const syncedSnapshots = new Map<string, Map<string, string>>();

function getBaseline(artifactKind: string): Map<string, string> {
  let baseline = syncedSnapshots.get(artifactKind);
  if (!baseline) {
    baseline = new Map();
    syncedSnapshots.set(artifactKind, baseline);
  }
  return baseline;
}

function snapshotOf(item: unknown): string {
  try {
    return JSON.stringify(item) ?? '';
  } catch {
    return '';
  }
}

/**
 * diff 两个列表版本并排队同步（列表型 store 的 save() 调用）：
 * - 条目指纹与已同步基线不同或 id 新增 → PUT
 * - 基线/旧列表中有而新列表已无的 id → DELETE
 * 以条目内容指纹而非引用判断变更，兼容 store 原地修改缓存的写法。
 */
export function syncListDiff<T>(artifactKind: string, oldList: T[] | null, newList: T[], getId: (item: T) => string) {
  if (!hasToken()) return;
  const baseline = getBaseline(artifactKind);
  const nextIds = new Set<string>();
  for (const item of newList) {
    const id = getId(item);
    if (!id) continue;
    nextIds.add(id);
    const snap = snapshotOf(item);
    if (baseline.get(id) === snap) continue;
    baseline.set(id, snap);
    queueArtifactPut(artifactKind, id, item);
  }
  // 删除检测不能只看基线：刷新后基线为空，而 delete 产生新数组、oldList 仍保留被删前的完整列表
  const knownIds = new Set<string>(baseline.keys());
  for (const item of oldList ?? []) {
    const id = getId(item);
    if (id) knownIds.add(id);
  }
  for (const id of knownIds) {
    if (nextIds.has(id)) continue;
    baseline.delete(id);
    queueArtifactDelete(artifactKind, id);
  }
}

/**
 * 惰性首拉：每个 (kind, store) 组合只拉一次云端，把云端列表交给 onReplace 回调。
 * 返回 null 表示未登录/拉取失败（调用方保持本地数据）。
 * 拉取失败（401/断网）不锁定 pulled——下次 loadAll 会重试，避免设备整场会话与云端隔绝。
 *
 * onReplace 必须按合并处理、不能直接覆盖本地：云端空列表也要回调，列表型 store 借此
 * 触发本地存量补传；整体替换会把「本地刚写入尚未上云」的条目用云端旧快照抹掉。
 */
const pulled = new Set<string>();

export async function pullArtifactsOnce<T = any[]>(
  artifactKind: string,
  onReplace: (list: T) => void
): Promise<T | null> {
  if (pulled.has(artifactKind) || !hasToken()) return null;
  pulled.add(artifactKind);
  // 首拉前先把待上传队列冲出去：避免「本会话刚写入尚未上云」时拉到云端旧快照
  await flush();
  try {
    const list = await fetchArtifacts<T>(artifactKind);
    if (Array.isArray(list)) onReplace(list);
    return list;
  } catch {
    // 拉取失败解锁：下次 loadAll 重新尝试首拉
    pulled.delete(artifactKind);
    return null;
  }
}

/**
 * 按业务 id 合并本地与云端列表：updatedAt 新者胜，双方独有条目都保留。
 * - 本地刚写入尚未上云（updatedAt 较新）→ 本地胜，云端旧快照无法回退
 * - 其他设备更新的条目（云端 updatedAt 较新）→ 云端胜，跨设备同步照常生效
 * 设备间时钟偏差可能导致个别条目误判新旧，属可接受代价（同一用户的多设备场景）。
 */
export function mergeByIdentity<T>(
  local: T[],
  cloud: T[],
  getId: (item: T) => string,
  getUpdatedAt: (item: T) => number | undefined
): T[] {
  const map = new Map<string, T>();
  for (const item of local) map.set(getId(item), item);
  for (const item of cloud) {
    const id = getId(item);
    const prev = map.get(id);
    if (!prev || (getUpdatedAt(item) ?? 0) > (getUpdatedAt(prev) ?? 0)) map.set(id, item);
  }
  return [...map.values()];
}

/**
 * 拉取后合并并对账：按 mergeByIdentity 合并本地/云端，把与云端不一致的合并结果
 * （本地存量尚未上云、或本地更新时间较新的条目）重新排入 PUT 队列补传，
 * 同时刷新已同步基线，避免这些条目在下次 save 被当成未变更或重复判定。
 */
export function reconcileArtifactList<T>(
  artifactKind: string,
  local: T[],
  cloud: T[],
  getId: (item: T) => string,
  getUpdatedAt: (item: T) => number | undefined
): T[] {
  const merged = mergeByIdentity(local, cloud, getId, getUpdatedAt);
  const baseline = getBaseline(artifactKind);
  const cloudSnapshots = new Map<string, string>();
  for (const item of cloud) cloudSnapshots.set(getId(item), snapshotOf(item));
  const mergedIds = new Set<string>();
  for (const item of merged) {
    const id = getId(item);
    if (!id) continue;
    mergedIds.add(id);
    const snap = snapshotOf(item);
    baseline.set(id, snap);
    if (cloudSnapshots.get(id) === snap) continue;
    if (hasToken()) queueArtifactPut(artifactKind, id, item);
  }
  for (const id of Array.from(baseline.keys())) {
    if (!mergedIds.has(id)) baseline.delete(id);
  }
  return merged;
}

/** 团组单例制品（calendar/gametime）直接上传，id 固定 singleton */
export function queueSingletonPut(artifactKind: string, data: unknown) {
  queueArtifactPut(artifactKind, 'singleton', data);
}

// 页面卸载时若防抖窗口未到，定时器会连同队列一起销毁（写入丢失的主因）。
// 卸载钩子里用 keepalive 冲刷一次：请求在页面关闭后仍能继续完成
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    if (flushTimer !== null) {
      window.clearTimeout(flushTimer);
      flushTimer = null;
      void flush(true);
    }
  });
}
