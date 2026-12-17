// 当前帷幕条：DM 在剧情工作台顶部维护「现在」——时间、地点、是否主线、主线节点。
import { useEffect, useMemo, useState } from 'react';
import { Clock, MapPin, Route, Target, Plus, ChevronRight, X, Edit3 } from 'lucide-react';
import type { CharacterDowntimeState, DowntimePlan, StoryArc, StoryNow, StoryTrack } from '@/types/story';
import storyNowStore from '@/data/storyNowStore';
import storyStore from '@/data/storyStore';
import gameTimeStore, { getTimeOfDay } from '@/data/gameTimeStore';
import calendarStore from '@/data/calendarStore';
import { performRest, advanceGameMinutes } from '@/data/restService';
import { advanceTimer } from '@/data/downtimeBudget';
import { settlePlanDays, RECUPERATION_TRIGGER_WORKDAYS } from '@/data/downtimeSettlement';
import { pushCharacterLog } from '@/lib/characterLog';
import { updateScene, findArcOfScene, resolveNow } from '@/lib/storyModel';
import { characterStore } from '@/data/characterStore';
import { equipmentStore } from '@/data/equipmentStore';
import ShortRestDialog from './ShortRestDialog';

interface Props {
  arcs: StoryArc[];
  onOpenScene: (arcId: string, sceneId: string) => void;
}

const TRACK_LABEL: Record<StoryTrack, string> = {
  main: '主线',
  side: '支线',
  personal: '个人线',
  free: '自由推进',
};
const TRACK_CLS: Record<StoryTrack, string> = {
  main: 'border-primary/50 bg-primary/10 text-primary',
  side: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  personal: 'border-purple-500/40 bg-purple-500/10 text-purple-300',
  free: 'border-gray-500/40 bg-gray-500/10 dark:text-gray-300 light:text-text-light',
};

const inputCls = 'w-full px-2 py-1.5 rounded-lg dark:bg-black/20 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light text-sm dark:text-text-dark light:text-text-light focus:border-primary outline-none';
const btnCls = 'flex items-center gap-1 px-2 py-1 rounded-lg text-xs border dark:border-border-dark light:border-border-light hover:border-primary/60 hover:text-primary transition-colors';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function readWorld() {
  const t = gameTimeStore.get();
  const date = calendarStore.getDateInfo();
  return {
    hour: t.hour,
    minute: t.minute,
    dateText: date.isFestival && date.festivalName
      ? `${date.month} 月 ${date.festivalName}`
      : `${date.month} 月 ${date.day} 日`,
    timeOfDay: getTimeOfDay(t.hour, t.minute),
  };
}

