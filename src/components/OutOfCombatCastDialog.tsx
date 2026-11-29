// 战斗外施法申报弹窗（玩家）：选已知法术或背包卷轴 → 选施法方式 → 填目标与预期效果 → 展示成本预览并提交。
// 只做声明与经济账，最终目标合法性与效果由 DM 在圆桌裁定；提交不改变角色资源。
import { useMemo, useState } from 'react';
import { X, Send, Sparkles, AlertTriangle, CheckCircle2, ScrollText } from 'lucide-react';
import type { Character, Equipment } from '@/types/character';
import type { Spell } from '@/types/spell';
import type { SpellCastMethod, SpellCastCost } from '@/types/spellCast';
import { isScrollItem } from '@/data/spellMaterials';
import { quoteOutOfCombatCast, buildSpellCastMeta } from '@/lib/outOfCombatCast';
import * as api from '@/lib/api';

interface Props {
  character: Character;
  spells: Spell[];
  onSubmitted: () => void;
  onClose: () => void;
}

interface CastOption {
  spell: Spell;
  known: boolean;
  scroll?: Equipment;
}

const METHOD_LABELS: Record<SpellCastMethod, string> = {
  slot: '法术位施法',
  ritual: '仪式施法',
  scroll: '卷轴施法',
};

const MATERIAL_STATUS_LABELS: Record<string, string> = {
  have: '持有',
  pouch: '材料包',
  focus: '法器',
  missing: '缺失',
};

function usableSlotLevels(character: Character, spell: Spell): number[] {
  const slots = character.spells?.spellSlots;
  if (!slots) return [];
  const levels: number[] = [];
  const start = Math.max(1, spell.level);
  for (let level = start; level <= 9; level++) {
    const slot = slots[`level${level}` as keyof typeof slots];
    if (slot && slot.max > 0 && slot.used < slot.max) levels.push(level);
  }
  return levels;
}

