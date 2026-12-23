import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import {
  Calendar,
  ChevronRight,
  Clock,
  Coins,
  Dices,
  Inbox,
  ScrollText,
  Settings,
  Skull,
  Sparkles,
  Swords,
  TrendingUp,
  Users,
  Wrench,
} from 'lucide-react';
import gameTimeStore, { getTimeOfDay } from '@/data/gameTimeStore';
import calendarStore from '@/data/calendarStore';
import JumpCard from '@/components/roundtable/JumpCard';
import StoryNowPanel from '@/components/story/StoryNowPanel';
import { useRoundTableInbox } from '@/hooks/useRoundTableInbox';

type Tone = 'default' | 'emerald' | 'amber' | 'accent' | 'danger';

interface JumpItem {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  to: string;
  tone?: Tone;
}

const STORY_LINKS: JumpItem[] = [
  { icon: ScrollText, title: '剧情工作台', subtitle: '剧情线、场景、账本与道具投送', to: '/story' },
  { icon: Users, title: '角色卡库', subtitle: '玩家与 NPC 完整 5e 属性', to: '/characters', tone: 'emerald' },
  { icon: Swords, title: '战斗记录', subtitle: '回合、伤害与状态追踪', to: '/combat', tone: 'danger' },
  { icon: Skull, title: 'NPC 图鉴', subtitle: '怪物模板，一键投放参战', to: '/monsters', tone: 'danger' },
  { icon: Coins, title: '宝藏库', subtitle: '战利品分配与记录', to: '/inventory/treasures', tone: 'amber' },
  { icon: TrendingUp, title: '成长任务', subtitle: '审核玩家升级选择', to: '/growth-tasks', tone: 'amber' },
];

export default function NotesPage() {
  const [gameTime, setGameTime] = useState({ hour: 8, minute: 0 });
  const [calendarDate, setCalendarDate] = useState('');
  const { messages: outboxMessages } = useRoundTableInbox({ outbox: true });
  const pendingChecks = outboxMessages.filter(
    (m) => m.type === 'check_request' && m.status === 'pending',
  ).length;

  useEffect(() => {
    const updateTime = () => {
      const t = gameTimeStore.get();
      setGameTime({ hour: t.hour, minute: t.minute });
    };
    const updateCalendar = () => {
      const info = calendarStore.getDateInfo();
      const m = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][info.month - 1];
      setCalendarDate(info.isFestival ? `${m}月·${info.festivalName}` : `${m}月${info.day}日`);
    };
    updateTime();
    updateCalendar();
    const unsubTime = gameTimeStore.subscribe(updateTime);
    const unsubCal = calendarStore.subscribe(updateCalendar);
    return () => {
      unsubTime();
      unsubCal();
    };
  }, []);

  const timeStr = `${String(gameTime.hour).padStart(2, '0')}:${String(gameTime.minute).padStart(2, '0')}`;
  const timeOfDay = getTimeOfDay(gameTime.hour, gameTime.minute);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-3xl font-bold dark:text-text-dark light:text-text-light">剧情笔记</h1>
        <p className="mt-1 text-sm dark:text-text-dark-muted light:text-text-light-muted">
          剧情推进、世界设定与团队协作的统一入口
        </p>
      </header>

      {/* 核心入口：圆桌 */}
      <Link
        to="/table"
        className="group flex items-center gap-4 rounded-xl border border-primary/50 bg-gradient-to-r from-primary/20 via-accent/10 to-transparent p-4 sm:p-5 transition-all hover:scale-[1.01] hover:border-primary/70"
      >
        <div className="relative rounded-lg bg-primary/20 p-3">
          <Inbox className="h-6 w-6 text-primary" />
          {pendingChecks > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-xs font-bold text-white">
              {pendingChecks}
            </span>
          )}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold transition-colors group-hover:text-primary dark:text-text-dark light:text-text-light">
              圆桌
            </h2>
            <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] text-primary">核心场景</span>
          </div>
          <p className="truncate text-sm dark:text-text-dark-muted light:text-text-light-muted">
            {pendingChecks > 0
              ? `${pendingChecks} 条检定待玩家答复`
              : '抛送检定与战斗投送，处理成长任务和战斗外施法审批'}
          </p>
        </div>
        <ChevronRight className="ml-auto h-5 w-5 shrink-0 text-primary/70 transition-transform group-hover:translate-x-1" />
      </Link>

      {/* 顶部：当前剧情状态 */}
      <StoryNowPanel />

      {/* 快捷工具 */}
      <section className="space-y-3">
        <SectionTitle icon={Wrench} title="快捷工具" hint="时间、日历与骰子" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <JumpCard icon={Clock} title="游戏时钟" subtitle={`${timeStr} · ${timeOfDay}`} to="/clock" />
          <JumpCard icon={Calendar} title="哈普托斯历" subtitle={calendarDate || '查看日历'} to="/calendar" />
          <JumpCard icon={Dices} title="线上骰子" subtitle="d4 ~ d20" to="/dice" tone="accent" />
        </div>
      </section>

      {/* 剧情与战役 */}
      <section className="space-y-3">
        <SectionTitle icon={ScrollText} title="剧情与战役" hint="叙事、角色与战斗" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {STORY_LINKS.map((item) => (
            <JumpCard key={item.to} {...item} />
          ))}
        </div>
      </section>

      {/* 团队协作 */}
      <section className="space-y-3">
        <SectionTitle icon={Users} title="团队协作" hint="物资、创作与账号" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <JumpCard icon={Coins} title="物资与钱币" subtitle="队伍经济与经验记录" to="/inventory" tone="amber" />
          <JumpCard icon={Sparkles} title="创作工坊" subtitle="规则与内容创作" to="/workshop" />
          <JumpCard icon={Settings} title="账号绑定" subtitle="为玩家绑定角色卡" to="/settings/accounts" />
        </div>
      </section>
    </div>
  );
}

function SectionTitle({ icon: Icon, title, hint }: { icon: LucideIcon; title: string; hint?: string }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold dark:text-text-dark light:text-text-light">
      <Icon className="h-4 w-4 text-primary" />
      {title}
      {hint && <span className="text-[11px] font-normal text-gray-500">{hint}</span>}
    </h2>
  );
}
