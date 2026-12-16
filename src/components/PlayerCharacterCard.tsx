// 玩家端「我的角色」扩充卡片：备战槽 / 持续状态 / 经验进度 等常用信息
// 纯展示组件：数据由 props 传入，不做 API 调用
import { Link } from 'react-router-dom';
import { Eye, Package, Shield, Swords } from 'lucide-react';
import type { Character, Equipment } from '@/types/character';
import type { StatusInstance } from '@/types/status';
import statusLibrary from '@/data/statusLibrary';
import { getNextLevelInfo } from '@/lib/experience';

interface Props {
  character: Character;
}

// 状态库 badgeColor → 项目语义色分组（静态映射，保证 Tailwind 类可编译）
const TONE_CLASSES: Record<string, string> = {
  danger: 'bg-danger/10 text-danger border-danger/30',
  warning: 'bg-warning/10 text-warning border-warning/30',
  success: 'bg-success/10 text-success border-success/30',
  primary: 'bg-primary/10 text-primary border-primary/30',
  accent: 'bg-accent/10 text-accent border-accent/30',
  muted: 'bg-bg-dark/60 text-text-dark-muted border-border-dark light:bg-bg-light-2 light:text-text-light-muted light:border-border-light',
};
const COLOR_TO_TONE: Record<string, keyof typeof TONE_CLASSES> = {
  red: 'danger', rose: 'danger',
  orange: 'warning', amber: 'warning', yellow: 'warning',
  green: 'success', emerald: 'success',
  sky: 'primary', cyan: 'primary', blue: 'primary',
  purple: 'accent', violet: 'accent', indigo: 'accent', pink: 'accent',
  gray: 'muted', zinc: 'muted', slate: 'muted',
};

function toneOf(color?: string): string {
  return TONE_CLASSES[(color && COLOR_TO_TONE[color]) || 'muted'];
}

