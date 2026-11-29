import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import type { AbilityKey, Character } from '@/types/character';
import type { GrowthTask, GrowthTaskChoices } from '@/types/growthTask';
import { characterStore } from '@/data/characterStore';
import growthTaskStore from '@/data/growthTaskStore';
import { validateGrowthTaskChoices } from '@/lib/growthTaskRules';
import * as api from '@/lib/api';

interface Props {
  task: GrowthTask;
  onClose: () => void;
  onSaved?: (task: GrowthTask) => void;
}

const ABILITIES: Array<{ key: AbilityKey; label: string }> = [
  { key: 'strength', label: '力量' },
  { key: 'dexterity', label: '敏捷' },
  { key: 'constitution', label: '体质' },
  { key: 'intelligence', label: '智力' },
  { key: 'wisdom', label: '感知' },
  { key: 'charisma', label: '魅力' },
];

function initialAsi(choices: GrowthTaskChoices): { mode: '+2' | '+1/+1'; primary: AbilityKey | ''; secondary: AbilityKey | '' } {
  const entries = Object.entries(choices.abilityScores ?? {}) as Array<[AbilityKey, number]>;
  if (entries.length === 2) return { mode: '+1/+1', primary: entries[0][0], secondary: entries[1][0] };
  if (entries.length === 1) return { mode: entries[0][1] === 2 ? '+2' : '+1/+1', primary: entries[0][0], secondary: '' };
  return { mode: '+2', primary: '', secondary: '' };
}

