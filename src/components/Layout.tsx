import { Outlet, useLocation } from 'react-router-dom';
import Navbar from './Navbar';
import SyncButton from './SyncButton';
import { useAuth } from '@/contexts/AuthContext';

// SyncButton 只在角色列表 / 角色详情 / 主页出现，其余页面一律不展示
const SHOW_SYNC_BUTTON_PATHS: RegExp[] = [
  /^\/$/, // 前厅主页
  /^\/c\/[^/]+\/home(?:\/.*)?$/, // 团组内主页（DM/玩家主页壳内置 Layout）
  /^\/characters$/, // 角色列表
  /^\/characters\/[^/]+$/, // 角色详情
];

export default function Layout() {
  const { user, isAdmin } = useAuth();
  const location = useLocation();

  const showSyncButton = SHOW_SYNC_BUTTON_PATHS.some((re) => re.test(location.pathname));

  // 调试:确认 AuthContext 状态

  return (
    <div className="min-h-screen dark:bg-bg-dark light:bg-bg-light overflow-x-hidden">
      <Navbar variant={isAdmin ? 'dm' : 'player'} />
      <main className="pt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <Outlet />
        </div>
      </main>
      {showSyncButton && <SyncButton />}
    </div>
  );
}