export default function PlayerCharacterCard({ character }: Props) {
  const hpPercentage = character.maxHp === 0
    ? 0
    : Math.max(0, Math.min(100, (character.currentHp / character.maxHp) * 100));
  const getHpColor = () => {
    if (hpPercentage > 60) return 'bg-success';
    if (hpPercentage > 30) return 'bg-warning';
    return 'bg-danger';
  };

  const level = Math.max(
    1,
    character.level || 0,
    getNextLevelInfo(character.experience ?? 0).currentLevel,
  );
  const levelInfo = getNextLevelInfo(character.experience ?? 0);
  const proficiencyBonus =
    character.proficiencyBonus ?? 2 + Math.floor((level - 1) / 4);

  // 备战槽：childId（兼容旧 id）反查背包实例
  const findEquipped = (slotId: string | null | undefined): Equipment | null =>
    slotId
      ? (character.equipment ?? []).find((e) => (e.childId || e.id) === slotId) ?? null
      : null;
  const readiedSlots = [
    { label: '左手', item: findEquipped(character.readiedLeft) },
    { label: '右手', item: findEquipped(character.readiedRight) },
  ];

  // 持续状态：global 域持久实例（战斗结算继承），过滤已结束/已过期
  const activeStatuses: StatusInstance[] = (character.statuses ?? []).filter(
    (s) => s.isActive && (!s.expiresAt || s.expiresAt > Date.now()),
  );
  const statusGroups = [
    {
      label: '标准条件',
      items: activeStatuses.filter((s) => statusLibrary.get(s.definitionId)?.kind === 'condition'),
    },
    {
      label: '通用状态',
      items: activeStatuses.filter((s) => statusLibrary.get(s.definitionId)?.kind !== 'condition'),
    },
  ].filter((g) => g.items.length > 0);

  const statusTitle = (s: StatusInstance): string => {
    const def = statusLibrary.get(s.definitionId);
    let duration: string;
    if (s.expiresAt) {
      duration = `剩余约 ${Math.max(0, Math.ceil((s.expiresAt - Date.now()) / 60000))} 分钟`;
    } else if (s.metadata?.remainRounds) {
      duration = `原战斗内 ${s.metadata.remainRounds} 回合`;
    } else {
      duration = '持续生效（手动维持）';
    }
    return [def?.shortDescription, duration].filter(Boolean).join(' · ');
  };

  const abilityLabel: Record<string, string> = {
    strength: '力', dexterity: '敏', constitution: '体',
    intelligence: '智', wisdom: '感', charisma: '魅',
  };

  return (
    <div className="group rounded-xl border overflow-hidden transition-all hover:shadow-lg dark:bg-card-dark dark:border-border-dark dark:hover:border-primary/50 light:bg-card-light light:border-border-light light:hover:border-primary/50">
      {/* 头图：身份 + 等级 */}
      <Link to={`/player/${character.id}`} className="block">
        <div className="h-28 bg-gradient-to-br from-primary/30 via-accent/20 to-transparent relative">
          <div className="absolute bottom-3 left-4">
            <div className="text-2xl font-bold dark:text-text-dark light:text-text-light drop-shadow-lg">
              {character.name || '未命名角色'}
            </div>
            <div className="text-sm dark:text-text-dark/80 light:text-text-light/80">
              {character.race || '未知种族'} · {character.profession?.class || '未知职业'}
              {character.profession?.subclass ? ` · ${character.profession.subclass}` : ''}
            </div>
          </div>
          <div className="absolute top-3 right-3 flex items-center gap-1 px-2 py-1 rounded-full bg-black/30 text-white text-sm font-medium">
            <Shield className="w-3.5 h-3.5" />
            Lv.{level}
          </div>
        </div>
      </Link>

      <div className="p-4 space-y-4">
        {/* 经验进度：等级由经验推导 */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="dark:text-text-dark-muted light:text-text-light-muted">
              经验 {levelInfo.currentLevel >= 20 ? '（已达最高等级）' : `距 Lv.${levelInfo.nextLevel}`}
            </span>
            <span className="font-medium tabular-nums dark:text-text-dark light:text-text-light">
              {(character.experience ?? 0).toLocaleString()} XP
              {levelInfo.currentLevel < 20 && ` · 还差 ${levelInfo.expRemaining.toLocaleString()}`}
            </span>
          </div>
          <div className="h-2 rounded-full dark:bg-bg-dark light:bg-bg-light-2 overflow-hidden">
            <div
              className="h-full rounded-full transition-all bg-accent"
              style={{ width: `${levelInfo.expProgress * 100}%` }}
            />
          </div>
        </div>

        {/* 生命大条 */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <span className="dark:text-text-dark-muted light:text-text-light-muted">生命值</span>
            <span className="font-medium dark:text-text-dark light:text-text-light">
              {character.currentHp}/{character.maxHp}
              {character.tempHp > 0 && (
                <span className="ml-1 text-primary">(+{character.tempHp} 临时)</span>
              )}
            </span>
          </div>
          <div className="h-2 rounded-full dark:bg-bg-dark light:bg-bg-light-2 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${getHpColor()}`}
              style={{ width: `${hpPercentage}%` }}
            />
          </div>
        </div>

        {/* 护甲 / 速度 / 熟练 */}
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-2 rounded-lg dark:bg-bg-dark light:bg-bg-light-2">
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">护甲</div>
            <div className="font-bold dark:text-text-dark light:text-text-light">
              {character.armorClass}
            </div>
          </div>
          <div className="p-2 rounded-lg dark:bg-bg-dark light:bg-bg-light-2">
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">速度</div>
            <div className="font-bold dark:text-text-dark light:text-text-light">
              {character.speed}
            </div>
          </div>
          <div className="p-2 rounded-lg dark:bg-bg-dark light:bg-bg-light-2">
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">熟练</div>
            <div className="font-bold dark:text-text-dark light:text-text-light">
              +{proficiencyBonus}
            </div>
          </div>
        </div>

        {/* 六维调整值 */}
        <div className="grid grid-cols-6 gap-1">
          {(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const).map(
            (ability) => {
              const modifier = character.abilities?.[ability]?.modifier ?? 0;
              return (
                <div key={ability} className="text-center">
                  <div className="text-xs uppercase dark:text-text-dark-muted light:text-text-light-muted">
                    {abilityLabel[ability]}
                  </div>
                  <div className="text-sm font-bold dark:text-text-dark light:text-text-light">
                    {modifier >= 0 ? `+${modifier}` : modifier}
                  </div>
                </div>
              );
            },
          )}
        </div>

        {/* 备战槽：进战斗时自动手持 */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted">
            <Swords className="w-3.5 h-3.5" />
            备战武器
          </div>
          <div className="grid grid-cols-2 gap-2">
            {readiedSlots.map(({ label, item }) => (
              <div
                key={label}
                className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm dark:bg-bg-dark light:bg-bg-light-2"
                title={item ? `${label} · ${item.name}` : `${label} · 空`}
              >
                <span className="shrink-0 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  {label}
                </span>
                <span
                  className={`truncate font-medium ${
                    item
                      ? 'dark:text-text-dark light:text-text-light'
                      : 'dark:text-text-dark-muted light:text-text-light-muted'
                  }`}
                >
                  {item ? item.name : '空'}
                </span>
                {item && (item.quantity ?? 1) > 1 && (
                  <span className="ml-auto shrink-0 text-xs tabular-nums dark:text-text-dark-muted light:text-text-light-muted">
                    ×{item.quantity}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 持续状态：标准条件 / 通用状态徽章 */}
        {statusGroups.length > 0 ? (
          <div className="space-y-2">
            {statusGroups.map((group) => (
              <div key={group.label} className="space-y-1.5">
                <div className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted">
                  {group.label}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {group.items.map((s) => {
                    const def = statusLibrary.get(s.definitionId);
                    return (
                      <span
                        key={s.instanceId}
                        title={statusTitle(s)}
                        className={`px-2 py-0.5 rounded-full border text-xs font-medium ${toneOf(def?.ui?.badgeColor)}`}
                      >
                        {def?.name ?? s.definitionId}
                        {s.definitionId === 'exhaustion' &&
                          typeof s.metadata?.level === 'number' &&
                          ` ${s.metadata.level}级`}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
            当前无持续状态
          </div>
        )}

        {/* 入口：详情 / 背包 */}
        <div className="flex gap-2 pt-2 border-t dark:border-border-dark light:border-border-light">
          <Link
            to={`/player/${character.id}`}
            className="flex-1 text-center py-2 text-sm font-medium rounded-lg transition-colors dark:bg-bg-dark dark:hover:bg-border-dark dark:text-text-dark light:bg-bg-light-2 light:hover:bg-bg-light-3 light:text-text-light flex items-center justify-center gap-1.5"
          >
            <Eye className="w-4 h-4" />
            查看详情
          </Link>
          <Link
            to={`/player/${character.id}/inventory`}
            className="flex-1 text-center py-2 text-sm font-medium rounded-lg transition-colors dark:bg-bg-dark dark:hover:bg-border-dark dark:text-text-dark light:bg-bg-light-2 light:hover:bg-bg-light-3 light:text-text-light flex items-center justify-center gap-1.5"
          >
            <Package className="w-4 h-4" />
            背包
          </Link>
        </div>
      </div>
    </div>
  );
}
