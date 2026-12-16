// 全团短休结算：为每名角色选择花费的生命骰数量，确认后统一掷骰、恢复生命并扣减生命骰。
import { useEffect, useMemo, useState } from 'react';
import { HeartPulse, X } from 'lucide-react';
import type { Character } from '@/types/character';
import { characterStore } from '@/data/characterStore';
import { songOfRestBonusSidesForRest, canHearSongOfRest } from '@/data/restService';

interface Props {
  onClose: () => void;
  onConfirm: (spend: Record<string, number>) => void;
}

function dieSides(type: string | undefined): number {
  const matched = String(type ?? '').match(/d(\d+)/i);
  const sides = matched ? parseInt(matched[1], 10) : 0;
  return [4, 6, 8, 10, 12, 20].includes(sides) ? sides : 0;
}

function availableHitDice(char: Character): number {
  const total = Math.max(0, char.hitDice?.total ?? 0);
  const used = Math.max(0, char.hitDice?.used ?? 0);
  return Math.max(0, total - used);
}

export default function ShortRestDialog({ onClose, onConfirm }: Props) {
  const [chars, setChars] = useState<Character[]>(() => characterStore.getAllVisible());
  const [spend, setSpend] = useState<Record<string, number>>({});

  useEffect(() => {
    setChars(characterStore.getAllVisible());
  }, []);

  const rows = useMemo(
    () => chars.map(char => ({ char, available: availableHitDice(char), sides: dieSides(char.hitDice?.type) })),
    [chars]
  );

  const songSides = useMemo(
    () => songOfRestBonusSidesForRest(chars.map(char => char.id)),
    [chars]
  );

  const totalDice = rows.reduce((sum, row) => sum + (spend[row.char.id] ?? 0), 0);

  function setCount(id: string, value: number, available: number) {
    const clamped = Math.max(0, Math.min(available, Math.floor(Number.isFinite(value) ? value : 0)));
    setSpend(prev => ({ ...prev, [id]: clamped }));
  }

  function handleConfirm() {
    const cleaned: Record<string, number> = {};
    for (const row of rows) {
      const count = spend[row.char.id] ?? 0;
      if (count > 0) cleaned[row.char.id] = count;
    }
    onConfirm(cleaned);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 light:bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl space-y-3 rounded-xl border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-card-light p-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold dark:text-text-dark light:text-text-light">
            <HeartPulse className="w-4 h-4 text-primary" /> 短休（全团 +1 时）
          </h3>
          <button onClick={onClose}><X className="w-4 h-4 dark:text-gray-400 light:text-text-light-muted" /></button>
        </div>

        <p className="text-[11px] dark:text-gray-500 light:text-text-light-muted">
          短休推进 1 小时并恢复短休资源。可为每名角色花费生命骰恢复生命值：每颗掷生命骰并加上体质调整值，确认后统一结算。
        </p>

        {rows.length === 0 ? (
          <p className="rounded-lg border dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 px-3 py-4 text-center text-xs dark:text-gray-500 light:text-text-light-muted">
            当前没有可见角色
          </p>
        ) : (
          <div className="max-h-[50vh] space-y-1.5 overflow-y-auto">
            <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 px-1 text-[11px] dark:text-gray-500 light:text-text-light-muted">
              <span>角色</span>
              <span className="text-right">生命</span>
              <span className="text-right">可用生命骰</span>
              <span className="text-right">花费</span>
            </div>
            {rows.map(({ char, available, sides }) => {
              const currentHp = Math.max(0, char.currentHp ?? 0);
              const maxHp = Math.max(0, char.maxHp ?? 0);
              const conMod = char.abilities?.constitution?.modifier ?? 0;
              const count = spend[char.id] ?? 0;
              const songBonus = count > 0 && songSides > 0 && canHearSongOfRest(char.id);
              return (
                <div
                  key={char.id}
                  className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 rounded-lg border dark:border-border-dark/70 light:border-border-light/70 dark:bg-black/20 light:bg-bg-light-2 px-2 py-1.5"
                >
                  <span className="flex min-w-0 items-center gap-1 truncate text-xs font-medium dark:text-text-dark light:text-text-light">
                    <span className="truncate">{char.name}</span>
                    {songBonus && (
                      <span
                        className="shrink-0 rounded bg-primary/15 px-1 py-0.5 text-[10px] text-primary"
                        title={`可听见吟游诗人演奏，额外恢复 +1d${songSides}`}
                      >
                        休憩曲 +1d{songSides}
                      </span>
                    )}
                  </span>
                  <span className="text-right text-xs dark:text-gray-300 light:text-text-light">{currentHp}/{maxHp}</span>
                  <span className="text-right text-xs dark:text-gray-400 light:text-text-light-muted">
                    {available}/{Math.max(0, char.hitDice?.total ?? 0)}
                    <span className="ml-1 dark:text-gray-500 light:text-text-light-muted">(d{sides || '?'})</span>
                  </span>
                  <div className="flex items-center justify-end gap-1">
                    <input
                      type="number"
                      min={0}
                      max={available}
                      value={count}
                      disabled={available === 0 || sides === 0}
                      onChange={e => setCount(char.id, Number(e.target.value), available)}
                      className="w-14 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 px-2 py-1 text-center text-xs dark:text-text-dark light:text-text-light focus:border-primary outline-none disabled:opacity-40"
                      title={sides ? `每颗：d${sides} ${conMod >= 0 ? '+' : ''}${conMod}` : '该角色未设置生命骰'}
                    />
                    {available > 0 && sides > 0 && (
                      <button
                        type="button"
                        onClick={() => setCount(char.id, available, available)}
                        className="rounded-md border dark:border-border-dark light:border-border-light px-1.5 py-0.5 text-[11px] dark:text-gray-400 light:text-text-light-muted hover:border-primary/60 hover:text-primary"
                        title="全部花费"
                      >
                        全用
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between border-t dark:border-border-dark/70 light:border-border-light/70 pt-2">
          <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted">
            共花费 {totalDice} 颗生命骰
          </span>
          <div className="flex gap-2">
            <button
              className="rounded-lg border dark:border-border-dark light:border-border-light px-2 py-1 text-xs hover:border-primary/60 hover:text-primary transition-colors"
              onClick={onClose}
            >
              取消
            </button>
            <button
              className="rounded-lg border border-primary/60 bg-primary/10 px-2 py-1 text-xs text-primary hover:bg-primary/20 transition-colors"
              onClick={handleConfirm}
            >
              结算短休
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
