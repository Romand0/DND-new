// 通知铃铛轮询（双端共用）：游标增量 + 退避策略，与 useRoundTableInbox 同模型
// 聚焦 3s / 页面隐藏 15s / 连续 5 次空轮询退避 10s / 新通知重置 3s
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchNotificationPoll, hasToken } from '@/lib/api';
import type { NotificationItem } from '@/types/notification';

const FOCUSED_INTERVAL_MS = 3000;
const HIDDEN_INTERVAL_MS = 15000;
const IDLE_INTERVAL_MS = 10000;
const IDLE_AFTER_EMPTY_ROUNDS = 5;
const PAGE_LIMIT = 50;
const MAX_ROUNDS = 5;

/** 通知中心页已读后广播，铃铛实例立即刷新角标（不依赖下一轮 3s 轮询） */
export const NOTIFICATION_REFRESH_EVENT = 'notifications:refresh';

interface Options {
  /** false = 停止轮询（未登录 / 页面不需要时） */
  enabled?: boolean;
  /** 首载游标基线建立后的真增量批次回调（历史未读不算新到达）；供热点铃铛消费 */
  onNewItems?: (batch: NotificationItem[]) => void;
}

interface State {
  items: NotificationItem[];
  unreadCount: number;
  /** 连续失败标记（UI 显示连接中断） */
  connectionLost: boolean;
}

export function useNotificationPoll(options: Options = {}): State & { refresh: () => void } {
  const { enabled = true, onNewItems } = options;
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [connectionLost, setConnectionLost] = useState(false);
  const cursorRef = useRef<string>('');
  const emptyRoundsRef = useRef<number>(0);
  const hiddenRef = useRef<boolean>(typeof document !== 'undefined' ? document.hidden : false);
  const fetchingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  // 回调走 ref：fetchOnce 闭包稳定，避免轮询 effect 因回调身份变化反复重建
  const onNewItemsRef = useRef<Options['onNewItems']>(onNewItems);
  onNewItemsRef.current = onNewItems;

  /** 增量拉取：循环直到不足一页（防一次增量超过 limit 漏通知） */
  const fetchOnce = useCallback(async (): Promise<number> => {
    if (fetchingRef.current || !hasToken()) return 0;
    fetchingRef.current = true;
    let received = 0;
    // 首载（游标为空）返回的整页是历史基线，只建游标不触发 onNewItems
    const isBaseline = cursorRef.current === '';
    const freshAll: NotificationItem[] = [];
    const seenLocal = new Set<string>();
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const res = await fetchNotificationPoll(cursorRef.current, PAGE_LIMIT);
        const batch = res.notifications ?? [];
        received += batch.length;
        cursorRef.current = res.cursor || cursorRef.current;
        setUnreadCount(res.unreadCount ?? 0);
        for (const n of batch) {
          if (!seenLocal.has(n.id)) {
            seenLocal.add(n.id);
            freshAll.push(n);
          }
        }
        if (batch.length > 0) {
          // 按 id 去重合并（游标回退或重复拉取兜底）
          setItems(prev => {
            const seen = new Set(prev.map(n => n.id));
            const fresh = batch.filter(n => !seen.has(n.id));
            return fresh.length > 0 ? [...prev, ...fresh] : prev;
          });
        }
        if (batch.length < PAGE_LIMIT) break;
      }
      if (!isBaseline && freshAll.length > 0) onNewItemsRef.current?.(freshAll);
      emptyRoundsRef.current = received === 0 ? emptyRoundsRef.current + 1 : 0;
      setConnectionLost(false);
    } catch {
      setConnectionLost(true);
    } finally {
      fetchingRef.current = false;
    }
    return received;
  }, []);

  /** 当前周期：隐藏 15s > 空轮退避 10s > 聚焦 3s */
  const currentInterval = useCallback((): number => {
    if (hiddenRef.current) return HIDDEN_INTERVAL_MS;
    if (emptyRoundsRef.current >= IDLE_AFTER_EMPTY_ROUNDS) return IDLE_INTERVAL_MS;
    return FOCUSED_INTERVAL_MS;
  }, []);

  const scheduleNext = useCallback((delayMs: number) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(async () => {
      if (!hasToken()) return;
      await fetchOnce();
      scheduleNext(currentInterval());
    }, delayMs);
  }, [fetchOnce, currentInterval]);

  // 轮询主循环：enabled 切换 / visibilitychange / 手动广播重排
  useEffect(() => {
    if (!enabled) {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
      return;
    }
    const onVisibility = () => {
      const nowHidden = document.hidden;
      if (hiddenRef.current && !nowHidden) {
        // 从隐藏恢复：立即拉一次 + 重置为聚焦节奏
        emptyRoundsRef.current = 0;
        fetchOnce();
      }
      hiddenRef.current = nowHidden;
      scheduleNext(0);
    };
    const onRefresh = () => {
      emptyRoundsRef.current = 0;
      fetchOnce();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(NOTIFICATION_REFRESH_EVENT, onRefresh);
    // 首次立即拉
    fetchOnce();
    scheduleNext(currentInterval());
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(NOTIFICATION_REFRESH_EVENT, onRefresh);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, fetchOnce, scheduleNext, currentInterval]);

  /** 手动刷新（已读操作后调用） */
  const refresh = useCallback(() => {
    fetchOnce();
  }, [fetchOnce]);

  return { items, unreadCount, connectionLost, refresh };
}
