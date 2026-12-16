// 站内通知铃铛（Navbar 双端常驻）：未读角标 + 点击进通知中心 + 热点悬浮铃铛单例宿主
// 热点逻辑挂在唯一轮询实例上（ingest 喂增量），保证页面任意时刻最多一个 HotspotBell
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useNotificationPoll } from '@/hooks/useNotificationPoll';
import { useNotificationHotspot } from '@/hooks/useNotificationHotspot';
import { useAuth } from '@/contexts/AuthContext';
import { hasAuthToken } from '@/lib/api';
import HotspotBell from '@/components/HotspotBell';

export default function NotificationBell() {
  const enabled = hasAuthToken();
  const { isAdmin } = useAuth();
  const hotspot = useNotificationHotspot();
  const { unreadCount } = useNotificationPoll({ enabled, onNewItems: hotspot.ingest });
  const navigate = useNavigate();

  if (!enabled) return null;

  const target = isAdmin ? '/notifications' : '/player/notifications';

  return (
    <>
      <button
        type="button"
        onClick={() => navigate(target)}
        className="relative p-2 rounded-lg transition-colors dark:hover:bg-white/10 dark:text-gray-300 dark:hover:text-white light:hover:bg-bg-light-2 light:text-text-light-muted light:hover:text-text-light"
        title="通知中心"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>
      <HotspotBell
        item={hotspot.item}
        expanded={hotspot.expanded}
        expand={hotspot.expand}
        open={hotspot.open}
        dismiss={hotspot.dismiss}
        hoverStart={hotspot.hoverStart}
        hoverEnd={hotspot.hoverEnd}
      />
    </>
  );
}
