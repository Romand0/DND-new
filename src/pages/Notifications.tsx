// 通知中心（DM 与玩家双端复用）：列表 / 类型过滤 / 仅未读 / 全部已读 / 点击跳转 / 偏好
// 任务型 chip 红点 = 该类型存在未完成任务（源表实时状态）；任务类消息行附「前往任务」跳转按钮
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellOff, CheckCheck, ClipboardList, Loader2, RefreshCw } from 'lucide-react';
import {
  fetchNotificationPrefs,
  fetchNotifications,
  markNotificationsRead,
  updateNotificationPrefs,
} from '@/lib/api';
import {
  NOTIFICATION_EVENT_TYPE_LABELS,
  isTaskNotificationEventType,
  type NotificationEventType,
  type NotificationItem,
  type NotificationPrefs,
} from '@/types/notification';
import { NOTIFICATION_REFRESH_EVENT } from '@/hooks/useNotificationPoll';
import { useAuth } from '@/contexts/AuthContext';

const TYPE_OPTIONS = Object.entries(NOTIFICATION_EVENT_TYPE_LABELS) as Array<[NotificationEventType, string]>;
const PAGE_LIMIT = 100;
/** 红点聚合取数上限：只需找出存在未完成任务的类型 */
const PENDING_SCAN_LIMIT = 200;

/** 任务类消息的「任务界面」：目标委托/休整活动走圆桌，成长任务走成长任务页（玩家端在圆桌 hub-growth） */
function resolveTaskRoute(eventType: NotificationEventType, isAdmin: boolean): string {
  if (eventType.startsWith('growth_task_')) {
    return isAdmin ? '/growth-tasks' : '/player/table#hub-growth';
  }
  return isAdmin ? '/table' : '/player/table';
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', { hour12: false });
}

