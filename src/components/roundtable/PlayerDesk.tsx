// 玩家圆桌「桌面」：呈现当前主题（战斗 / 商店 / 休整期入口 / 休整活动任务），由 DM 投送状态派生。
// 休整期入口：按角色邀请派生；「今日剩余可用时间」用本地游戏时钟实时计算（X 时 X 分）。
import { useEffect, useState } from 'react';
import type { BoundCharacterInfo, CurrentSpectateRoom, ObjectiveTaskPayload, TableMessage } from '@/types/roundTable';
import type { Shop } from '@/types/shop';
import { Swords, ShoppingBag, BedDouble, ChevronRight, Eye, Inbox, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import ShopCard from './ShopCard';
import { buildPlayerDeskTopics, type DowntimeDeskInvite } from '@/lib/playerDeskModel';
import { remainingUsableMinutes, formatHoursMinutes, todayNonDowntimeMinutes } from '@/data/downtimeBudget';
import gameTimeStore from '@/data/gameTimeStore';

interface Props {
  currentRoom: CurrentSpectateRoom | null;
  shops: Shop[];
  /** 待完成的休整活动任务（taskCategory=downtime） */
  downtimeTasks: TableMessage[];
  /** 按角色投送的休整期入口邀请 */
  downtimeInvites: DowntimeDeskInvite[];
  characters: BoundCharacterInfo[];
  onPurchased?: (message: string) => void;
}

const sectionCls = 'rounded-xl border p-3 sm:p-4 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light';
const titleCls = 'flex items-center gap-2 text-sm font-bold dark:text-text-dark light:text-text-light';

function taskOf(msg: TableMessage): ObjectiveTaskPayload {
  return msg.payload as ObjectiveTaskPayload;
}

export default function PlayerDesk({ currentRoom, shops, downtimeTasks, downtimeInvites, characters, onPurchased }: Props) {
  // 实时剩余时间：订阅本地游戏时钟；30s 兜底 tick 覆盖云端条目更新
  const [clock, setClock] = useState(() => gameTimeStore.get());
  useEffect(() => {
    const unsub = gameTimeStore.subscribe(() => setClock(gameTimeStore.get()));
    const timer = setInterval(() => setClock(gameTimeStore.get()), 30000);
    return () => { unsub(); clearInterval(timer); };
  }, []);

  const topics = buildPlayerDeskTopics({ currentRoom, shops, downtimeTasks, downtimeInvites });
  const isEmpty = topics.isEmpty;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold dark:text-text-dark light:text-text-light">
            当前主题
          </h2>
          <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
            DM 投送后出现，结束时自动清空
          </p>
        </div>
      </div>

      {isEmpty ? (
        <div className={`${sectionCls} py-10 text-center`}>
          <Inbox className="mx-auto h-10 w-10 opacity-40 dark:text-text-dark-muted light:text-text-light-muted" />
          <div className="mt-3 text-sm dark:text-text-dark-muted light:text-text-light-muted">
            暂无主题。DM 投送战斗、开放商店或投送休整期入口后会出现在这里
          </div>
        </div>
      ) : (
        <>
          {currentRoom && (
            <section className={sectionCls}>
              <div className="flex items-center justify-between gap-2">
                <div className={titleCls}>
                  <Swords className="h-4 w-4 text-red-400" /> 战斗
                </div>
                <Link
                  className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary/90"
                  to={`/player/spectate?room=${encodeURIComponent(currentRoom.roomId)}`}
                >
                  <Eye className="h-3.5 w-3.5" /> 进入战斗观战
                </Link>
              </div>
              <div className="mt-2 flex items-center gap-2 text-sm dark:text-text-dark light:text-text-light">
                <span className="font-medium">{currentRoom.title}</span>
                <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">进行中</span>
              </div>
            </section>
          )}

          {shops.length > 0 && (
            <section className={sectionCls}>
              <div className={titleCls}>
                <ShoppingBag className="h-4 w-4 text-emerald-400" /> 商店
                <span className="ml-1 text-[11px] font-normal dark:text-text-dark-muted light:text-text-light-muted">
                  {shops.length} 家开放中
                </span>
              </div>
              <div className="mt-3 space-y-3">
                {shops.map(shop => (
                  <ShopCard key={shop.id} shop={shop} characters={characters} onPurchased={onPurchased} />
                ))}
              </div>
            </section>
          )}

          {downtimeInvites.length > 0 && (
            <section className={sectionCls}>
              <div className="flex items-center justify-between gap-2">
                <div className={titleCls}>
                  <BedDouble className="h-4 w-4 text-sky-400" /> 休整期入口
                  <span className="ml-1 text-[11px] font-normal dark:text-text-dark-muted light:text-text-light-muted">
                    {downtimeInvites.length} 名角色受邀
                  </span>
                </div>
                <Link
                  className="flex items-center gap-1 text-xs text-primary hover:underline"
                  to="/player/downtime"
                >
                  进入休整期 <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="mt-3 space-y-2">
                {downtimeInvites.map(inv => {
                  const state = { timerDays: inv.timerDays, entries: inv.entries };
                  const remaining = remainingUsableMinutes(clock.hour, clock.minute, todayNonDowntimeMinutes(state));
                  return (
                    <div key={inv.characterId} className="rounded-lg border p-2.5 dark:border-border-dark light:border-border-light">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium dark:text-text-dark light:text-text-light">{inv.characterName}</span>
                        <span className="flex shrink-0 items-center gap-1 text-xs text-amber-500" title="在该额度内安排时间不影响当日工日结算">
                          <Clock className="h-3.5 w-3.5" />
                          今日剩余可用 {formatHoursMinutes(remaining)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {downtimeTasks.length > 0 && (
            <section className={sectionCls}>
              <div className="flex items-center justify-between gap-2">
                <div className={titleCls}>
                  <BedDouble className="h-4 w-4 text-sky-400" /> 休整
                  <span className="ml-1 text-[11px] font-normal dark:text-text-dark-muted light:text-text-light-muted">
                    {downtimeTasks.length} 项活动
                  </span>
                </div>
                <Link
                  className="flex items-center gap-1 text-xs text-primary hover:underline"
                  to="/player/downtime"
                >
                  去休整期 <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="mt-3 space-y-2">
                {downtimeTasks.map(msg => {
                  const task = taskOf(msg);
                  return (
                    <div key={msg.id} className="rounded-lg border p-2.5 dark:border-border-dark light:border-border-light">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium dark:text-text-dark light:text-text-light">{task.title}</span>
                        <span className="shrink-0 text-[11px] dark:text-text-dark-muted light:text-text-light-muted">{task.characterName}</span>
                      </div>
                      {task.detail && (
                        <p className="mt-1 text-xs whitespace-pre-line dark:text-text-dark-muted light:text-text-light-muted">{task.detail}</p>
                      )}
                      {task.reward && (
                        <p className="mt-1 text-xs text-amber-500">报酬：{task.reward}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
