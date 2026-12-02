import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// 返回上一层：应用内有历史时走浏览器后退，保留筛选/滚动/团组上下文；
// 直接打开深链（location.key === 'default'）时回退到 fallback，避免退出站点。
export function useGoBack(fallback: string) {
  const navigate = useNavigate();
  const location = useLocation();

  return useCallback(() => {
    if (location.key !== 'default') {
      navigate(-1);
      return;
    }
    navigate(fallback, { replace: true });
  }, [fallback, location.key, navigate]);
}

export default useGoBack;
