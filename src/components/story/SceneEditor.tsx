// 场景编辑器：时间/空间/团队/依赖/计划/片段/私记 + 实体引用
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2, Link2, X, Search } from 'lucide-react';
import type { Character } from '@/types/character';
import type {
  CharacterDowntimeState,
  StoryArc,
  StoryDowntimeActivity,
  StoryDowntimeInfo,
  StoryEntityRef,
  StoryObjectiveKind,
  StoryObjectiveOutcome,
  StoryScene,
  StorySceneStatus,
  StorySceneType,
  StoryTravelInfo,
  TravelPace,
} from '@/types/story';
import {
  advanceTimer,
  createDowntimeState,
  evaluateDayBudget,
  recordTimeEntry,
  setIsolated,
  totalCreditedWorkdays,
} from '@/data/downtimeBudget';
import { settlePlanDay } from '@/data/downtimeSettlement';
import { characterStore } from '@/data/characterStore';
import { equipmentStore } from '@/data/equipmentStore';
import { spellStore } from '@/data/spellStore';
import npcTemplateStore from '@/data/npcTemplateStore';
import combatStore from '@/data/combatStore';
import { createSnippet, nextSceneOrder } from '@/lib/storyModel';
import DowntimeCloseDialog, { type CloseRulingInput } from '@/components/downtime/DowntimeCloseDialog';

interface Props {
  arc: StoryArc;
  scene: StoryScene;
  characters: Character[];
  onChange: (patch: Partial<StoryScene>) => void;
  /** 休整活动投送回调（API 由页面层负责，组件只触发） */
  onDispatchDowntime?: (activityId: string) => void;
  /** 连线目标的全库场景清单（跨剧情线节点网） */
  scenePickerItems?: { scene: StoryScene; arc: StoryArc }[];
  onConnect?: (toId: string, label?: string, bidirectional?: boolean) => void;
  onDisconnect?: (toId: string) => void;
}

const inputCls = 'w-full px-2 py-1.5 rounded-lg dark:bg-black/20 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light text-sm dark:text-text-dark light:text-text-light focus:border-primary outline-none';
const labelCls = 'block text-xs dark:text-gray-400 light:text-text-light-muted mb-1';
const btnCls = 'flex items-center gap-1 px-2 py-1 rounded-lg text-xs border dark:border-border-dark light:border-border-light hover:border-primary/60 hover:text-primary transition-colors';

const STATUS_LABEL: Record<StorySceneStatus, string> = {
  planned: '计划中',
  active: '进行中',
  done: '已完成',
  skipped: '已跳过',
};
const OBJECTIVE_KIND: Record<StoryObjectiveKind, string> = { main: '主线', side: '支线', personal: '个人' };
const OBJECTIVE_OUTCOME: Record<StoryObjectiveOutcome, string> = {
  pending: '待定',
  met: '达成',
  missed: '未达成',
  dropped: '放弃',
};
const SCENE_TYPE_LABEL: Record<StorySceneType, string> = {
  standard: '标准',
  travel: '旅行',
  encounter: '战斗遭遇',
  downtime: '休整',
};
const PACE_LABEL: Record<TravelPace, string> = { fast: '快速', normal: '常规', slow: '慢速' };