export default function StoryNowBar({ arcs, onOpenScene }: Props) {
  const [now, setNow] = useState<StoryNow>(() => storyNowStore.get());
  const [world, setWorld] = useState(() => readWorld());
  const [editing, setEditing] = useState(false);
  const [shortRestOpen, setShortRestOpen] = useState(false);
  const [downtimeDays, setDowntimeDays] = useState(1);
  const [restSummary, setRestSummary] = useState('');

  useEffect(() => {
    setNow(storyNowStore.get());
    const unsubNow = storyNowStore.subscribe(() => setNow(storyNowStore.get()));
    const unsubTime = gameTimeStore.subscribe(() => setWorld(readWorld()));
    const unsubCal = calendarStore.subscribe(() => setWorld(readWorld()));
    return () => {
      unsubNow();
      unsubTime();
      unsubCal();
    };
  }, []);

  const resolved = useMemo(() => resolveNow(now, arcs), [now, arcs]);
  const { arc: linkedArc, scene: linkedScene, progress } = resolved;

  const nodeText = (() => {
    if (!linkedArc || !linkedScene) return resolved.label || '自由推进';
    if (progress) return `${linkedArc.title} · ${progress.chapterTitle} · ${progress.sceneTitle}（${progress.index}/${progress.total}）`;
    return `${linkedArc.title} · ${linkedScene.title}`;
  })();

  function handleRest(kind: 'short' | 'long', hitDiceToSpend?: Record<string, number>) {
    const result = performRest(kind, hitDiceToSpend ? { hitDiceToSpend } : undefined);
    const changed = result.characters.filter(c =>
      c.spellSlots.length > 0
      || c.featurePools.length > 0
      || c.exhaustionAfter < c.exhaustionBefore
      || c.hpRestored > 0
      || c.hitDiceRestored > 0
      || c.hitDiceSpent > 0
      || c.statusesEnded.length > 0
    );
    const label = kind === 'long' ? '长休' : '短休';
    const base = changed.length > 0
      ? `${label}完成：${changed.map(c => c.name).join('、')}（+${result.minutesAdvanced} 分钟）`
      : `${label}完成：全团无资源变化（+${result.minutesAdvanced} 分钟）`;
    const hpDetail = result.characters
      .filter(c => c.hitDiceSpent > 0)
      .map(c => `${c.name} 花 ${c.hitDiceSpent} 颗生命骰，生命 +${c.hpRestored}`)
      .join('；');
    setRestSummary(hpDetail ? `${base}\n${hpDetail}` : base);
  }

  /** 计划完成产出落账：training 落熟练项（同名去重）；绑定条目的手作/抄卷轴自动发放装备实例；纯文本仅落账 */
  function applyPlanCompletion(characterId: string, plan: DowntimePlan): string {
    const char = characterStore.get(characterId);
    const charName = char?.name ?? '角色';
    pushCharacterLog(characterId, {
      category: 'growth',
      kind: 'downtime_plan_complete',
      title: `休整计划完成：${plan.targetText}`,
      detail: `${plan.progressWorkdays}/${plan.workdayCost} 工日 · ${plan.kind}`,
    });
    if (plan.kind === 'training' && char && plan.targetProficiencyName && plan.targetProficiencyKind) {
      const bucket = plan.targetProficiencyKind;
      const list = char.proficiencies?.[bucket] ?? [];
      if (!list.includes(plan.targetProficiencyName)) {
        const nextProficiencies = { ...char.proficiencies, [bucket]: [...list, plan.targetProficiencyName] };
        characterStore.update(characterId, { proficiencies: nextProficiencies });
        pushCharacterLog(characterId, {
          category: 'growth',
          kind: 'proficiency_gained',
          title: `熟练项获得：${plan.targetProficiencyName}`,
          detail: `休整训练落账 → ${bucket === 'tools' ? '工具' : '语言'}`,
        });
        return `${charName} 训练完成，获得${bucket === 'tools' ? '工具' : '语言'}熟练「${plan.targetProficiencyName}」`;
      }
      return `${charName} 训练完成（「${plan.targetProficiencyName}」已存在，跳过）`;
    }
    if ((plan.kind === 'crafting' || plan.kind === 'scrollScribing') && plan.targetItemId) {
      const item = equipmentStore.getById(plan.targetItemId);
      if (item) {
        const created = characterStore.addEquipment(characterId, {
          id: item.id,
          name: item.name,
          category: item.category,
          subtype: item.subtype,
          quantity: 1,
          price: item.price,
        });
        if (created) {
          pushCharacterLog(characterId, {
            category: 'item',
            kind: 'downtime_item_gained',
            title: `休整产出：${item.name} ×1`,
            detail: plan.kind === 'scrollScribing' ? '抄录卷轴完成' : '手作完成',
          });
          return `${charName} 完成「${plan.targetText}」，已发放 ${item.name} ×1`;
        }
      }
      return `${charName} 完成「${plan.targetText}」，产出发放失败（条目缺失），请 DM 手动补发`;
    }
    return `${charName} 完成「${plan.targetText}」（无自动产出，请 DM 按活动奖励备注手动发放）`;
  }

  /** 休整推进结算：团队时钟推进 + 全体隔离角色独立计时器推进 + 逐日结算计划（进度/扣费/休养触发/完成产出） */
  async function settleDowntimeAdvance(days: number): Promise<string[]> {
    if (!linkedArc || !linkedScene || linkedScene.sceneType !== 'downtime') return [];
    const dt = linkedScene.downtimeInfo ?? {};
    const isolations: Record<string, CharacterDowntimeState> = { ...(dt.isolations ?? {}) };
    const summaries: string[] = [];
    let changed = false;

    for (const [characterId, state] of Object.entries(isolations)) {
      if (!state?.isolated) continue;
      const plan = state.plan;
      const active = plan?.status === 'active';
      const nextState = advanceTimer(state, days);
      if (!active) {
        isolations[characterId] = nextState;
        changed = true;
        continue;
      }
      const char = characterStore.get(characterId);
      if (!char) continue;
      const settlement = settlePlanDays(nextState.entries, (state.timerDays ?? 0) + 1, days, plan!, char.currency?.gp ?? 0);

      if (settlement.totalGpSpent > 0) {
        characterStore.update(characterId, {
          currency: { ...char.currency, gp: Math.max(0, (char.currency?.gp ?? 0) - settlement.totalGpSpent) },
        });
        pushCharacterLog(characterId, {
          category: 'item',
          kind: 'downtime_cost',
          title: `休整支出 ${settlement.totalGpSpent} gp`,
          detail: `${plan!.targetText}（${days} 天）`,
        });
      }
      if (settlement.results.some(r => r.reason === 'insufficientFunds')) {
        summaries.push(`${char.name} 休整支出欠费（gp 不足），欠费日 0 进度`);
        pushCharacterLog(characterId, {
          category: 'growth',
          kind: 'downtime_fund_short',
          title: '休整支出欠费',
          detail: `${plan!.targetText} 每日 ${plan!.dailyCostGp ?? 0} gp`,
        });
      }

      let finalPlan = settlement.finalPlan;
      if (settlement.needsRecuperationCheck) {
        finalPlan = { ...finalPlan, recuperationPending: true };
        // 检定提示取自活动预置（plan 不冗余存 checkKind/dc）
        const activity = (dt.activities ?? []).find(a => a?.id === plan!.activityId);
        const hint = activity?.checkKind
          ? `建议检定：${activity.checkKind}${activity.dc ? ` DC${activity.dc}` : ''}`
          : '可在圆桌发起检定';
        summaries.push(`${char.name} 休养满 ${RECUPERATION_TRIGGER_WORKDAYS} 工日，效果选择已解锁（${hint}）`);
        pushCharacterLog(characterId, {
          category: 'growth',
          kind: 'downtime_check_due',
          title: '休养检定点：效果选择已解锁',
          detail: hint,
        });
      }
      if (settlement.completed) {
        summaries.push(applyPlanCompletion(characterId, finalPlan));
      }

      const credited = settlement.results.filter(r => r.credited).length;
      summaries.unshift(`${char.name}：+${credited}/${days} 工日（${plan!.targetText} ${finalPlan.progressWorkdays}/${finalPlan.workdayCost}）`);

      isolations[characterId] = {
        ...nextState,
        plan: settlement.completed ? undefined : finalPlan,
        planHistory: [
          ...(nextState.planHistory ?? []),
          ...(settlement.completed ? [finalPlan] : []),
        ],
      };
      changed = true;
    }

    if (!changed) return summaries;
    const nextArc = updateScene(linkedArc, linkedScene.id, {
      downtimeInfo: { ...dt, isolations },
    });
    try {
      await storyStore.saveArc(nextArc);
    } catch (e: any) {
      alert(`休整结算保存失败（${e?.message || '未知错误'}），请刷新后核对进度`);
    }
    return summaries;
  }

  async function handleAdvanceDowntime(days: number) {
    const d = Math.max(1, Math.floor(days));
    advanceGameMinutes(d * 1440);
    const planSummaries = await settleDowntimeAdvance(d);
    const planText = planSummaries.length > 0 ? `\n${planSummaries.join('\n')}` : '';
    setRestSummary(`休整推进 ${d} 天（+${d * 1440} 分钟）${planText}`);
  }

  return (
    <div className="rounded-xl border dark:border-border-dark light:border-border-light dark:bg-bg-dark/40 light:bg-card-light p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-primary">
          <Clock className="w-4 h-4" /> 现在
        </span>
        <span className="text-sm font-semibold dark:text-text-dark light:text-text-light">
          {world.dateText} · {pad(world.hour)}:{pad(world.minute)} <span className="text-xs dark:text-gray-400 light:text-text-light-muted">（{world.timeOfDay}）</span>
        </span>
        {resolved.sessionNo !== undefined && (
          <span className="text-[11px] dark:text-gray-400 light:text-text-light-muted">第 {resolved.sessionNo} 场</span>
        )}
        <span className="flex items-center gap-1 text-xs dark:text-gray-400 light:text-text-light-muted">
          <MapPin className="w-3.5 h-3.5" />
          {resolved.location.name || '地点未定'}
          {resolved.location.region ? ` · ${resolved.location.region}` : ''}
        </span>
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${TRACK_CLS[resolved.track]}`}>
          <Route className="w-3 h-3" /> {TRACK_LABEL[resolved.track]}
        </span>
        <span className="flex min-w-0 items-center gap-1 text-xs dark:text-gray-300 light:text-text-light">
          <Target className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{nodeText}</span>
        </span>
        <div className="ml-auto flex items-center gap-1">
          {linkedArc && linkedScene && (
            <button className={btnCls} onClick={() => onOpenScene(linkedArc.id, linkedScene.id)}>
              打开场景 <ChevronRight className="w-3 h-3" />
            </button>
          )}
          <button className={btnCls} onClick={() => setEditing(true)}>
            <Edit3 className="w-3.5 h-3.5" /> 编辑
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t dark:border-border-dark/70 light:border-border-light/70 pt-2">
        <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted">时间推进</span>
        <button className={btnCls} onClick={() => advanceGameMinutes(10)}><Plus className="w-3 h-3" /> 10 分钟</button>
        <button className={btnCls} onClick={() => advanceGameMinutes(60)}><Plus className="w-3 h-3" /> 1 小时</button>
        <button className={btnCls} onClick={() => setShortRestOpen(true)} title="全团短休：花费生命骰恢复生命，恢复短休资源并推进 1 小时">短休（全团 +1 时）</button>
        <button className={btnCls} onClick={() => handleRest('long')} title="全团长休：恢复全部资源、生命与生命骰，并推进 8 小时">长休（全团 +8 时）</button>
        {linkedScene?.sceneType === 'downtime' && (
          <>
            <input
              type="number"
              min={1}
              value={downtimeDays}
              onChange={e => setDowntimeDays(Math.max(1, Number(e.target.value) || 1))}
              className="w-16 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 px-2 py-1 text-xs"
            />
            <button className={btnCls} onClick={() => handleAdvanceDowntime(downtimeDays)} title="休整场景：按天数推进游戏时钟">
              推进 {downtimeDays} 天（休整）
            </button>
          </>
        )}
        <span className="ml-auto text-[11px] dark:text-gray-500 light:text-text-light-muted">时间以游戏时钟为准，同步到全站</span>
      </div>

      {restSummary && (
        <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] text-primary">
          <span className="flex-1 whitespace-pre-line">{restSummary}</span>
          <button onClick={() => setRestSummary('')} title="关闭"><X className="w-3 h-3" /></button>
        </div>
      )}

      {shortRestOpen && (
        <ShortRestDialog
          onClose={() => setShortRestOpen(false)}
          onConfirm={spend => {
            setShortRestOpen(false);
            handleRest('short', spend);
          }}
        />
      )}

      {editing && (
        <NowEditor
          arcs={arcs}
          now={now}
          onClose={() => setEditing(false)}
          onSave={patch => {
            storyNowStore.update(patch);
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

interface EditorProps {
  arcs: StoryArc[];
  now: StoryNow;
  onClose: () => void;
  onSave: (patch: Partial<StoryNow>) => void;
}

function NowEditor({ arcs, now, onClose, onSave }: EditorProps) {
  const [arcId, setArcId] = useState(() => findArcOfScene(arcs, now.sceneId ?? '')?.id ?? '');
  const [sceneId, setSceneId] = useState(now.sceneId ?? '');
  const [freeLabel, setFreeLabel] = useState(now.freeLabel ?? '');

  const selectedArc = useMemo(() => arcs.find(a => a.id === arcId) ?? null, [arcs, arcId]);
  const sceneOptions = useMemo(
    () => (selectedArc ? selectedArc.chapters.flatMap(ch => ch.scenes.map(sc => ({ chapter: ch.title, scene: sc }))) : []),
    [selectedArc]
  );
  const selectedScene = sceneOptions.find(o => o.scene.id === sceneId)?.scene ?? null;

  function handleSave() {
    onSave({
      sceneId: sceneId || undefined,
      freeLabel: sceneId ? undefined : (freeLabel.trim() || undefined),
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 light:bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-lg space-y-3 rounded-xl border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-card-light p-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold dark:text-text-dark light:text-text-light">编辑「现在」</h3>
          <button onClick={onClose}><X className="w-4 h-4 dark:text-gray-400 light:text-text-light-muted" /></button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs dark:text-gray-400 light:text-text-light-muted mb-1">剧情线</label>
            <select
              className={inputCls}
              value={arcId}
              onChange={e => { setArcId(e.target.value); setSceneId(''); }}
            >
              <option value="">自由推进</option>
              {arcs.map(a => <option key={a.id} value={a.id}>{a.title}（{TRACK_LABEL[a.kind]}）</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs dark:text-gray-400 light:text-text-light-muted mb-1">当前场景</label>
            <select className={inputCls} value={sceneId} onChange={e => setSceneId(e.target.value)} disabled={!selectedArc}>
              <option value="">未指定场景</option>
              {sceneOptions.map(({ chapter, scene }) => (
                <option key={scene.id} value={scene.id}>{chapter} / {scene.title}</option>
              ))}
            </select>
          </div>
        </div>

        {selectedScene ? (
          <div className="rounded-lg border dark:border-border-dark light:border-border-light dark:bg-black/10 light:bg-bg-light-2 px-2.5 py-2 text-xs dark:text-gray-400 light:text-text-light-muted">
            <span className="dark:text-gray-500 light:text-text-light-muted">派生自场景：</span>
            <span className="ml-1 dark:text-text-dark light:text-text-light">{selectedScene.title}</span>
            <span className="ml-2">{selectedScene.location.name || '地点未定'}</span>
            {selectedScene.time.sessionNo !== undefined && <span className="ml-2">第 {selectedScene.time.sessionNo} 场</span>}
          </div>
        ) : (
          <div>
            <label className="block text-xs dark:text-gray-400 light:text-text-light-muted mb-1">自由推进标签</label>
            <input className={inputCls} value={freeLabel} onChange={e => setFreeLabel(e.target.value)} placeholder="例如：夜探灰港仓库" />
          </div>
        )}

        <p className="text-[11px] dark:text-gray-500 light:text-text-light-muted">「现在」指向场景后，标题、地点、场次与轨道均由场景派生；未选场景即为自由推进。时间在顶部按行动推进，不在此处预设。</p>

        <div className="flex justify-end gap-2">
          <button className={btnCls} onClick={onClose}>取消</button>
          <button className={btnCls} onClick={handleSave}>保存现在</button>
        </div>
      </div>
    </div>
  );
}
