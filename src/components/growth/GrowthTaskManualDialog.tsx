import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Plus, X } from 'lucide-react';
import type { Character } from '@/types/character';
import type { GrowthTask } from '@/types/growthTask';
import { characterStore } from '@/data/characterStore';
import { optionStore } from '@/data/optionStore';
import growthTaskStore from '@/data/growthTaskStore';
import { buildManualGrowthTaskDraft } from '@/lib/growthTaskManual';

interface Props {
  onClose: () => void;
  onCreated?: (task: GrowthTask) => void;
}

export default function GrowthTaskManualDialog(props: Props) {
  const { onClose, onCreated } = props;
  const characters = useMemo(
    () => characterStore.getAll().filter((character) => !character.isSandbox),
    [],
  );
  const [characterId, setCharacterId] = useState(characters[0]?.id ?? '');
  const [targetLevel, setTargetLevel] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const character = characters.find((entry) => entry.id === characterId) ?? null;
  const currentLevel = character ? characterStore.getEffectiveLevel(character) : 1;
  const levelOptions = Array.from({ length: Math.max(0, 20 - currentLevel) }, (_, index) => currentLevel + index + 1);

  useEffect(() => {
    if (!character) return;
    setTargetLevel(Math.min(20, Math.max(2, currentLevel + 1)));
  }, [characterId]);

  const preview = useMemo(
    () => character ? buildManualGrowthTaskDraft(character, targetLevel, optionStore.getAll()) : null,
    [character, targetLevel],
  );

  const create = async () => {
    if (!character || !preview) return;
    setBusy(true);
    setError('');
    try {
      const task = await growthTaskStore.createManual({
        characterId: character.id,
        fromLevel: Math.max(1, targetLevel - 1),
        targetLevel,
        pathVersion: `manual:${preview.path.pathVersion}`,
        pathSnapshot: preview.milestone,
        items: preview.items,
      });
      if (task) onCreated?.(task);
      onClose();
    } catch (err: any) {
      setError(err?.message || '创建手工任务失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 light:bg-black/35 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b px-4 py-3 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
          <div>
            <div className="text-sm font-bold dark:text-text-dark light:text-text-light">手工创建成长任务</div>
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">用于数据缺失补偿或特殊升级</div>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10" aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-4 py-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium dark:text-text-dark light:text-text-light">角色</span>
            <select
              value={characterId}
              onChange={(event) => setCharacterId(event.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
            >
              {characters.length === 0 && <option value="">暂无角色卡</option>}
              {characters.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}（{entry.profession?.class || '未填写职业'} · Lv.{characterStore.getEffectiveLevel(entry)}）
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium dark:text-text-dark light:text-text-light">目标等级</span>
            <select
              value={targetLevel}
              onChange={(event) => setTargetLevel(Number(event.target.value))}
              disabled={levelOptions.length === 0}
              className="w-full rounded-lg border px-3 py-2 text-sm disabled:opacity-50 dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
            >
              {levelOptions.map((level) => (
                <option key={level} value={level}>Lv.{level}</option>
              ))}
            </select>
            {levelOptions.length === 0 && (
              <span className="text-[11px] text-amber-600 dark:text-amber-400">角色已满级，无法创建升级任务。</span>
            )}
          </label>

          {preview ? (
            <div className="space-y-2 rounded-lg border p-3 dark:border-border-dark light:border-border-light">
              <div className="text-xs font-medium dark:text-text-dark light:text-text-light">将要生成的子项</div>
              <ul className="space-y-1 text-xs dark:text-text-dark light:text-text-light">
                {preview.items.map((item) => (
                  <li key={item.id} className="flex items-start gap-1.5">
                    <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-primary" />
                    <span>{item.label}{item.required ? '（必填）' : ''}</span>
                  </li>
                ))}
              </ul>
              {preview.milestone.gaps.length > 0 && (
                <div className="flex items-start gap-1.5 rounded bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>路径有 {preview.milestone.gaps.length} 处数据缺失，已转成手工补充项。</span>
                </div>
              )}
            </div>
          ) : (
            <div className="text-xs text-red-500">该角色缺少成长路径数据，无法创建。</div>
          )}

          {error && <div className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">{error}</div>}
        </div>

        <div className="sticky bottom-0 flex justify-end gap-2 border-t px-4 py-3 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
          <button type="button" onClick={onClose} className="rounded-lg border px-3 py-1.5 text-xs dark:border-border-dark light:border-border-light">
            取消
          </button>
          <button
            type="button"
            disabled={busy || !preview || levelOptions.length === 0}
            onClick={() => void create()}
            className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            创建任务
          </button>
        </div>
      </div>
    </div>
  );
}