export default function GrowthTaskWizard(props: Props) {
  const { task, onClose, onSaved } = props;
  const [character, setCharacter] = useState<Character | null>(null);
  const [choices, setChoices] = useState<GrowthTaskChoices>(() => ({ ...(task.choices ?? {}) }));
  const [asi, setAsi] = useState(() => initialAsi(task.choices ?? {}));
  const [cantripText, setCantripText] = useState((task.choices?.cantrips ?? []).join('，'));
  const [spellText, setSpellText] = useState((task.choices?.spells ?? []).join('，'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState<string[]>([]);

  useEffect(() => {
    const local = characterStore.get(task.characterId);
    if (local) {
      setCharacter(local);
      return;
    }
    api.fetchCharacter<Character>(task.characterId)
      .then((remote) => setCharacter(remote))
      .catch(() => setCharacter(null));
  }, [task.characterId]);

  const readOnly = task.status === 'review' || task.status === 'done' || task.status === 'cancelled';
  const asiItem = useMemo(() => task.items.find((item) => item.kind === 'asi'), [task.items]);

  useEffect(() => {
    setChoices((current) => {
      if (!asiItem) return current;
      const abilityScores: Partial<Record<AbilityKey, number>> = {};
      if (asi.mode === '+2' && asi.primary) abilityScores[asi.primary] = 2;
      if (asi.mode === '+1/+1') {
        if (asi.primary) abilityScores[asi.primary] = (abilityScores[asi.primary] ?? 0) + 1;
        if (asi.secondary) abilityScores[asi.secondary] = (abilityScores[asi.secondary] ?? 0) + 1;
      }
      return { ...current, abilityScores };
    });
  }, [asi, asiItem]);

  const updateChoice = (patch: Partial<GrowthTaskChoices>) => setChoices((current) => ({ ...current, ...patch }));

  const buildChoices = (): GrowthTaskChoices => ({
    ...choices,
    cantrips: cantripText.split(/[，,、\n]/).map((entry) => entry.trim()).filter(Boolean),
    spells: spellText.split(/[，,、\n]/).map((entry) => entry.trim()).filter(Boolean),
  });

  const save = async (): Promise<GrowthTask | null> => {
    if (!character) {
      setError('角色卡尚未加载完成');
      return null;
    }
    const next = buildChoices();
    const validation = validateGrowthTaskChoices(character, task, next);
    setMissing(validation.missing);
    if (!validation.ok) {
      setError(validation.errors[0] ?? '请先完成必填子项');
      return null;
    }
    setBusy(true);
    setError('');
    try {
      const updated = await growthTaskStore.saveChoices(task.id, next);
      if (updated) onSaved?.(updated);
      return updated;
    } catch (err: any) {
      setError(err?.message || '保存失败');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    const updated = await save();
    if (!updated) return;
    setBusy(true);
    try {
      const submitted = await growthTaskStore.submit(task.id);
      if (submitted) onSaved?.(submitted);
    } catch (err: any) {
      setError(err?.message || '提交失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b px-4 py-3 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
          <div>
            <div className="text-sm font-bold dark:text-text-dark light:text-text-light">
              {task.fromLevel === task.targetLevel ? `Lv.${task.targetLevel} 校正任务` : `${task.triggerSource === 'correction' ? '校正 + ' : ''}Lv.${task.fromLevel} → Lv.${task.targetLevel} 成长任务`}
            </div>
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
              {character?.name ?? '角色卡'} · 选择只写入任务，不影响正式卡
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10" aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-4 py-4">
          {task.reviewNote && (
            <div className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              驳回理由：{task.reviewNote}
            </div>
          )}

          {task.items.map((item) => {
            if (item.kind === 'subclass') {
              return (
                <label key={item.id} className="block space-y-1">
                  <span className="text-xs font-medium dark:text-text-dark light:text-text-light">
                    {item.label}{item.required ? '（必填）' : ''}
                  </span>
                  <select
                    disabled={readOnly}
                    value={choices.subclass ?? ''}
                    onChange={(event) => updateChoice({ subclass: event.target.value })}
                    className="w-full rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
                  >
                    <option value="">请选择子职业</option>
                    {(item.options ?? []).map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                  {item.gap && <span className="text-[11px] text-amber-600 dark:text-amber-400">{item.gap}</span>}
                </label>
              );
            }

            if (item.kind === 'asi') {
              const modifiers = task.pathSnapshot?.abilityScoreImprovement;
              return (
                <div key={item.id} className="space-y-2 rounded-lg border p-3 dark:border-border-dark light:border-border-light">
                  <div className="text-xs font-medium dark:text-text-dark light:text-text-light">
                    {item.label}{item.required ? '（必填）' : ''}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(modifiers?.modes ?? ['+2', '+1/+1']).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        disabled={readOnly}
                        onClick={() => setAsi((current) => ({ ...current, mode: mode as '+2' | '+1/+1' }))}
                        className={`rounded-lg border px-3 py-1.5 text-xs ${
                          asi.mode === mode ? 'border-primary bg-primary/10 text-primary' : 'dark:border-border-dark light:border-border-light'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[0, 1].map((index) => {
                      if (asi.mode === '+2' && index === 1) return null;
                      const value = index === 0 ? asi.primary : asi.secondary;
                      const setValue = (next: AbilityKey | '') => setAsi((current) => index === 0 ? { ...current, primary: next } : { ...current, secondary: next });
                      return (
                        <select
                          key={index}
                          disabled={readOnly}
                          value={value}
                          onChange={(event) => setValue(event.target.value as AbilityKey | '')}
                          className="rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
                        >
                          <option value="">选择属性</option>
                          {ABILITIES.map((ability) => (
                            <option key={ability.key} value={ability.key}>{ability.label}</option>
                          ))}
                        </select>
                      );
                    })}
                  </div>
                  {modifiers && (
                    <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                      点数 {modifiers.points}，模式 {modifiers.modes.join(' 或 ')}
                    </div>
                  )}
                </div>
              );
            }

            if (item.kind === 'feature-choice') {
              const maxCount = item.selectCount ?? 1;
              const picked = choices.featureChoices?.[item.id] ?? [];
              const toggleOption = (optionId: string) => {
                const current = choices.featureChoices?.[item.id] ?? [];
                const next = current.includes(optionId)
                  ? current.filter((value) => value !== optionId)
                  : current.length >= maxCount
                    ? current
                    : [...current, optionId];
                updateChoice({
                  featureChoices: { ...(choices.featureChoices ?? {}), [item.id]: next },
                });
              };
              if (maxCount > 1) {
                return (
                  <div key={item.id} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium dark:text-text-dark light:text-text-light">
                        {item.label}{item.required ? '（必填）' : ''}
                      </span>
                      <span className="text-[11px] tabular-nums dark:text-text-dark-muted light:text-text-light-muted">
                        {picked.length} / {maxCount}
                      </span>
                    </div>
                    <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
                      {(item.options ?? []).map((option) => {
                        const checked = picked.includes(option.id);
                        const disabled = readOnly || (!checked && picked.length >= maxCount);
                        return (
                          <label
                            key={option.id}
                            className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                              checked
                                ? 'border-primary/50 bg-primary/5'
                                : 'dark:border-border-dark light:border-border-light'
                            } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              onChange={() => toggleOption(option.id)}
                              className="mt-0.5"
                            />
                            <span>
                              <span className="block font-medium dark:text-text-dark light:text-text-light">{option.label}</span>
                              {option.description && (
                                <span className="mt-0.5 line-clamp-2 block dark:text-text-dark-muted light:text-text-light-muted">
                                  {option.description}
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              }
              return (
                <label key={item.id} className="block space-y-1">
                  <span className="text-xs font-medium dark:text-text-dark light:text-text-light">
                    {item.label}{item.required ? '（必填）' : ''}
                  </span>
                  <select
                    disabled={readOnly}
                    value={picked[0] ?? ''}
                    onChange={(event) => updateChoice({
                      featureChoices: { ...(choices.featureChoices ?? {}), [item.id]: event.target.value ? [event.target.value] : [] },
                    })}
                    className="w-full rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
                  >
                    <option value="">暂不选择</option>
                    {(item.options ?? []).map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                </label>
              );
            }

            if (item.kind === 'spell-cantrip') {
              return (
                <label key={item.id} className="block space-y-1">
                  <span className="text-xs font-medium dark:text-text-dark light:text-text-light">{item.label}</span>
                  <input
                    disabled={readOnly}
                    value={cantripText}
                    onChange={(event) => setCantripText(event.target.value)}
                    placeholder="用逗号分隔戏法名称"
                    className="w-full rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
                  />
                  {item.gap && <span className="text-[11px] text-amber-600 dark:text-amber-400">{item.gap}</span>}
                </label>
              );
            }

            if (item.kind === 'spell-known') {
              return (
                <label key={item.id} className="block space-y-1">
                  <span className="text-xs font-medium dark:text-text-dark light:text-text-light">{item.label}</span>
                  <input
                    disabled={readOnly}
                    value={spellText}
                    onChange={(event) => setSpellText(event.target.value)}
                    placeholder="用逗号分隔法术名称"
                    className="w-full rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
                  />
                  {item.gap && <span className="text-[11px] text-amber-600 dark:text-amber-400">{item.gap}</span>}
                </label>
              );
            }

            if (item.kind === 'manual') {
              return (
                <label key={item.id} className="block space-y-1">
                  <span className="text-xs font-medium dark:text-text-dark light:text-text-light">{item.label}</span>
                  <textarea
                    disabled={readOnly}
                    value={choices.manual?.[item.id] ?? ''}
                    onChange={(event) => updateChoice({
                      manual: { ...(choices.manual ?? {}), [item.id]: event.target.value },
                    })}
                    rows={2}
                    placeholder="填写缺失数据或补充说明"
                    className="w-full rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
                  />
                </label>
              );
            }

            return (
              <div key={item.id} className="flex items-center gap-2 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                <span>{item.label}</span>
              </div>
            );
          })}

          <label className="block space-y-1">
            <span className="text-xs font-medium dark:text-text-dark light:text-text-light">备注</span>
            <textarea
              disabled={readOnly}
              value={choices.notes ?? ''}
              onChange={(event) => updateChoice({ notes: event.target.value })}
              rows={2}
              className="w-full rounded-lg border px-3 py-2 text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light"
            />
          </label>

          {missing.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
              未完成：{missing.join('、')}
            </div>
          )}
          {error && (
            <div className="flex items-start gap-1.5 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="sticky bottom-0 flex justify-end gap-2 border-t px-4 py-3 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light">
          <button type="button" onClick={onClose} className="rounded-lg border px-3 py-1.5 text-xs dark:border-border-dark light:border-border-light">
            关闭
          </button>
          {!readOnly && (
            <>
              <button type="button" disabled={busy} onClick={() => void save()} className="rounded-lg border px-3 py-1.5 text-xs disabled:opacity-50 dark:border-border-dark light:border-border-light">
                保存草稿
              </button>
              <button type="button" disabled={busy} onClick={() => void submit()} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                提交审核
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