export default function OutOfCombatCastDialog({ character, spells, onSubmitted, onClose }: Props) {
  const options = useMemo<CastOption[]>(() => {
    const byId = new Map<string, CastOption>();
    const knownNames = [...(character.spells?.cantrips ?? []), ...(character.spells?.custom ?? [])];
    for (const name of knownNames) {
      const spell = spells.find((s) => s.name === name);
      if (spell && !byId.has(spell.id)) byId.set(spell.id, { spell, known: true });
    }
    for (const item of character.equipment ?? []) {
      if (!isScrollItem(item)) continue;
      const spell = item.scrollSpellId
        ? spells.find((s) => s.id === item.scrollSpellId)
        : spells.find((s) => s.name === item.scrollSpellName);
      if (!spell) continue;
      const existing = byId.get(spell.id);
      if (existing) {
        if (!existing.scroll) existing.scroll = item;
      } else {
        byId.set(spell.id, { spell, known: false, scroll: item });
      }
    }
    return [...byId.values()].sort((a, b) => a.spell.level - b.spell.level || a.spell.name.localeCompare(b.spell.name));
  }, [character, spells]);

  const [selectedSpellId, setSelectedSpellId] = useState<string>(options[0]?.spell.id ?? '');
  const selectedOption = options.find((o) => o.spell.id === selectedSpellId) ?? null;
  const spell = selectedOption?.spell ?? null;

  const defaultMethod = (opt: CastOption): SpellCastMethod => {
    if (!opt.known && opt.scroll) return 'scroll';
    if (opt.spell.level > 0 && usableSlotLevels(character, opt.spell).length > 0) return 'slot';
    if (opt.scroll) return 'scroll';
    if (opt.spell.ritual) return 'ritual';
    return 'slot';
  };

  const [method, setMethod] = useState<SpellCastMethod>(() => (options[0] ? defaultMethod(options[0]) : 'slot'));
  const [slotLevel, setSlotLevel] = useState<number | undefined>(() => (options[0] ? usableSlotLevels(character, options[0].spell)[0] : undefined));
  const [scrollChildId, setScrollChildId] = useState<string>(() => options[0]?.scroll?.childId || options[0]?.scroll?.id || '');
  const [targetText, setTargetText] = useState('');
  const [effectText, setEffectText] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const selectSpell = (opt: CastOption) => {
    setSelectedSpellId(opt.spell.id);
    const nextMethod = defaultMethod(opt);
    setMethod(nextMethod);
    setSlotLevel(usableSlotLevels(character, opt.spell)[0]);
    setScrollChildId(opt.scroll?.childId || opt.scroll?.id || '');
    setError('');
  };

  const slotLevels = spell ? usableSlotLevels(character, spell) : [];
  const methods: SpellCastMethod[] = [];
  if (selectedOption) {
    if (selectedOption.known) methods.push('slot');
    if (selectedOption.known && selectedOption.spell.ritual) methods.push('ritual');
    if (selectedOption.scroll) methods.push('scroll');
  }
  const effectiveMethod: SpellCastMethod = methods.includes(method) ? method : (methods[0] ?? 'slot');

  const quote = useMemo(() => {
    if (!spell) return null;
    return quoteOutOfCombatCast({
      character,
      spell,
      method: effectiveMethod,
      slotLevel: effectiveMethod === 'slot' && spell.level > 0 ? slotLevel : undefined,
      scrollChildId: effectiveMethod === 'scroll' ? scrollChildId : undefined,
    });
  }, [character, spell, effectiveMethod, slotLevel, scrollChildId]);

  const spellMeta = spell ? buildSpellCastMeta(spell) : null;
  const canSubmit = !!spell && !!quote && quote.ok && targetText.trim().length > 0 && effectText.trim().length > 0 && !submitting;

  const submit = async () => {
    if (!spell) return;
    if (!targetText.trim() || !effectText.trim()) {
      setError('请填写目标说明与预期效果');
      return;
    }
    if (!quote || !quote.ok) {
      setError(quote && !quote.ok && 'error' in quote ? quote.error : '成本计算失败');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await api.sendSpellRequest({
        characterId: character.id,
        spellId: spell.id,
        method: effectiveMethod,
        slotLevel: effectiveMethod === 'slot' && spell.level > 0 ? slotLevel : undefined,
        scrollChildId: effectiveMethod === 'scroll' ? scrollChildId : undefined,
        targetText: targetText.trim(),
        effectText: effectText.trim(),
        note: note.trim() || undefined,
      });
      setDone(true);
      onSubmitted();
    } catch (e: any) {
      setError(e?.message || '提交申报失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="w-full max-w-3xl rounded-xl p-5 dark:bg-card-dark light:bg-card-light border dark:border-border-dark light:border-border-light max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between mb-4 gap-2">
          <div>
            <h3 className="text-lg font-bold dark:text-text-dark light:text-text-light flex items-center gap-1.5">
              <Sparkles className="w-5 h-5 text-accent" />
              战斗外施法申报
            </h3>
            <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted mt-0.5">
              {character.name} · 提交后由 DM 在圆桌审批，通过才扣费
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-white/10 shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {done ? (
          <div className="space-y-4">
            <div className="flex items-center justify-center gap-2 py-6 rounded-lg bg-emerald-500/10 text-emerald-600 text-sm font-medium">
              <CheckCircle2 className="w-5 h-5" />
              已提交施法申报，等待 DM 审批
            </div>
            <div className="text-xs text-center dark:text-text-dark-muted light:text-text-light-muted">
              在圆桌可查看进度并撤回
            </div>
            <button
              onClick={onClose}
              className="w-full px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors"
            >
              完成
            </button>
          </div>
        ) : options.length === 0 ? (
          <div className="rounded-lg p-6 text-center text-sm dark:text-text-dark-muted light:text-text-light-muted">
            没有可申报的法术：角色还没有已知法术，背包里也没有可用的法术卷轴。
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            {/* 左：法术/卷轴列表 */}
            <div className="md:col-span-2">
              <div className="text-xs font-medium mb-1.5 dark:text-text-dark-muted light:text-text-light-muted">选择法术</div>
              <div className="space-y-1 max-h-[50vh] overflow-y-auto pr-1">
                {options.map((opt) => {
                  const active = opt.spell.id === selectedSpellId;
                  return (
                    <button
                      key={opt.spell.id}
                      onClick={() => selectSpell(opt)}
                      className={`w-full text-left rounded-lg border p-2.5 transition-colors ${
                        active
                          ? 'border-primary bg-primary/10'
                          : 'dark:border-border-dark light:border-border-light hover:border-primary'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate dark:text-text-dark light:text-text-light">
                          {opt.spell.name}
                        </span>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          opt.spell.level === 0 ? 'bg-gray-500/20 text-gray-400' : 'bg-primary/20 text-primary'
                        }`}>
                          {opt.spell.level === 0 ? '戏法' : `${opt.spell.level} 环`}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                        {opt.known && <span>已知</span>}
                        {opt.scroll && (
                          <span className="flex items-center gap-0.5">
                            <ScrollText className="w-3 h-3" />
                            卷轴
                          </span>
                        )}
                        {opt.spell.ritual && opt.known && <span>仪式</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 右：详情与成本 */}
            <div className="md:col-span-3 space-y-3">
              {spell && spellMeta && (
                <>
                  <div className="rounded-lg p-3 dark:bg-bg-dark light:bg-bg-light-2 space-y-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                    <div className="text-sm font-bold dark:text-text-dark light:text-text-light">{spell.name}</div>
                    <div className="grid grid-cols-2 gap-1">
                      <div>施法时间：{spellMeta.castingTime}</div>
                      <div>射程：{spellMeta.range}</div>
                      <div>持续时间：{spellMeta.duration}</div>
                      <div>成分：{spellMeta.componentsText}</div>
                    </div>
                    {spellMeta.concentration && <div className="text-amber-500">需要专注</div>}
                  </div>

                  <div>
                    <div className="text-xs font-medium mb-1.5 dark:text-text-dark-muted light:text-text-light-muted">施法方式</div>
                    <div className="flex flex-wrap gap-1.5">
                      {methods.map((m) => (
                        <button
                          key={m}
                          onClick={() => { setMethod(m); setError(''); }}
                          className={`px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                            effectiveMethod === m
                              ? 'bg-primary text-white'
                              : 'dark:bg-bg-dark-dark light:bg-bg-light-3 dark:text-text-dark-muted light:text-text-light-muted hover:text-primary'
                          }`}
                        >
                          {METHOD_LABELS[m]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {effectiveMethod === 'slot' && spell.level > 0 && (
                    <div>
                      <div className="text-xs font-medium mb-1.5 dark:text-text-dark-muted light:text-text-light-muted">法术位环级</div>
                      {slotLevels.length === 0 ? (
                        <div className="text-xs text-red-500">没有可用的法术位</div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {slotLevels.map((lv) => (
                            <button
                              key={lv}
                              onClick={() => setSlotLevel(lv)}
                              className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                                slotLevel === lv
                                  ? 'bg-primary/15 text-primary border border-primary/40'
                                  : 'dark:bg-bg-dark-dark light:bg-bg-light-3 dark:text-text-dark-muted light:text-text-light-muted border border-transparent hover:text-primary'
                              }`}
                            >
                              {lv} 环
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {effectiveMethod === 'scroll' && selectedOption?.scroll && (
                    <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      使用卷轴：{selectedOption.scroll.name}
                    </div>
                  )}

                  {quote && !quote.ok && (
                    <div className="text-xs rounded-lg p-2.5 bg-red-500/10 text-red-500">{'error' in quote ? quote.error : '成本计算失败'}</div>
                  )}
                  {quote && quote.ok && <CostPreview cost={quote.cost} />}

                  <div>
                    <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">目标说明</label>
                    <input
                      value={targetText}
                      onChange={(e) => setTargetText(e.target.value)}
                      maxLength={500}
                      placeholder="例如：酒馆后巷的四个强盗"
                      className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">预期效果</label>
                    <textarea
                      value={effectText}
                      onChange={(e) => setEffectText(e.target.value)}
                      maxLength={2000}
                      rows={3}
                      placeholder="描述你希望达到的效果，供 DM 裁定"
                      className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary resize-y"
                    />
                  </div>
                  <div>
                    <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">备注（可选）</label>
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      maxLength={1000}
                      className="w-full px-2.5 py-2 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
                    />
                  </div>

                  {error && <div className="text-xs rounded-lg p-2.5 bg-red-500/10 text-red-500">{error}</div>}

                  <button
                    onClick={submit}
                    disabled={!canSubmit}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-white text-sm hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Send className="w-4 h-4" />
                    {submitting ? '提交中…' : '提交施法申报'}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function CostPreview({ cost }: { cost: SpellCastCost }) {
  return (
    <div className="rounded-lg border p-3 space-y-1.5 dark:border-border-dark light:border-border-light">
      <div className="text-xs font-medium dark:text-text-dark light:text-text-light">成本预览</div>
      {cost.method === 'slot' && typeof cost.slotLevel === 'number' && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
          消耗 {cost.slotLevel} 环法术位：{cost.slotUsedBefore} → {cost.slotUsedAfter} / {cost.slotMax}
        </div>
      )}
      {cost.method === 'ritual' && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">仪式施法：不消耗法术位</div>
      )}
      {cost.method === 'scroll' && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">消耗卷轴：{cost.scrollName}</div>
      )}
      {cost.materials.length > 0 && (
        <div className="space-y-0.5">
          {cost.materials.map((m, i) => (
            <div key={`${m.key}-${i}`} className="flex items-center justify-between text-xs">
              <span className="dark:text-text-dark-muted light:text-text-light-muted">
                {m.name}{m.consumed ? '（消耗）' : ''}
              </span>
              <span className={m.status === 'missing' ? 'text-red-500' : 'text-emerald-500'}>
                {MATERIAL_STATUS_LABELS[m.status] ?? m.status}
              </span>
            </div>
          ))}
        </div>
      )}
      {cost.consumption.length > 0 && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
          扣除：{cost.consumption.map((c) => `${c.name} x${c.quantity}`).join('、')}
        </div>
      )}
      {!cost.satisfied && (
        <div className="flex items-center gap-1 text-xs text-amber-500">
          <AlertTriangle className="w-3.5 h-3.5" />
          材料不满足，提交后由 DM 驳回或豁免
        </div>
      )}
      {cost.warnings.map((w, i) => (
        <div key={i} className="text-xs text-amber-500">{w}</div>
      ))}
    </div>
  );
}
