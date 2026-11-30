// 战斗外施法申报弹窗（玩家）：选已知法术或背包卷轴 → 选资源（法术位/仪式/卷轴）→ 可选掷骰 → 提交 DM 审批。
// 目标与效果由 DM 结合上下文理解，法术效果以法术条目为准；这里只处理经济账与可选骰值。
import { useMemo, useState } from 'react';
import { X, Send, Sparkles, CheckCircle2, Dices } from 'lucide-react';
import type { Character, Equipment } from '@/types/character';
import type { Spell } from '@/types/spell';
import type { SpellCastCost, SpellCastRoll } from '@/types/spellCast';
import { isScrollItem, evaluateSpellMaterials } from '@/data/spellMaterials';
import { quoteOutOfCombatCast, buildSpellCastMeta } from '@/lib/outOfCombatCast';
import { parseDice } from '@/utils/diceExpr';
import { rollDice, type DiceType } from '@/data/diceService';
import SpellListItem from '@/components/spell/SpellListItem';
import SpellResourceSelector, {
  type SpellResourceSelection,
  type SpellResourceScroll,
  type SpellResourceSlot,
} from '@/components/spell/SpellResourceSelector';
import SpellMaterialPanel from '@/components/combat/SpellMaterialPanel';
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
  scrolls: Equipment[];
}

const ROLLABLE_SIDES = [4, 6, 8, 10, 12, 20];

function usableSlots(character: Character, spell: Spell): SpellResourceSlot[] {
  if (spell.level === 0) return [];
  const slots = character.spells?.spellSlots;
  if (!slots) return [];
  const levels: SpellResourceSlot[] = [];
  const start = Math.max(1, spell.level);
  for (let level = start; level <= 9; level++) {
    const slot = slots[`level${level}` as keyof typeof slots];
    if (slot && slot.max > 0 && slot.used < slot.max) {
      levels.push({ level, used: slot.used, max: slot.max });
    }
  }
  return levels;
}

function scrollChildIdOf(item: Equipment): string {
  return item.childId || item.id || '';
}

function defaultSelection(character: Character, opt: CastOption, scrolls: SpellResourceScroll[]): SpellResourceSelection | null {
  if (opt.known && opt.spell.level > 0) {
    const slots = usableSlots(character, opt.spell);
    if (slots.length > 0) return { method: 'slot', slotLevel: slots[0].level };
  }
  if (opt.known && opt.spell.level === 0) return { method: 'slot' };
  if (scrolls.length > 0) return { method: 'scroll', scrollChildId: scrolls[0].childId };
  if (opt.known && opt.spell.ritual) return { method: 'ritual' };
  return null;
}