export default function SceneEditor({ arc, scene, characters, onChange, onDispatchDowntime, scenePickerItems, onConnect, onDisconnect }: Props) {
  const [connectTarget, setConnectTarget] = useState('');
  const [connectLabel, setConnectLabel] = useState('');
  const [connectBidirectional, setConnectBidirectional] = useState(true);
  const [refSearch, setRefSearch] = useState('');
  const [refSnippetId, setRefSnippetId] = useState<string | null>(null);
  const scenes = arc.chapters.flatMap(ch => ch.scenes).filter(s => s.id !== scene.id);

  const refResults = useMemo<StoryEntityRef[]>(() => {
    const q = refSearch.trim().toLowerCase();
    if (q.length < 1) return [];
    const out: StoryEntityRef[] = [];
    for (const e of equipmentStore.getAll()) {
      if (out.length >= 12) break;
      if (e.name.toLowerCase().includes(q)) out.push({ kind: 'equipment', id: e.id, label: e.name });
    }
    for (const s of spellStore.getAll()) {
      if (out.length >= 12) break;
      if (s.name.toLowerCase().includes(q)) out.push({ kind: 'spell', id: s.id, label: s.name });
    }
    for (const m of npcTemplateStore.getAll()) {
      if (out.length >= 12) break;
      if (m.name.toLowerCase().includes(q)) out.push({ kind: 'monster', id: m.id, label: m.name });
    }
    return out;
  }, [refSearch]);

  const combatOptions = useMemo(
    () => combatStore.getAll().map(r => ({ id: r.id, title: r.title || '未命名战斗', settled: Boolean(r.settledAt) })),
    [],
  );
  const linkedCombatMissing =
    Boolean(scene.combatRecordId) && !combatOptions.some(o => o.id === scene.combatRecordId);

  function toggleRoster(kind: 'present' | 'absent', id: string) {
    const present = scene.roster.characterIds.filter(x => x !== id);
    const absent = scene.roster.absentCharacterIds.filter(x => x !== id);
    if (kind === 'present') {
      const on = scene.roster.characterIds.includes(id);
      onChange({ roster: { ...scene.roster, characterIds: on ? present : [...present, id], absentCharacterIds: absent } });
    } else {
      const on = scene.roster.absentCharacterIds.includes(id);
      onChange({ roster: { ...scene.roster, characterIds: present, absentCharacterIds: on ? absent : [...absent, id] } });
    }
  }

  function addRef(snippetId: string, ref: StoryEntityRef) {
    onChange({
      snippets: scene.snippets.map(s =>
        s.id === snippetId ? { ...s, refs: [...(s.refs ?? []), ref] } : s
      ),
    });
    setRefSnippetId(null);
    setRefSearch('');
  }

  function removeRef(snippetId: string, ref: StoryEntityRef) {
    onChange({
      snippets: scene.snippets.map(s =>
        s.id === snippetId ? { ...s, refs: (s.refs ?? []).filter(r => !(r.kind === ref.kind && r.id === ref.id)) } : s
      ),
    });
  }

  const planned = scene.plannedReward;
  const travel = scene.travelInfo ?? {};
  const downtime = scene.downtimeInfo ?? {};

  function patchTravel(patch: Partial<StoryTravelInfo>) {
    onChange({ travelInfo: { ...travel, ...patch } });
  }
  function patchDowntime(patch: Partial<StoryDowntimeInfo>) {
    onChange({ downtimeInfo: { ...downtime, ...patch } });
  }
  function addActivity(kind: StoryDowntimeActivity['kind'] = 'crafting') {
    const activity: StoryDowntimeActivity = {
      id: crypto.randomUUID(),
      label: '',
      kind,
      assigneeCharacterIds: [],
      costDays: 1,
    };
    patchDowntime({ activities: [...(downtime.activities ?? []), activity] });
  }
  function updateActivity(id: string, patch: Partial<StoryDowntimeActivity>) {
    patchDowntime({ activities: (downtime.activities ?? []).map(a => (a.id === id ? { ...a, ...patch } : a)) });
  }
  function removeActivity(id: string) {
    patchDowntime({ activities: (downtime.activities ?? []).filter(a => a.id !== id) });
  }
  function toggleActivityAssignee(activity: StoryDowntimeActivity, characterId: string) {
    const has = activity.assigneeCharacterIds.includes(characterId);
    updateActivity(activity.id, {
      assigneeCharacterIds: has
        ? activity.assigneeCharacterIds.filter(x => x !== characterId)
        : [...activity.assigneeCharacterIds, characterId],
    });
  }

  const isolations = downtime.isolations ?? {};
  /** 关闭入口裁定弹窗数据；非空时渲染弹窗 */
  const [closeRulings, setCloseRulings] = useState<CloseRulingInput[] | null>(null);

  /** 裁定确认：计入的角色结算当日（credit/扣费/休养触发/完成产出）→ 全部计划撤回 + 释放隔离 + 关闭入口 */
  async function resolveCloseRulings(decisions: Record<string, boolean>) {
    const rulings = closeRulings ?? [];
    const nextIsolations: Record<string, CharacterDowntimeState> = { ...isolations };
    const notes: string[] = [];
    for (const ruling of rulings) {
      const state = nextIsolations[ruling.characterId];
      const plan = state?.plan;
      if (!plan) continue;
      const counted = decisions[ruling.characterId] === true;
      const eligible = evaluateDayBudget(state.entries ?? [], ruling.currentDay).creditedWorkdays > 0;
      let finalPlan = plan;
      if (counted && eligible) {
        const char = characterStore.get(ruling.characterId);
        const res = settlePlanDay({
          entries: state.entries ?? [],
          day: ruling.currentDay,
          plan,
          characterGp: char?.currency?.gp ?? 0,
        });
        if (char && res.gpSpent > 0) {
          characterStore.update(ruling.characterId, {
            currency: { ...char.currency, gp: Math.max(0, (char.currency?.gp ?? 0) - res.gpSpent) },
          });
        }
        finalPlan = res.plan;
        if (res.completed) {
          notes.push(`${ruling.characterName} 计划当日完成`);
        } else {
          notes.push(`${ruling.characterName} 计入当日（${finalPlan.progressWorkdays}/${finalPlan.workdayCost}）`);
        }
      } else {
        notes.push(`${ruling.characterName} 当日${counted ? '超 16h 无法计入' : '不计入'}（保留 ${plan.progressWorkdays}/${plan.workdayCost}）`);
      }
      nextIsolations[ruling.characterId] = {
        ...state,
        isolated: false,
        plan: undefined,
        planHistory: [...(state.planHistory ?? []), { ...finalPlan, status: 'revoked' as const }],
      };
    }
    setCloseRulings(null);
    patchDowntime({ portalOpen: false, isolations: nextIsolations });
    if (notes.length > 0) {
      window.alert(`关闭裁定完成：\n${notes.join('\n')}`);
    }
  }

  function patchIsolation(characterId: string, next: CharacterDowntimeState) {
    patchDowntime({ isolations: { ...isolations, [characterId]: next } });
  }
  function ensureIsolation(characterId: string): CharacterDowntimeState {
    return isolations[characterId] ?? createDowntimeState(characterId, false);
  }
  function toggleIsolated(characterId: string) {
    patchIsolation(characterId, setIsolated(ensureIsolation(characterId), !ensureIsolation(characterId).isolated));
  }
  function advanceIsolated(characterId: string, days: number) {
    patchIsolation(characterId, advanceTimer(ensureIsolation(characterId), days));
  }
  function logNonDowntime(characterId: string, minutes: number, note?: string) {
    patchIsolation(characterId, recordTimeEntry(ensureIsolation(characterId), 'dm_manual', minutes, note));
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className={labelCls}>场景标题</label>
          <input className={inputCls} value={scene.title} onChange={e => onChange({ title: e.target.value })} />
        </div>
        <div>
          <label className={labelCls}>状态</label>
          <select className={inputCls} value={scene.status} onChange={e => onChange({ status: e.target.value as StorySceneStatus })}>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>章节内顺序</label>
          <input
            type="number"
            min={0}
            className={inputCls}
            value={scene.time.order}
            onChange={e => onChange({ time: { ...scene.time, order: Math.max(0, Number(e.target.value) || 0) } })}
          />
        </div>
        {scene.status === 'skipped' && (
          <div className="col-span-2">
            <label className={labelCls}>跳过原因（必填）</label>
            <input className={inputCls} value={scene.skipReason ?? ''} onChange={e => onChange({ skipReason: e.target.value })} />
          </div>
        )}
      </div>

      <section>
        <h4 className="text-xs font-semibold text-primary mb-2">场景类型</h4>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>类型</label>
            <select
              className={inputCls}
              value={scene.sceneType ?? 'standard'}
              onChange={e => onChange({ sceneType: e.target.value as StorySceneType })}
            >
              {Object.entries(SCENE_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>
      </section>

      <section>
        <h4 className="text-xs font-semibold text-primary mb-2">时间 / 地点</h4>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className={labelCls}>游戏日期</label>
            <input type="date" className={inputCls} value={scene.time.gameDate ?? ''} onChange={e => onChange({ time: { ...scene.time, gameDate: e.target.value || undefined } })} />
          </div>
          <div>
            <label className={labelCls}>时刻</label>
            <input
              type="time"
              className={inputCls}
              value={`${String(Math.floor((scene.time.gameMinute ?? 0) / 60)).padStart(2, '0')}:${String((scene.time.gameMinute ?? 0) % 60).padStart(2, '0')}`}
              onChange={e => {
                const [h, m] = e.target.value.split(':').map(Number);
                onChange({ time: { ...scene.time, gameMinute: (h || 0) * 60 + (m || 0) } });
              }}
            />
          </div>
          <div>
            <label className={labelCls}>跑团场次</label>
            <input
              type="number"
              min={0}
              className={inputCls}
              value={scene.time.sessionNo ?? ''}
              onChange={e => onChange({ time: { ...scene.time, sessionNo: e.target.value === '' ? undefined : Number(e.target.value) } })}
            />
          </div>
          <div>
            <label className={labelCls}>地点名</label>
            <input className={inputCls} value={scene.location.name} onChange={e => onChange({ location: { ...scene.location, name: e.target.value } })} />
          </div>
          <div>
            <label className={labelCls}>区域</label>
            <input className={inputCls} value={scene.location.region ?? ''} onChange={e => onChange({ location: { ...scene.location, region: e.target.value || undefined } })} />
          </div>
          <div>
            <label className={labelCls}>沙盘 ID</label>
            <input className={inputCls} value={scene.location.battlegroundId ?? ''} onChange={e => onChange({ location: { ...scene.location, battlegroundId: e.target.value || undefined } })} />
          </div>
        </div>
      </section>

      <section>
        <h4 className="text-xs font-semibold text-primary mb-2">在场 / 缺席</h4>
        <div className="max-h-40 overflow-y-auto rounded-lg border dark:border-border-dark light:border-border-light divide-y divide-border-dark/60">
          {characters.map(c => (
            <div key={c.id} className="flex items-center justify-between px-2 py-1.5 text-sm">
              <span className="truncate dark:text-text-dark light:text-text-light">{c.name}</span>
              <div className="flex items-center gap-3 text-xs">
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scene.roster.characterIds.includes(c.id)}
                    onChange={() => toggleRoster('present', c.id)}
                  />
                  在场
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scene.roster.absentCharacterIds.includes(c.id)}
                    onChange={() => toggleRoster('absent', c.id)}
                  />
                  缺席
                </label>
              </div>
            </div>
          ))}
          {characters.length === 0 && <p className="px-2 py-2 text-xs dark:text-gray-500 light:text-text-light-muted">当前团组暂无角色</p>}
        </div>
      </section>

      <section>
        <h4 className="text-xs font-semibold text-primary mb-2">前置场景</h4>
        <div className="flex flex-wrap gap-2">
          {scenes.map(s => {
            const on = scene.dependsOn.includes(s.id);
            return (
              <button
                key={s.id}
                onClick={() =>
                  onChange({ dependsOn: on ? scene.dependsOn.filter(id => id !== s.id) : [...scene.dependsOn, s.id] })
                }
                className={`px-2 py-1 rounded-lg text-xs border ${on ? 'border-primary text-primary bg-primary/10' : 'dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted'}`}
              >
                {s.title}
              </button>
            );
          })}
          {scenes.length === 0 && <span className="text-xs dark:text-gray-500 light:text-text-light-muted">暂无其他场景</span>}
        </div>
      </section>

      <section>
        <h4 className="text-xs font-semibold text-primary mb-2">场景连接（节点网）</h4>
        <div className="space-y-1 mb-2">
          {(scene.connections ?? []).map(conn => {
            const item = scenePickerItems?.find(e => e.scene.id === conn.toSceneId);
            const bidirectional = item?.scene.connections?.some(c => c.toSceneId === scene.id);
            return (
              <div key={conn.toSceneId} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg dark:bg-black/20 light:bg-bg-light-2 text-sm">
                <div className="min-w-0">
                  <span className="dark:text-text-dark light:text-text-light">{item?.scene.title ?? '（场景已删除）'}</span>
                  {conn.label && <span className="ml-2 text-xs dark:text-gray-500 light:text-text-light-muted">{conn.label}</span>}
                  {bidirectional && <span className="ml-2 text-[10px] px-1 py-0.5 rounded border border-primary/40 text-primary">双向</span>}
                </div>
                <button className="text-xs dark:text-gray-500 light:text-text-light-muted hover:text-red-500" onClick={() => onDisconnect?.(conn.toSceneId)} title="移除连接">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
          {(scene.connections ?? []).length === 0 && (
            <p className="text-xs dark:text-gray-500 light:text-text-light-muted">尚无连接。添加相邻场景后，放映时可一键移动过去。</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="flex-1 min-w-40 px-2 py-1.5 rounded-lg dark:bg-black/20 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light text-sm dark:text-text-dark light:text-text-light focus:border-primary outline-none"
            value={connectTarget}
            onChange={e => setConnectTarget(e.target.value)}
          >
            <option value="">选择相邻场景…</option>
            {(scenePickerItems ?? [])
              .filter(e => e.scene.id !== scene.id && !(scene.connections ?? []).some(c => c.toSceneId === e.scene.id))
              .map(e => (
                <option key={e.scene.id} value={e.scene.id}>
                  {e.arc.title} / {e.scene.title}
                </option>
              ))}
          </select>
          <input
            type="text"
            placeholder="通道标注（如：北门）"
            className="w-40 px-2 py-1.5 rounded-lg dark:bg-black/20 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light text-sm dark:text-text-dark light:text-text-light focus:border-primary outline-none"
            value={connectLabel}
            onChange={e => setConnectLabel(e.target.value)}
          />
          <label className="flex items-center gap-1 text-xs dark:text-gray-400 light:text-text-light-muted cursor-pointer">
            <input type="checkbox" checked={connectBidirectional} onChange={e => setConnectBidirectional(e.target.checked)} />
            双向
          </label>
          <button
            className={btnCls}
            disabled={!connectTarget}
            onClick={() => {
              if (!connectTarget) return;
              onConnect?.(connectTarget, connectLabel.trim() || undefined, connectBidirectional);
              setConnectTarget('');
              setConnectLabel('');
            }}
          >
            <Link2 className="w-3.5 h-3.5" /> 连接
          </button>
        </div>
      </section>

      {scene.sceneType === 'travel' && (
        <section>
          <h4 className="text-xs font-semibold text-primary mb-2">旅行</h4>
          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className={labelCls}>起点</label>
              <input className={inputCls} value={travel.fromLocation ?? ''} onChange={e => patchTravel({ fromLocation: e.target.value || undefined })} />
            </div>
            <div>
              <label className={labelCls}>终点</label>
              <input className={inputCls} value={travel.toLocation ?? ''} onChange={e => patchTravel({ toLocation: e.target.value || undefined })} />
            </div>
            <div>
              <label className={labelCls}>行进天数</label>
              <input
                type="number"
                min={0}
                className={inputCls}
                value={travel.days ?? ''}
                onChange={e => patchTravel({ days: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
            <div>
              <label className={labelCls}>步速</label>
              <select className={inputCls} value={travel.pace ?? 'normal'} onChange={e => patchTravel({ pace: e.target.value as TravelPace })}>
                {Object.entries(PACE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
        </section>
      )}

      {scene.sceneType === 'downtime' && (
        <section>
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-xs font-semibold text-primary">休整</h4>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-xs cursor-pointer" title="开放后玩家可在休整期入口声明计划">
                <input
                  type="checkbox"
                  checked={downtime.portalOpen === true}
                  onChange={e => {
                    if (e.target.checked) {
                      patchDowntime({ portalOpen: true });
                      return;
                    }
                    // 关闭入口：存在 active 计划时先弹裁定（当日计入与否），确认后再撤回
                    const activePlans = Object.entries(isolations)
                      .filter(([, s]) => s.plan?.status === 'active')
                      .map(([cid, s]) => ({
                        characterId: cid,
                        characterName: characters.find(c => c.id === cid)?.name ?? cid,
                        plan: s.plan!,
                        entries: s.entries ?? [],
                        currentDay: Math.max(1, s.timerDays ?? 1),
                      }));
                    if (activePlans.length > 0) {
                      setCloseRulings(activePlans);
                    } else {
                      patchDowntime({ portalOpen: false });
                    }
                  }}
                />
                开放入口
              </label>
              <button className={btnCls} onClick={() => addActivity('crafting')}>
                <Plus className="w-3 h-3" /> 手作
              </button>
              <button className={btnCls} onClick={() => addActivity('profession')}>
                <Plus className="w-3 h-3" /> 专业
              </button>
              <button className={btnCls} onClick={() => addActivity('recuperation')}>
                <Plus className="w-3 h-3" /> 休养
              </button>
              <button className={btnCls} onClick={() => addActivity('training')}>
                <Plus className="w-3 h-3" /> 训练
              </button>
              <button className={btnCls} onClick={() => addActivity('scrollScribing')}>
                <Plus className="w-3 h-3" /> 抄卷轴
              </button>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2 mb-2">
            <div>
              <label className={labelCls}>休整天数</label>
              <input
                type="number"
                min={0}
                className={inputCls}
                value={downtime.days ?? ''}
                onChange={e => patchDowntime({ days: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          </div>
          <div className="space-y-2">
            {(downtime.activities ?? []).map(act => (
              <div key={act.id} className="rounded-lg border dark:border-border-dark light:border-border-light p-2 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">
                    {{ crafting: '手作', profession: '专业实践', recuperation: '休养', training: '训练', scrollScribing: '抄卷轴' }[act.kind ?? 'crafting']}
                  </span>
                  <input
                    className={inputCls}
                    placeholder="活动（制作 / 训练 / 研究 / 社交…）"
                    value={act.label}
                    onChange={e => updateActivity(act.id, { label: e.target.value })}
                  />
                  {onDispatchDowntime && (
                    (act.taskMessageIds ?? []).length > 0 ? (
                      <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">已派发 {act.taskMessageIds!.length}</span>
                    ) : (
                      <button className={`${btnCls} shrink-0`} onClick={() => onDispatchDowntime(act.id)}>
                        投送
                      </button>
                    )
                  )}
                  <button className="text-gray-500 hover:text-red-400" onClick={() => removeActivity(act.id)}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <label className={labelCls}>占用天数</label>
                    <input
                      type="number"
                      min={0}
                      className={inputCls}
                      value={act.costDays}
                      onChange={e => updateActivity(act.id, { costDays: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>每日支出 gp</label>
                    <input
                      type="number"
                      min={0}
                      className={inputCls}
                      value={act.dailyCostGp ?? ''}
                      onChange={e => updateActivity(act.id, { dailyCostGp: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>检定（可选）</label>
                    <input
                      className={inputCls}
                      placeholder="察觉 / 生存…"
                      value={act.checkKind ?? ''}
                      onChange={e => updateActivity(act.id, { checkKind: e.target.value || undefined })}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>DC（可选）</label>
                    <input
                      type="number"
                      min={0}
                      className={inputCls}
                      value={act.dc ?? ''}
                      onChange={e => updateActivity(act.id, { dc: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className={labelCls}>目标（玩家可见展示文本）</label>
                    <input
                      className={inputCls}
                      placeholder={act.kind === 'training' ? '训练内容概览，具体语言/工具由玩家声明时择取' : '如 制一把银匕首 / 抄录 火球术 卷轴'}
                      value={act.targetText ?? ''}
                      onChange={e => updateActivity(act.id, { targetText: e.target.value || undefined })}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>绑定条目（产出/卷轴）</label>
                    <input
                      className={inputCls}
                      placeholder="装备库条目 id（可选）"
                      value={act.targetItemId ?? ''}
                      onChange={e => updateActivity(act.id, { targetItemId: e.target.value || undefined })}
                    />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>承担角色</label>
                  <div className="flex flex-wrap gap-2">
                    {characters.map(c => {
                      const on = act.assigneeCharacterIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          onClick={() => toggleActivityAssignee(act, c.id)}
                          className={`px-2 py-1 rounded-lg text-xs border ${on ? 'border-primary text-primary bg-primary/10' : 'dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted'}`}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                    {characters.length === 0 && <span className="text-xs text-gray-500">当前团组暂无角色</span>}
                  </div>
                </div>
              </div>
            ))}
            {(downtime.activities ?? []).length === 0 && <p className="text-xs text-gray-500">尚未添加休整活动</p>}
          </div>

          <div className="mt-3 space-y-2">
            <h4 className="text-xs font-semibold text-primary">隔离态与独立计时器</h4>
            {characters.map(c => {
              const state = isolations[c.id];
              const isolated = Boolean(state?.isolated);
              const timerDays = state?.timerDays ?? 0;
              const credited = totalCreditedWorkdays(state?.entries ?? [], timerDays);
              const overDays = Array.from({ length: timerDays }, (_, i) => i + 1)
                .filter(d => (state?.entries ?? []).filter(e => e.downtimeDay === d).reduce((s, e) => s + (e.minutes || 0), 0) > 960)
                .length;
              return (
                <div key={c.id} className="rounded-lg border border-border-dark p-2 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium dark:text-text-dark light:text-text-light">{c.name}</span>
                    <label className="flex items-center gap-1 text-xs cursor-pointer">
                      <input type="checkbox" checked={isolated} onChange={() => toggleIsolated(c.id)} />
                      隔离
                    </label>
                    <span className="text-[11px] text-gray-400">
                      计时器 {timerDays} 天 · 已记工日 {credited}/{timerDays}
                      {overDays > 0 ? ` · ${overDays} 天超 16h 未记` : ''}
                    </span>
                    <div className="ml-auto flex items-center gap-1">
                      <button className={btnCls} onClick={() => advanceIsolated(c.id, 1)} title="推进该角色独立计时器 1 天（不推进团队时钟）">+1 天</button>
                      <button className={btnCls} onClick={() => logNonDowntime(c.id, 60)} title="按 1 小时记一条非休整耗时">记 1h 非休整</button>
                      <button className={btnCls} onClick={() => logNonDowntime(c.id, 480, '长休')} title="按 8 小时长休记非休整耗时">记长休 8h</button>
                    </div>
                  </div>
                  {(state?.entries ?? []).length > 0 && (
                    <div className="text-[11px] text-gray-400 space-y-0.5">
                      {(state?.entries ?? []).map(e => (
                        <div key={e.id} className="flex items-center gap-2">
                          <span>第 {e.downtimeDay} 天</span>
                          <span>{e.minutes} 分钟</span>
                          <span>
                            {e.source === 'rest_short' ? '短休' : e.source === 'rest_long' ? '长休'
                              : e.source === 'spell_hourly' ? '小时级施法' : 'DM 补记'}
                          </span>
                          {e.note && <span>· {e.note}</span>}
                          <button
                            className="text-gray-500 hover:text-red-400"
                            onClick={() => patchIsolation(c.id, {
                              ...ensureIsolation(c.id),
                              entries: (state?.entries ?? []).filter(x => x.id !== e.id),
                            })}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {characters.length === 0 && <p className="text-xs text-gray-500">当前团组暂无角色</p>}
          </div>
        </section>
      )}

      <section>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-semibold text-primary">计划目标</h4>
          <button
            className={btnCls}
            onClick={() =>
              onChange({
                plannedObjectives: [
                  ...scene.plannedObjectives,
                  { id: crypto.randomUUID(), kind: 'main', title: '', assigneeIds: [], outcome: 'pending' },
                ],
              })
            }
          >
            <Plus className="w-3 h-3" /> 目标
          </button>
        </div>
        <div className="space-y-2">
          {scene.plannedObjectives.map(obj => (
            <div key={obj.id} className="flex items-center gap-2">
              <select
                className={`${inputCls} w-20`}
                value={obj.kind}
                onChange={e => onChange({ plannedObjectives: scene.plannedObjectives.map(o => (o.id === obj.id ? { ...o, kind: e.target.value as StoryObjectiveKind } : o)) })}
              >
                {Object.entries(OBJECTIVE_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input
                className={inputCls}
                placeholder="目标描述"
                value={obj.title}
                onChange={e => onChange({ plannedObjectives: scene.plannedObjectives.map(o => (o.id === obj.id ? { ...o, title: e.target.value } : o)) })}
              />
              <select
                className={`${inputCls} w-24`}
                value={obj.outcome}
                onChange={e => onChange({ plannedObjectives: scene.plannedObjectives.map(o => (o.id === obj.id ? { ...o, outcome: e.target.value as StoryObjectiveOutcome } : o)) })}
              >
                {Object.entries(OBJECTIVE_OUTCOME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <button
                className="dark:text-gray-500 light:text-text-light-muted hover:text-red-400"
                onClick={() => onChange({ plannedObjectives: scene.plannedObjectives.filter(o => o.id !== obj.id) })}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h4 className="text-xs font-semibold text-primary mb-2">计划奖励</h4>
        <div className="grid grid-cols-5 gap-2">
          {(['pp', 'gp', 'ep', 'sp', 'cp'] as const).map(k => (
            <div key={k}>
              <label className={labelCls}>{k.toUpperCase()}</label>
              <input
                type="number"
                min={0}
                className={inputCls}
                value={planned.currency?.[k] ?? 0}
                onChange={e =>
                  onChange({
                    plannedReward: {
                      ...planned,
                      currency: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0, ...(planned.currency ?? {}), [k]: Math.max(0, Number(e.target.value) || 0) },
                    },
                  })
                }
              />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <div>
            <label className={labelCls}>经验</label>
            <input
              type="number"
              min={0}
              className={inputCls}
              value={planned.experience ?? 0}
              onChange={e => onChange({ plannedReward: { ...planned, experience: Math.max(0, Number(e.target.value) || 0) } })}
            />
          </div>
          <div>
            <label className={labelCls}>奖励备注</label>
            <input
              className={inputCls}
              value={planned.notes ?? ''}
              onChange={e => onChange({ plannedReward: { ...planned, notes: e.target.value || undefined } })}
            />
          </div>
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-semibold text-primary">讲述片段（仅 DM 可见）</h4>
          <button className={btnCls} onClick={() => onChange({ snippets: [...scene.snippets, createSnippet()] })}>
            <Plus className="w-3 h-3" /> 片段
          </button>
        </div>
        <div className="space-y-3">
          {scene.snippets.map((sn, idx) => (
            <div key={sn.id} className="rounded-lg border dark:border-border-dark light:border-border-light p-2 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] dark:text-gray-500 light:text-text-light-muted">片段 {idx + 1}</span>
                <div className="flex items-center gap-2">
                  <button className={btnCls} onClick={() => setRefSnippetId(refSnippetId === sn.id ? null : sn.id)}>
                    <Link2 className="w-3 h-3" /> 引用
                  </button>
                  <button className="dark:text-gray-500 light:text-text-light-muted hover:text-red-400" onClick={() => onChange({ snippets: scene.snippets.filter(s => s.id !== sn.id) })}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <textarea
                className={`${inputCls} min-h-24`}
                placeholder="粘贴或撰写讲述文本"
                value={sn.text}
                onChange={e => onChange({ snippets: scene.snippets.map(s => (s.id === sn.id ? { ...s, text: e.target.value } : s)) })}
              />
              {(sn.refs ?? []).length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {(sn.refs ?? []).map(r => (
                    <span key={`${r.kind}:${r.id}`} className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[11px]">
                      {r.label}
                      <button onClick={() => removeRef(sn.id, r)}><X className="w-3 h-3" /></button>
                    </span>
                  ))}
                </div>
              )}
              {refSnippetId === sn.id && (
                <div className="rounded-lg border dark:border-border-dark light:border-border-light p-2 space-y-2">
                  <div className="flex items-center gap-1">
                    <Search className="w-3.5 h-3.5 dark:text-gray-500 light:text-text-light-muted" />
                    <input
                      autoFocus
                      className={inputCls}
                      placeholder="搜索装备 / 法术 / 怪物"
                      value={refSearch}
                      onChange={e => setRefSearch(e.target.value)}
                    />
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {refResults.map(r => (
                      <button key={`${r.kind}:${r.id}`} className="block w-full text-left px-2 py-1 rounded text-xs dark:hover:bg-white/10 light:hover:bg-bg-light-2" onClick={() => addRef(sn.id, r)}>
                        <span className="dark:text-gray-500 light:text-text-light-muted mr-2">{[r.kind]}</span>{r.label}
                      </button>
                    ))}
                    {refSearch && refResults.length === 0 && <p className="text-xs dark:text-gray-500 light:text-text-light-muted">无匹配</p>}
                  </div>
                </div>
              )}
            </div>
          ))}
          {scene.snippets.length === 0 && <p className="text-xs dark:text-gray-500 light:text-text-light-muted">尚未添加片段</p>}
        </div>
      </section>

      <section>
        <label className={labelCls}>DM 私记（玩家永不可见）</label>
        <textarea className={`${inputCls} min-h-20`} value={scene.dmNotes ?? ''} onChange={e => onChange({ dmNotes: e.target.value || undefined })} />
      </section>

      <section className="grid grid-cols-2 gap-2">
        <div>
          <label className={labelCls}>结果备注</label>
          <textarea className={`${inputCls} min-h-16`} value={scene.resultNotes ?? ''} onChange={e => onChange({ resultNotes: e.target.value || undefined })} />
        </div>
        <div>
          <label className={labelCls}>关联战斗记录</label>
          <div className="flex items-center gap-1.5">
            <select
              className={inputCls}
              value={scene.combatRecordId ?? ''}
              onChange={e => onChange({ combatRecordId: e.target.value || undefined })}
            >
              <option value="">未关联</option>
              {combatOptions.map(r => (
                <option key={r.id} value={r.id}>
                  {r.title}
                  {r.settled ? '（已结算）' : ''}
                </option>
              ))}
              {linkedCombatMissing && (
                <option value={scene.combatRecordId}>（记录已删除）</option>
              )}
            </select>
            {scene.combatRecordId && !linkedCombatMissing && (
              <Link
                to={`/combat/${scene.combatRecordId}`}
                className="shrink-0 text-xs text-primary hover:underline"
              >
                打开
              </Link>
            )}
          </div>
          <label className={`${labelCls} mt-2`}>下一场景顺序参考</label>
          <p className="text-xs dark:text-gray-500 light:text-text-light-muted">当前章节下一个空位：{nextSceneOrder(arc.chapters.flatMap(c => c.scenes))}</p>
        </div>
      </section>

      {scene.settlementSummary && (
        <section>
          <label className={labelCls}>结算摘要（完成场景时自动生成）</label>
          <p className="rounded-lg border dark:border-border-dark light:border-border-light dark:bg-black/10 light:bg-bg-light-2 px-2 py-1.5 text-xs dark:text-gray-300 light:text-text-light">{scene.settlementSummary}</p>
        </section>
      )}

      {closeRulings && (
        <DowntimeCloseDialog
          inputs={closeRulings}
          onClose={() => setCloseRulings(null)}
          onResolve={decisions => void resolveCloseRulings(decisions)}
        />
      )}
    </div>
  );
}
