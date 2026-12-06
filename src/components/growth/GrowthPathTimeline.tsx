import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Loader2, Send, Sparkles, Wrench } from 'lucide-react';
import type { Character } from '@/types/character';
import type { CharacterOption } from '@/types/characterOption';
import type { GrowthMilestone } from '@/types/growthTask';
import { buildGrowthPath } from '@/lib/growthPath';
import { auditSystemSelections } from '@/lib/systemSelection';
import type { SystemSelectionAudit } from '@/lib/systemSelection';
import { buildCorrectionTaskDraft, findPendingGrowthTask } from '@/lib/growthCorrection';
import growthTaskStore from '@/data/growthTaskStore';
import SystemSelectionDialog from '@/components/growth/SystemSelectionDialog';

interface Props {
  character: Character;
  options: CharacterOption[];
}

function slotSummary(slots: Record<number, number> | undefined): string {
  if (!slots) return '';
  return Object.entries(slots)
    .map(([level, count]) => `${level}环×${count}`)
    .join('，');
}

function milestoneSummary(milestone: GrowthMilestone): string[] {
  const parts: string[] = [];
  for (const feature of milestone.classFeatures) parts.push(feature.name);
  for (const feature of milestone.subclassFeatures) parts.push(feature.name);
  if (milestone.subclassChoice) {
    parts.push(
      milestone.subclassChoice.required
        ? '选择子职业（必填）'
        : '子职业选择',
    );
  }
  if (milestone.abilityScoreImprovement) {
    parts.push(`属性值提升（${milestone.abilityScoreImprovement.modes.join(' 或 ')}）`);
  }
  const slots = slotSummary(milestone.spellSlots);
  if (slots) parts.push(`法术位 ${slots}`);
  if (milestone.cantripsKnown != null) parts.push(`戏法 ${milestone.cantripsKnown}`);
  if (milestone.spellsKnown != null) parts.push(`已知法术 ${milestone.spellsKnown}`);
  if (milestone.hpGain) parts.push(`生命值 +掷 ${milestone.hpGain.formula}`);
  return parts;
}