export default function OutOfCombatCastDialog({ character, spells, onSubmitted, onClose }: Props) {
  const options = useMemo<CastOption[]>(() => {
    const byId = new Map<string, CastOption>();
    const knownNames = [...(character.spells?.cantrips ?? []), ...(character.spells?.custom ?? [])];
    for (const name of knownNames) {
      const spell = spells.find((s) => s.name === name);
      if (spell && !byId.has(spell.id)) byId.set(spell.id, { spell, known: true, scrolls: [] });
    }
    for (const item of character.equipment ?? []) {
      if (!isScrollItem(item)) continue;
      const spell = item.scrollSpellId
        ? spells.find((s) => s.id === item.scrollSpellId)
        : spells.find((s) => s.name === item.scrollSpellName);
      if (!spell) continue;
      const existing = byId.get(spell.id);
      if (existing) existing.scrolls.push(item);
      else byId.set(spell.id, { spell, known: false, scrolls: [item] });
    }
    return [...byId.values()].sort((a, b) => a.spell.level - b.spell.level || a.spell.name.localeCompare(b.spell.name));
  }, [character, spells]);

  const [selectedSpellId, setSelectedSpellId] = useState<string>(options[0]?.spell.id ?? '');
  const selectedOption = options.find((o) => o.spell.id === selectedSpellId) ?? null;
  const spell = selectedOption?.spell ?? null;

  const scrolls = useMemo<SpellResourceScroll[]>(() => {
    if (!selectedOption) return [];
    return selectedOption.scrolls.map((item) => ({
      childId: scrollChildIdOf(item),
      name: item.name,
      level: typeof item.scrollSpellLevel === 'number' ? item.scrollSpellLevel : selectedOption.spell.level,
    }));
  }, [selectedOption]);

  const [selection, setSelection] = useState<SpellResourceSelection | null>(() =>
    options[0] ? defaultSelection(character, options[0], []) : null,
  );
  const [note, setNote] = useState('');
  const [rollExpr, setRollExpr] = useState('');
  const [roll, setRoll] = useState<SpellCastRoll | null>(null);
  const [rollError, setRollError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const selectSpell = (opt: CastOption) => {
    const nextScrolls = opt.scrolls.map((item) => ({
      childId: scrollChildIdOf(item),
      name: item.name,
      level: typeof item.scrollSpellLevel === 'number' ? item.scrollSpellLevel : opt.spell.level,
    }));
    setSelectedSpellId(opt.spell.id);
    setSelection(defaultSelection(character, opt, nextScrolls));
    setError('');
  };

  const slots = spell ? usableSlots(character, spell) : [];
  const canSlot = selectedOption?.known === true;

  const quote = useMemo(() => {
    if (!spell || !selection) return null;
    return quoteOutOfCombatCast({
      character,
      spell,
      method: selection.method,
      slotLevel: selection.method === 'slot' ? selection.slotLevel : undefined,
      scrollChildId: selection.method === 'scroll' ? selection.scrollChildId : undefined,
    });
  }, [character, spell, selection]);

  const materialEval = useMemo(() => {
    if (!spell || !selection || selection.method === 'scroll') return null;
    return evaluateSpellMaterials(spell, character.equipment, {
      character,
      heldIds: null,
      ignoreScroll: true,
    });
  }, [character, spell, selection]);

  const spellMeta = spell ? buildSpellCastMeta(spell) : null;
  const hasMaterials = !!materialEval && materialEval.requirements.items.length > 0;
  const canSubmit = !!spell && !!selection && !!quote && quote.ok && !submitting;

  const doRoll = () => {
    setRollError('');
    const expr = rollExpr.trim();
    const parsed = parseDice(expr);
    if (parsed.count === 0 && parsed.bonus === 0) {
      setRollError('请输入骰子表达式，如 3d6+4');
      return;
    }
    if (parsed.count > 0) {
      if (!ROLLABLE_SIDES.includes(parsed.sides)) {
        setRollError('仅支持 d4 / d6 / d8 / d10 / d12 / d20');
        return;
      }
      const res = rollDice({
        sides: parsed.sides as DiceType,
        count: parsed.count,
        mode: 'sum',
        source: 'out-of-combat-cast',
      });
      setRoll({ expression: expr, dice: res.values, bonus: parsed.bonus, total: res.total + parsed.bonus });
    } else {
      setRoll({ expression: expr, dice: [], bonus: parsed.bonus, total: parsed.bonus });
    }
  };

  const submit = async () => {
    if (!spell || !selection) return;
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
        method: selection.method,
        slotLevel: selection.method === 'slot' ? selection.slotLevel : undefined,
        scrollChildId: selection.method === 'scroll' ? selection.scrollChildId : undefined,
        note: note.trim() || undefined,
        roll: roll ?? undefined,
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
              {character.name} · 由 DM 在圆桌审批，通过才扣费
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
            <div className="md:col-span-2">
              <div className="text-xs font-medium mb-1.5 dark:text-text-dark-muted light:text-text-light-muted">选择法术</div>
              <div className="space-y-1.5 max-h-[60vh] overflow-y-auto pr-1">
                {options.map((opt) => (
                  <SpellListItem
                    key={opt.spell.id}
                    spell={opt.spell}
                    level={opt.spell.level}
                    active={opt.spell.id === selectedSpellId}
                    onPick={() => selectSpell(opt)}
                    compact
                    scrollOnly={!opt.known && opt.scrolls.length > 0}
                  />
                ))}
              </div>
            </div>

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

                  {spell.level === 0 && selectedOption?.known ? (
                    <div className="rounded-lg border p-2.5 text-xs dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted">
                      戏法施法：不消耗法术位与卷轴。
                    </div>
                  ) : (
                    <SpellResourceSelector
                      spell={spell}
                      scrolls={scrolls}
                      usableSlots={slots}
                      isLearned={canSlot}
                      value={selection}
                      onChange={(v) => { setSelection(v); setError(''); }}
                      allowRitual
                      label="资源消耗（DM 通过后扣除）"
                      emptyHint="没有可用的法术位或卷轴，无法申报。"
                    />
                  )}

                  {hasMaterials && materialEval && (
                    <SpellMaterialPanel evaluation={materialEval} spellName={spell.name} compact />
                  )}

                  {quote && quote.ok && <CostNotes cost={quote.cost} />}
                  {quote && !quote.ok && (
                    <div className="text-xs rounded-lg p-2.5 bg-red-500/10 text-red-500">
                      {'error' in quote ? quote.error : '成本计算失败'}
                    </div>
                  )}

                  <div className="rounded-lg border p-3 space-y-2 dark:border-border-dark light:border-border-light">
                    <div className="flex items-center gap-1.5 text-xs font-medium dark:text-text-dark light:text-text-light">
                      <Dices className="w-4 h-4 text-accent" />
                      掷骰（可选）
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        value={rollExpr}
                        onChange={(e) => { setRollExpr(e.target.value); setRollError(''); }}
                        placeholder="如 3d6+4 / 1d20+5"
                        className="flex-1 px-2.5 py-1.5 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
                      />
                      <button
                        onClick={doRoll}
                        className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-accent/15 text-accent hover:bg-accent/25 transition-colors"
                      >
                        <Dices className="w-3.5 h-3.5" />
                        掷骰
                      </button>
                      {roll && (
                        <button
                          onClick={() => { setRoll(null); setRollExpr(''); }}
                          className="text-xs px-2 py-1.5 rounded-lg dark:text-text-dark-muted light:text-text-light-muted hover:text-red-500"
                        >
                          清除
                        </button>
                      )}
                    </div>
                    {rollError && <div className="text-xs text-red-500">{rollError}</div>}
                    {roll && (
                      <div className="text-xs text-primary font-mono">
                        {roll.expression}：
                        {roll.dice.length > 0 ? `${roll.dice.join(' + ')}` : ''}
                        {roll.bonus !== 0 ? `${roll.dice.length > 0 ? ' ' : ''}${roll.bonus >= 0 ? '+' : ''}${roll.bonus}` : ''}
                        {` = ${roll.total}`}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1 block">补充说明（可选）</label>
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      maxLength={1000}
                      placeholder="例如：在无冬城后巷，目标为四名强盗"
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

function CostNotes({ cost }: { cost: SpellCastCost }) {
  if (cost.consumption.length === 0 && cost.warnings.length === 0 && cost.satisfied) return null;
  return (
    <div className="rounded-lg border p-3 space-y-1 dark:border-border-dark light:border-border-light">
      {cost.consumption.length > 0 && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
          提交通过后扣除：{cost.consumption.map((c) => `${c.name} x${c.quantity}`).join('、')}
        </div>
      )}
      {!cost.satisfied && (
        <div className="text-xs text-amber-500">材料不满足，提交后由 DM 驳回或豁免</div>
      )}
      {cost.warnings.map((w, i) => (
        <div key={i} className="text-xs text-amber-500">{w}</div>
      ))}
    </div>
  );
}