export default function Notifications() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [pendingTypes, setPendingTypes] = useState<Set<NotificationEventType>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | NotificationEventType>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [prefsSaving, setPrefsSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      // 列表按当前筛选取数；另拉一份未按类型过滤的扫描集，聚合各任务类型的未完成状态供 chip 红点
      const [res, scan] = await Promise.all([
        fetchNotifications({
          limit: PAGE_LIMIT,
          unread: unreadOnly,
          type: typeFilter === 'all' ? undefined : typeFilter,
        }),
        fetchNotifications({ limit: PENDING_SCAN_LIMIT }),
      ]);
      setItems(res.notifications ?? []);
      const next = new Set<NotificationEventType>();
      for (const n of scan.notifications ?? []) {
        if (n.taskPending && isTaskNotificationEventType(n.eventType)) next.add(n.eventType);
      }
      setPendingTypes(next);
    } catch (e: any) {
      setError(e?.message || '加载通知失败');
    } finally {
      setLoading(false);
    }
  }, [typeFilter, unreadOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let alive = true;
    fetchNotificationPrefs()
      .then((p) => {
        if (alive) setPrefs(p);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const unread = useMemo(() => items.filter((n) => n.readAt == null).length, [items]);

  const markAll = async () => {
    try {
      await markNotificationsRead({ all: true });
      const ts = Date.now();
      setItems((prev) => (unreadOnly ? [] : prev.map((n) => (n.readAt == null ? { ...n, readAt: ts } : n))));
      window.dispatchEvent(new Event(NOTIFICATION_REFRESH_EVENT));
    } catch (e: any) {
      setError(e?.message || '全部已读失败');
    }
  };

  const openItem = async (item: NotificationItem, target?: string) => {
    if (item.readAt == null) {
      try {
        await markNotificationsRead({ ids: [item.id] });
        const ts = Date.now();
        setItems((prev) =>
          unreadOnly
            ? prev.filter((n) => n.id !== item.id)
            : prev.map((n) => (n.id === item.id ? { ...n, readAt: ts } : n))
        );
        window.dispatchEvent(new Event(NOTIFICATION_REFRESH_EVENT));
      } catch {
        // 已读失败不阻断跳转
      }
    }
    const dest = target ?? item.link;
    if (dest) navigate(dest);
  };

  const savePrefs = async (next: NotificationPrefs) => {
    setPrefs(next);
    setPrefsSaving(true);
    try {
      // 服务端 PATCH 对缺省字段回落默认值，始终提交完整偏好
      const saved = await updateNotificationPrefs({ enabled: next.enabled, mutedTypes: next.mutedTypes });
      setPrefs({ enabled: saved.enabled, mutedTypes: saved.mutedTypes });
    } catch (e: any) {
      setError(e?.message || '偏好保存失败');
    } finally {
      setPrefsSaving(false);
    }
  };

  const toggleMuted = (type: NotificationEventType) => {
    if (!prefs) return;
    const muted = new Set(prefs.mutedTypes);
    if (muted.has(type)) muted.delete(type);
    else muted.add(type);
    void savePrefs({ enabled: prefs.enabled, mutedTypes: [...muted] });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold dark:text-text-dark light:text-text-light">通知中心</h1>
          <p className="mt-1 text-sm dark:text-text-dark-muted light:text-text-light-muted">
            检定、审批、成长任务、道具投送与工坊事件统一汇总，点击通知跳转到对应页面。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs disabled:opacity-50 dark:border-border-dark light:border-border-light"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            刷新
          </button>
          <button
            type="button"
            onClick={() => void markAll()}
            disabled={unread === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs disabled:opacity-50 dark:border-border-dark light:border-border-light"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            全部已读
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setUnreadOnly((v) => !v)}
          className={`rounded-full border px-3 py-1 text-xs ${
            unreadOnly
              ? 'border-primary bg-primary/10 text-primary'
              : 'dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted'
          }`}
        >
          仅未读
        </button>
        <span className="mx-1 h-4 w-px dark:bg-border-dark light:bg-border-light" />
        <button
          type="button"
          onClick={() => setTypeFilter('all')}
          className={`rounded-full border px-3 py-1 text-xs ${
            typeFilter === 'all'
              ? 'border-primary bg-primary/10 text-primary'
              : 'dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted'
          }`}
        >
          全部类型
        </button>
        {TYPE_OPTIONS.map(([type, label]) => {
          const hasPendingTask = pendingTypes.has(type);
          return (
            <button
              key={type}
              type="button"
              onClick={() => setTypeFilter(type)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${
                typeFilter === type
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted'
              }`}
            >
              {hasPendingTask && (
                <span
                  aria-label="有未完成任务"
                  title="有未完成任务"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500"
                />
              )}
              {label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500">{error}</div>
      )}

      <div className="space-y-2">
        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border py-12 text-sm dark:border-border-dark light:border-border-light">
            <Loader2 className="h-4 w-4 animate-spin" />
            加载中...
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border py-12 text-center dark:border-border-dark light:border-border-light">
            <Bell className="h-8 w-8 dark:text-text-dark-muted light:text-text-light-muted" />
            <div className="text-sm dark:text-text-dark-muted light:text-text-light-muted">暂无通知</div>
          </div>
        ) : (
          items.map((item) => {
            const isTask = isTaskNotificationEventType(item.eventType);
            return (
              <div
                key={item.id}
                className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 transition-colors ${
                  item.readAt == null
                    ? 'border-primary/40 bg-primary/5'
                    : 'dark:border-border-dark light:border-border-light'
                } hover:bg-white/5 light:hover:bg-bg-light-3`}
              >
                <button
                  type="button"
                  onClick={() => void openItem(item)}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left"
                >
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      item.readAt == null ? 'bg-red-500' : 'bg-transparent'
                    }`}
                  />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] dark:border-border-dark light:border-border-light">
                        {NOTIFICATION_EVENT_TYPE_LABELS[item.eventType] ?? item.eventType}
                        {isTask && item.taskPending && (
                          <span
                            aria-label="未完成"
                            title="未完成"
                            className="h-1.5 w-1.5 rounded-full bg-red-500"
                          />
                        )}
                      </span>
                      <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                        {formatTime(item.createdAt)}
                      </span>
                    </span>
                    <span className="block truncate text-sm dark:text-text-dark light:text-text-light">
                      {item.summary || NOTIFICATION_EVENT_TYPE_LABELS[item.eventType] || '通知'}
                    </span>
                  </span>
                </button>
                {isTask && (
                  <button
                    type="button"
                    onClick={() => void openItem(item, resolveTaskRoute(item.eventType, isAdmin))}
                    className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition-colors hover:border-primary hover:text-primary dark:border-border-dark light:border-border-light"
                    title="前往任务界面"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    前往任务
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {items.length >= PAGE_LIMIT && (
        <div className="text-center text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
          仅显示最近 {PAGE_LIMIT} 条通知
        </div>
      )}

      <section className="space-y-3 rounded-xl border p-4 dark:border-border-dark light:border-border-light">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {prefs?.enabled === false ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            <div>
              <div className="text-sm font-medium dark:text-text-dark light:text-text-light">通知偏好</div>
              <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                关闭总开关或静音某类事件后，新事件不再写入通知；已收到的通知保留可查看。
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs?.enabled ?? true}
            disabled={!prefs || prefsSaving}
            onClick={() => prefs && void savePrefs({ enabled: !prefs.enabled, mutedTypes: prefs.mutedTypes })}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              prefs?.enabled ?? true ? 'bg-primary' : 'dark:bg-border-dark light:bg-border-light'
            }`}
            title={prefs?.enabled ?? true ? '关闭通知' : '开启通知'}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                prefs?.enabled ?? true ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {TYPE_OPTIONS.map(([type, label]) => {
            const muted = prefs?.mutedTypes.includes(type) ?? false;
            return (
              <label
                key={type}
                className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs dark:border-border-dark light:border-border-light"
              >
                <input
                  type="checkbox"
                  checked={!muted}
                  disabled={!prefs || prefsSaving || !prefs.enabled}
                  onChange={() => toggleMuted(type)}
                  className="h-3.5 w-3.5"
                />
                <span className="truncate">{label}</span>
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );
}
