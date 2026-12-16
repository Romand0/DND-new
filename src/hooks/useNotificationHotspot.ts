// 热点消息状态机：hidden -> expanded(4s 自动缩回) -> docked(贴边半露，点击再展开)
// 由 NotificationBell 单例驱动（ingest 接轮询增量），无遮罩无全屏弹窗，软式插入
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { markNotificationsRead } from '@/lib/api';
import { NOTIFICATION_REFRESH_EVENT } from '@/hooks/useNotificationPoll';
import { isHotspotEventType } from '@/types/notification';
import type { NotificationItem } from '@/types/notification';

const RETRACT_DELAY_MS = 4000;
const VIBRATE_MS = 80;

export interface HotspotState {
  item: NotificationItem | null;
  expanded: boolean;
  /** docked 状态下点击重新展开 */
  expand: () => void;
  /** 标记已读并跳转 link */
  open: () => void;
  /** 关闭提示（不标已读，通知仍留在中心页） */
  dismiss: () => void;
  hoverStart: () => void;
  hoverEnd: () => void;
}

export function useNotificationHotspot(): HotspotState & { ingest: (batch: NotificationItem[]) => void } {
  const navigate = useNavigate();
  const [current, setCurrent] = useState<NotificationItem | null>(null);
  const [expanded, setExpanded] = useState(false);
  const currentRef = useRef<NotificationItem | null>(null);
  const queueRef = useRef<NotificationItem[]>([]);
  // 会话内去重：StrictMode 双挂载 / 游标回退重放时同一热点只弹一次
  const shownIdsRef = useRef<Set<string>>(new Set());
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const armTimer = useCallback(() => {
    clearTimer();
    if (currentRef.current) {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setExpanded(false);
      }, RETRACT_DELAY_MS);
    }
  }, [clearTimer]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  const promote = useCallback(() => {
    const next = queueRef.current.shift() ?? null;
    currentRef.current = next;
    setCurrent(next);
    setExpanded(next != null);
  }, []);

  /** 喂入轮询增量：过滤未读 + 热点类型 + 已展示过；同批次合并为一次振动 */
  const ingest = useCallback((batch: NotificationItem[]) => {
    const hot = batch.filter(
      (n) => n.readAt == null && isHotspotEventType(n.eventType) && !shownIdsRef.current.has(n.id),
    );
    if (hot.length === 0) return;
    for (const n of hot) shownIdsRef.current.add(n.id);
    try {
      navigator.vibrate?.(VIBRATE_MS);
    } catch {
      // 浏览器不支持振动时静默降级
    }
    const newest = hot[hot.length - 1];
    if (currentRef.current) {
      // 展开期间新热点到达：顶替为最新一条并重置缩回计时
      queueRef.current.push(...hot.filter((n) => n !== newest));
      currentRef.current = newest;
      setCurrent(newest);
      setExpanded(true);
    } else {
      queueRef.current.push(...hot);
      promote();
    }
  }, [promote]);

  const expand = useCallback(() => setExpanded(true), []);

  const open = useCallback(() => {
    const item = currentRef.current;
    if (!item) return;
    // 已读成功后广播刷新铃铛角标；失败仍导航（不阻塞用户处理）
    void markNotificationsRead({ ids: [item.id] })
      .then(() => window.dispatchEvent(new Event(NOTIFICATION_REFRESH_EVENT)))
      .catch((e) => console.error('[hotspot] mark read failed', e));
    promote();
    if (item.link) navigate(item.link);
  }, [navigate, promote]);

  const dismiss = useCallback(() => promote(), [promote]);
  const hoverStart = useCallback(() => clearTimer(), [clearTimer]);
  const hoverEnd = useCallback(() => armTimer(), [armTimer]);

  // expanded 且有当前项时重置缩回计时；hoverStart 清计时、hoverEnd 重启
  useEffect(() => {
    if (expanded && current) armTimer();
    return clearTimer;
  }, [expanded, current, armTimer, clearTimer]);

  return { item: current, expanded, expand, open, dismiss, hoverStart, hoverEnd, ingest };
}
