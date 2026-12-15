// 剧情工作台使用指引：可折叠的 5 步上手流程，折叠状态持久化到本地。
import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ChevronDown,
  Compass,
  HelpCircle,
  LayoutList,
  LineChart,
  Route,
  Wallet,
} from 'lucide-react';

const STORAGE_KEY = 'story-guide-collapsed';

interface Step {
  icon: LucideIcon;
  title: string;
  desc: string;
}

const STEPS: Step[] = [
  { icon: Route, title: '1 · 建线', desc: '点「新建剧情线」，选主线 / 支线 / 个人线并填写概要。' },
  { icon: LayoutList, title: '2 · 编排', desc: '左侧加「章节」再「场景」；中间编辑讲述片段、DM 私记、目标与奖励。' },
  { icon: Compass, title: '3 · 定位现在', desc: '顶部「现在」条选择当前场景，带入地点与场次；全团休息在此推进时间。' },
  { icon: Wallet, title: '4 · 挂账本', desc: '右侧聚合经济账本与道具投送；场景需先保存到云端才会挂载。' },
  { icon: LineChart, title: '5 · 导入与回顾', desc: '「导入文本」批量建场景，「阅读视图」通读，「回顾」查看完成情况。' },
];

export default function StoryGuide() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      /* 存储不可用时忽略 */
    }
  }, [collapsed]);

  return (
    <section className="rounded-xl border border-primary/30 bg-primary/5">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        aria-expanded={!collapsed}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left"
      >
        <HelpCircle className="h-4 w-4 shrink-0 text-primary" />
        <span className="text-sm font-semibold text-primary">使用指引</span>
        <span className="hidden text-[11px] dark:text-gray-500 light:text-text-light-muted sm:inline">按 1 → 5 步即可完成一次剧情准备</span>
        <ChevronDown
          className={`ml-auto h-4 w-4 shrink-0 dark:text-gray-400 light:text-text-light-muted transition-transform ${collapsed ? '-rotate-90' : ''}`}
        />
      </button>
      {!collapsed && (
        <div className="grid grid-cols-1 gap-2 px-4 pb-4 sm:grid-cols-2 xl:grid-cols-5">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="rounded-lg border dark:border-border-dark/60 light:border-border-light/60 dark:bg-black/10 light:bg-bg-light-2 p-2.5">
                <div className="flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5 text-primary" />
                  <span className="text-xs font-medium dark:text-text-dark light:text-text-light">{step.title}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed dark:text-text-dark-muted light:text-text-light-muted">
                  {step.desc}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