export default function GrowthPathTimeline(props: Props) {
  const { character, options } = props;
  const [expanded, setExpanded] = useState(false);
  const [fixAudit, setFixAudit] = useState<SystemSelectionAudit | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishMessage, setPublishMessage] = useState('');
  const path = useMemo(() => buildGrowthPath(character, options), [character, options]);
  const selectionAudits = useMemo(() => auditSystemSelections(character), [character]);
  const visibleLimit = expanded ? 20 : Math.min(20, Math.max(path.effectiveLevel + 4, 8));
  const visibleMilestones = path.milestones.filter((milestone) => milestone.level <= visibleLimit);
  const gapCount = path.milestones.reduce((count, milestone) => count + milestone.gaps.length, 0);
  const subclassNames = new Map(
    path.milestones
      .flatMap((milestone) => milestone.subclassChoice?.candidates ?? [])
      .map((candidate) => [candidate.id, candidate.name]),
  );

  const publishCorrection = async () => {
    if (selectionAudits.length === 0) return;
    setPublishing(true);
    setPublishMessage('');
    try {
      await growthTaskStore.refresh();
      const pending = findPendingGrowthTask(growthTaskStore.getForCharacter(character.id), path.effectiveLevel);
      const draft = buildCorrectionTaskDraft(character, selectionAudits, pending);
      if (!draft) return;
      const prompt = pending
        ? `发布校正任务，并把未完成的 Lv.${pending.targetLevel} 成长任务并入同一任务（旧任务取消）。继续？`
        : `在当前 Lv.${draft.targetLevel} 发布校正任务给玩家。继续？`;
      if (!window.confirm(prompt)) return;
      const task = await growthTaskStore.createCorrection({
        characterId: character.id,
        fromLevel: draft.fromLevel,
        targetLevel: draft.targetLevel,
        pathVersion: draft.pathVersion,
        pathSnapshot: draft.pathSnapshot,
        items: draft.items,
        choices: draft.choices,
        sourceTaskIds: draft.sourceTaskIds,
      });
      setPublishMessage(task ? '校正任务已发布，玩家可在圆桌填写。' : '云端未返回任务，请刷新后重试。');
    } catch (error: any) {
      setPublishMessage(error?.message || '发布校正任务失败');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
          有效等级 {path.effectiveLevel}
        </span>
        <span className="dark:text-text-dark-muted light:text-text-light-muted">
          {path.classKey || '未填写职业'}
          {path.subclassKey ? ` · ${subclassNames.get(path.subclassKey) ?? path.subclassKey}` : ''}
        </span>
        <span className="ml-auto dark:text-text-dark-muted light:text-text-light-muted tabular-nums">
          熟练 +{path.milestones[path.effectiveLevel - 1]?.proficiencyBonus ?? 2}
        </span>
      </div>

      {gapCount > 0 && (
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{gapCount} 处数据缺失，升级时由 DM 手工补充</span>
        </div>
      )}

      {selectionAudits.map((audit) => (
        <div
          key={audit.system}
          className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>
            {audit.system}已选 {audit.selectedCount} / 上限 {audit.limit}
            {audit.over ? '，存在超发成员' : '，尚未选够'}
          </span>
          <button
            type="button"
            onClick={() => setFixAudit(audit)}
            className="ml-auto inline-flex items-center gap-1 rounded border border-rose-500/30 px-1.5 py-0.5 hover:bg-rose-500/10"
          >
            <Wrench className="w-3 h-3" />
            校正选择
          </button>
        </div>
      ))}

      {selectionAudits.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400">
          <Send className="w-3.5 h-3.5 shrink-0" />
          <span>把上述异常项初始化为校正任务，已有未完成任务会一并合并发布。</span>
          <button
            type="button"
            disabled={publishing}
            onClick={() => void publishCorrection()}
            className="ml-auto inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 font-medium text-white disabled:opacity-50"
          >
            {publishing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
            发布校正任务
          </button>
        </div>
      )}
      {publishMessage && (
        <div className="rounded-lg bg-black/5 px-2.5 py-1.5 text-[11px] dark:bg-white/5 dark:text-text-dark light:text-text-light">
          {publishMessage}
        </div>
      )}

      <div className="space-y-1.5">
        {visibleMilestones.map((milestone) => {
          const current = milestone.level === path.effectiveLevel;
          const future = milestone.level > path.effectiveLevel;
          const parts = milestoneSummary(milestone);
          return (
            <div
              key={milestone.level}
              className={`rounded-lg border px-2.5 py-2 ${
                current
                  ? 'border-primary/50 bg-primary/5'
                  : 'dark:border-border-dark light:border-border-light'
              } ${future ? 'opacity-70' : ''}`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-10 shrink-0 text-xs font-bold tabular-nums ${
                    current ? 'text-primary' : 'dark:text-text-dark light:text-text-light'
                  }`}
                >
                  Lv.{milestone.level}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full dark:bg-white/10 light:bg-black/5 dark:text-text-dark-muted light:text-text-light-muted">
                  +{milestone.proficiencyBonus}
                </span>
                {current && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary text-white">当前</span>
                )}
                <span className="ml-auto text-[10px] dark:text-text-dark-muted light:text-text-light-muted">
                  {milestone.hitDie ? `d${milestone.hitDie}` : ''}
                </span>
              </div>
              {parts.length > 0 ? (
                <div className="mt-1 flex flex-wrap gap-1 pl-12">
                  {parts.map((part, index) => (
                    <span
                      key={`${milestone.level}-${part}-${index}`}
                      className="px-1.5 py-0.5 rounded text-xs dark:bg-white/5 light:bg-black/5 dark:text-text-dark light:text-text-light"
                    >
                      {part}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="mt-1 pl-12 text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  本等级无新增特性
                </div>
              )}
              {milestone.gaps.map((gap, index) => (
                <div
                  key={`${milestone.level}-gap-${index}`}
                  className="mt-1 pl-12 text-[11px] text-amber-600 dark:text-amber-400"
                >
                  {gap.message}
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className="w-full py-1.5 text-xs rounded-lg border border-dashed transition-colors flex items-center justify-center gap-1 dark:border-border-dark dark:text-text-dark-muted dark:hover:border-primary dark:hover:text-primary light:border-border-light light:text-text-light-muted light:hover:border-primary light:hover:text-primary"
      >
        {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        {expanded ? '收起至当前等级附近' : '展开 1-20 级完整路径'}
      </button>
      <div className="flex items-center gap-1 text-[10px] dark:text-text-dark-muted light:text-text-light-muted">
        <Sparkles className="w-3 h-3" />
        <span>路径版本 {path.pathVersion.split(':').slice(0, 4).join(' · ')}</span>
      </div>

      {fixAudit && (
        <SystemSelectionDialog character={character} audit={fixAudit} onClose={() => setFixAudit(null)} />
      )}
    </div>
  );
}
