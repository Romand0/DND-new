import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react';
import type { AbilityKey, Character } from '@/types/character';
import type { GrowthTask } from '@/types/growthTask';
import type { GrowthTaskApproveResult, GrowthTaskPreviewResult } from '@/lib/api';
import { characterStore } from '@/data/characterStore';
import growthTaskStore from '@/data/growthTaskStore';
import * as api from '@/lib/api';
import { diffCharacter } from '@/lib/characterDiff';
import type { CharacterDiffRow } from '@/types/changeRequest';

interface Props {
  task: GrowthTask;
  onClose: () => void;
  onChanged?: () => void;
}

const ABILITY_LABELS: Record<AbilityKey, string> = {
  strength: '力量',
  dexterity: '敏捷',
  constitution: '体质',
  intelligence: '智力',
  wisdom: '感知',
  charisma: '魅力',
};

export default function GrowthTaskReview(props: Props) {
  const { task, onClose, onChanged } = props;
  const [character, setCharacter] = useState<Character | null>(() => characterStore.get(task.characterId));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GrowthTaskApproveResult | null>(null);
  const [preview, setPreview] = useState<GrowthTaskPreviewResult | null>(null);
  const [diffRows, setDiffRows] = useState<CharacterDiffRow[]>([]);
  const [previewError, setPreviewError] = useState('');

  useEffect(() => {
    if (character) return;
    api.fetchCharacter<Character>(task.characterId)
      .then(setCharacter)
      .catch(() => setCharacter(null));
  }, [character, task.characterId]);

  useEffect(() => {
    if (task.status === 'cancelled' || task.status === 'done') return;
    let cancelled = false;
    setPreviewError('');
    api.previewGrowthTask(task.id)
      .then((next) => {
        if (cancelled) return;
        setPreview(next);
        setDiffRows(diffCharacter(next.baseCharacter as Character, next.character as Character));
      })
      .catch((err: any) => {
        if (!cancelled) setPreviewError(err?.message || '预演失败');
      });
    return () => { cancelled = true; };
  }, [task.id, task.status]);

  const choiceRows = useMemo(() => {
    const rows: Array<{ label: string; value: string }> = [];
    if (task.choices.subclass) {
      const option = task.items.find((item) => item.kind === 'subclass')?.options?.find((entry) => entry.id === task.choices.subclass);
      rows.push({ label: '子职业', value: option?.label ?? task.choices.subclass });
    }
    const asi = task.choices.abilityScores ?? {};
    const asiText = Object.entries(asi)
      .filter(([, value]) => typeof value === 'number' && value > 0)
      .map(([key, value]) => `${ABILITY_LABELS[key as AbilityKey] ?? key} +${value}`)
      .join('、');
    if (asiText) rows.push({ label: '属性值提升', value: asiText });
    for (const [itemId, values] of Object.entries(task.choices.featureChoices ?? {})) {
      if (!Array.isArray(values) || values.length === 0) continue;
      const item = task.items.find((entry) => entry.id === itemId);
      const labels = values.map((value) => item?.options?.find((option) => option.id === value)?.label ?? value);
      rows.push({ label: item?.label ?? itemId, value: labels.join('、') });
    }
    for (const item of task.items) {
      if (item.kind !== 'manual') continue;
      const text = task.choices.manual?.[item.id]?.trim();
      if (text) rows.push({ label: item.label, value: text });
    }
    if (task.choices.cantrips?.length) rows.push({ label: '戏法', value: task.choices.cantrips.join('、') });
    if (task.choices.spells?.length) rows.push({ label: '法术', value: task.choices.spells.join('、') });
    if (task.choices.notes) rows.push({ label: '玩家备注', value: task.choices.notes });
    return rows;
  }, [task]);

  const approve = async (force = false) => {
    const label = task.fromLevel === task.targetLevel ? `Lv.${task.targetLevel} 校正任务` : `Lv.${task.fromLevel} → Lv.${task.targetLevel}`;
    if (!force && !window.confirm(`确认批准「${character?.name ?? task.characterName ?? '角色'}」${label} 并写入正式卡？`)) return;
    setBusy(true);
    setError('');
    try {
      const res = await growthTaskStore.approve(task.id, force);
      if (res?.character) characterStore.adoptRemote(res.character as Character);
      setResult(res);
      onChanged?.();
    } catch (err: any) {
      const message = err?.message || '批准失败';
      if (message.includes('提交后被修改') && window.confirm(`${message}\n\n是否强制按本次任务落卡？（将覆盖期间对正式卡的其他修改）`)) {
        setBusy(false);
        await approve(true);
        return;
      }
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (!note.trim()) {
      setError('请填写驳回理由');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await growthTaskStore.reject(task.id, note.trim());
      onChanged?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || '驳回失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 light:bg-black/35 p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b px-4 py-3 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
          <div>
            <div className="text-sm font-bold dark:text-text-dark light:text-text-light">
              审核：{character?.name ?? task.characterName ?? '角色'} · {task.fromLevel === task.targetLevel ? `Lv.${task.targetLevel} 校正任务` : `Lv.${task.fromLevel} → Lv.${task.targetLevel}`}
            </div>
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
              当前角色 Lv.{character ? characterStore.getEffectiveLevel(character) : '?'} · 仅白名单字段会落卡
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10" aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-4 py-4">
          {result ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                已落卡完成
              </div>
              <ul className="space-y-1 text-xs dark:text-text-dark light:text-text-light">
                {(result.changes ?? []).map((change) => (
                  <li key={change} className="rounded bg-black/5 px-2 py-1 dark:bg-white/5">{change}</li>
                ))}
              </ul>
              {result.versionDrift && (
                <div className="text-xs text-amber-600 dark:text-amber-400">警告：落卡时覆盖了正式卡在提交后的其他修改。</div>
              )}
            </div>
          ) : (
            <>
              <div className="rounded-lg border dark:border-border-dark light:border-border-light">
                <div className="border-b px-3 py-2 text-xs font-medium dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light">
                  玩家选择
                </div>
                <div className="divide-y dark:divide-border-dark light:divide-border-light">
                  {choiceRows.length === 0 ? (
                    <div className="px-3 py-2 text-xs dark:text-text-dark-muted light:text-text-light-muted">无结构化选择</div>
                  ) : choiceRows.map((row) => (
                    <div key={row.label} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                      <span className="shrink-0 dark:text-text-dark-muted light:text-text-light-muted">{row.label}</span>
                      <span className="text-right dark:text-text-dark light:text-text-light">{row.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border dark:border-border-dark light:border-border-light">
                <div className="border-b px-3 py-2 text-xs font-medium dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light">
                  字段级预期差异
                </div>
                {previewError ? (
                  <div className="px-3 py-2 text-xs text-red-500">{previewError}</div>
                ) : diffRows.length === 0 ? (
                  <div className="px-3 py-2 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                    {preview ? '没有字段变化' : '计算中…'}
                  </div>
                ) : (
                  <div className="divide-y dark:divide-border-dark light:divide-border-light">
                    {diffRows.map((row) => (
                      <div key={`${row.path}-${row.key ?? ''}`} className="flex items-start justify-between gap-3 px-3 py-1.5 text-xs">
                        <span className="shrink-0 dark:text-text-dark-muted light:text-text-light-muted">{row.path}</span>
                        <span className="text-right">
                          <span className="dark:text-text-dark light:text-text-light">{row.before}</span>
                          <span className="mx-1 text-primary">→</span>
                          <span className={row.kind === 'add' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>{row.after}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border dark:border-border-dark light:border-border-light">
                <div className="border-b px-3 py-2 text-xs font-medium dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light">
                  自动落卡项
                </div>
                <div className="space-y-1 px-3 py-2 text-xs dark:text-text-dark light:text-text-light">
                  <div>等级 → {task.targetLevel}</div>
                  <div>熟练加值 → +{task.pathSnapshot?.proficiencyBonus ?? '?'}</div>
                  {task.pathSnapshot?.hpGain && (() => {
                    const die = Number(task.pathSnapshot?.hitDie) || Number(task.pathSnapshot.hpGain?.hitDie) || 0;
                    const conMod = task.pathSnapshot.hpGain?.conMod ?? 0;
                    const roll = task.choices?.hpRoll;
                    const conSuffix = conMod === 0 ? '' : conMod > 0 ? ` + ${conMod} 体质` : ` - ${Math.abs(conMod)} 体质`;
                    const total = typeof roll === 'number' && Number.isInteger(roll) ? Math.max(1, roll + conMod) : null;
                    return (
                      <div>
                        生命值上限 {total != null
                          ? `+${total}（d${die || '?'} 掷出 ${roll}${conSuffix}）`
                          : `待掷 d${die || '?'}${conSuffix}`}
                      </div>
                    );
                  })()}
                  {task.pathSnapshot?.spellSlots && <div>法术位上限同步</div>}
                  {[...(task.pathSnapshot?.classFeatures ?? []), ...(task.pathSnapshot?.subclassFeatures ?? [])].map((feature) => (
                    <div key={`${feature.source}-${feature.name}`}>获得特性：{feature.name}</div>
                  ))}
                </div>
              </div>

              {(task.pathSnapshot?.gaps?.length ?? 0) > 0 && (
                <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
                  <div className="mb-1 flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" />路径数据缺失</div>
                  {task.pathSnapshot.gaps.map((gap) => <div key={`${gap.level}-${gap.field}`}>{gap.message}</div>)}
                </div>
              )}

              {task.status === 'review' && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium dark:text-text-dark light:text-text-light">驳回理由（仅在驳回时填写）</span>
                  <textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    rows={2}
                    className="w-full rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
                  />
                </label>
              )}

              {task.status !== 'review' && task.status !== 'done' && (
                <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  任务当前状态为 {task.status}，玩家提交后才能批准。
                </div>
              )}

              {error && <div className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">{error}</div>}
            </>
          )}
        </div>

        <div className="sticky bottom-0 flex justify-end gap-2 border-t px-4 py-3 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
          <button type="button" onClick={onClose} className="rounded-lg border px-3 py-1.5 text-xs dark:border-border-dark light:border-border-light">
            {result ? '完成' : '关闭'}
          </button>
          {!result && task.status === 'review' && (
            <>
              <button type="button" disabled={busy} onClick={() => void reject()} className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-red-600 disabled:opacity-50 dark:text-red-400">
                驳回
              </button>
              <button type="button" disabled={busy} onClick={() => void approve(false)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                批准落卡
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
