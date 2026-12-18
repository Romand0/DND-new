// 休整计划声明分步向导（流程式，替代表单弹窗）：
// 步骤 1 活动确认 → 2 承担角色 → 3 目标择取（按 kind 条件出现）→ 4 耗时与支出确认 + 续进度 → 提交。
// 手作（crafting）提交走 DM 审批通道（decision-request），其余四类即时生效。
import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import EquipmentPicker from '@/components/EquipmentPicker';
import { isMagicGenerator } from '@/data/magicGenerators';
import { isScrollEquipmentItem } from '@/data/spellScrolls';
import { declareDowntimePlan, declareDowntimeCraft } from '@/lib/downtimePortalApi';
import type { Character } from '@/types/character';
import type { EquipmentItem } from '@/types/equipment';
import type { DowntimeActivityKind, DowntimePlan } from '@/types/story';

const KIND_LABEL: Record<DowntimeActivityKind, string> = {
  crafting: '手作',
  profession: '专业实践',
  recuperation: '休养',
  training: '训练',
  scrollScribing: '抄录卷轴',
};

export interface FlowActivity {
  id: string;
  label: string;
  kind: DowntimeActivityKind;
  targetText: string;
  costDays: number;
  dailyCostGp: number;
  checkKind?: string;
  dc?: number;
}

interface Props {
  activity: FlowActivity;
  characters: Character[];
  /** 占用中的角色 id（pendingApproval/active），选择时提示 */
  occupyingCharacterIds: Set<string>;
  /** 历史计划（同活动），供「继续以前的活动」延续进度 */
  historyPlan?: DowntimePlan & { characterId: string };
  onClose: () => void;
  /** 声明成功回调（message 已含结果描述，调用方刷新投影） */
  onDeclared: (message: string) => void | Promise<void>;
}

// 手作候选：排除魔法生成器与卷轴（卷轴走 scrollScribing）
const isCraftableItem = (item: EquipmentItem): boolean =>
  !isMagicGenerator(item) && !isScrollEquipmentItem(item);

export default function DowntimeDeclareFlow({ activity, characters, occupyingCharacterIds, historyPlan, onClose, onDeclared }: Props) {
  const [step, setStep] = useState(1);
  const [characterId, setCharacterId] = useState(characters[0]?.id ?? '');
  const [target, setTarget] = useState<{ targetText: string; targetItemId?: string }>({ targetText: activity.targetText });
  const [freeText, setFreeText] = useState('');
  const [profKind, setProfKind] = useState<'tools' | 'languages'>('tools');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<'craft' | 'scroll' | 'tool'>('craft');
  const [continueProgress, setContinueProgress] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const kind = activity.kind;
  const needsPickerTarget = kind === 'crafting' || kind === 'scrollScribing';
  const needsProficiency = kind === 'training';
  const canContinue = Boolean(
    historyPlan
    && historyPlan.activityId === activity.id
    && historyPlan.status === 'revoked'
    && historyPlan.progressWorkdays > 0
    && historyPlan.progressWorkdays < activity.costDays,
  );

  const effectiveTargetText = (): string => {
    if (needsProficiency) return freeText.trim();
    if (kind === 'profession' || kind === 'recuperation') return activity.targetText || activity.label;
    return target.targetText || freeText.trim();
  };

  function handlePicked(item: EquipmentItem) {
    setPickerOpen(false);
    if (pickerMode === 'scroll') {
      setTarget({ targetText: item.name, targetItemId: item.id });
      setFreeText(item.name);
    } else if (pickerMode === 'tool') {
      setProfKind('tools');
      setFreeText(item.name);
    } else {
      setTarget({ targetText: item.name, targetItemId: item.id });
      setFreeText(item.name);
    }
  }

  function validateStep(current: number): string {
    if (current === 2) {
      if (!characterId) return '请选择承担角色';
      if (occupyingCharacterIds.has(characterId)) return '该角色已有进行中的休整计划';
      return '';
    }
    if (current === 3) {
      if (needsProficiency && !freeText.trim()) return profKind === 'tools' ? '请输入工具名' : '请输入语言名';
      if (needsPickerTarget) {
        if (kind === 'scrollScribing' && !target.targetItemId) return '请从卷轴库选择卷轴';
        if (!effectiveTargetText()) return '请选择或输入目标';
      }
      return '';
    }
    return '';
  }

  function goNext() {
    const err = validateStep(step);
    if (err) { setError(err); return; }
    setError('');
    setStep(s => s + 1);
  }

  async function submit() {
    if (!characterId) { setError('请选择角色'); return; }
    setSending(true);
    setError('');
    try {
      if (kind === 'crafting') {
        const t = effectiveTargetText();
        if (!t) { setError('请选择或输入制作目标'); return; }
        await declareDowntimeCraft({
          characterId,
          decisionKind: 'downtime_craft',
          decisionLabel: `手作审批：${t}`,
          note: `活动「${activity.label}」· 需 ${activity.costDays} 个工日${activity.dailyCostGp > 0 ? ` · 每日 ${activity.dailyCostGp} gp` : ''}`,
          downtimeCraft: {
            activityId: activity.id,
            activityLabel: activity.label,
            kind: 'crafting',
            targetText: t,
            ...(target.targetItemId ? { targetItemId: target.targetItemId } : {}),
            workdayCost: activity.costDays,
            ...(activity.dailyCostGp > 0 ? { dailyCostGp: activity.dailyCostGp } : {}),
          },
        });
        await onDeclared('手作申请已提交，等待 DM 审批');
        return;
      }
      const body = {
        characterId,
        activityId: activity.id,
        ...(needsProficiency ? { targetText: freeText.trim(), targetProficiencyName: freeText.trim(), targetProficiencyKind: profKind } : {}),
        ...(needsPickerTarget && target.targetItemId ? { targetText: target.targetText || freeText.trim(), targetItemId: target.targetItemId } : {}),
        ...(canContinue && continueProgress ? { continueProgress: historyPlan!.progressWorkdays } : {}),
      };
      await declareDowntimePlan(body);
      await onDeclared(`已声明「${effectiveTargetText() || activity.label}」，以今天为第 1 天开始计时`);
    } catch (e: any) {
      setError(e?.message || '声明失败，请重试');
    } finally {
      setSending(false);
    }
  }

  const stepTitles = ['确认活动', '选择角色', ...(needsPickerTarget || needsProficiency ? ['确定目标'] : []), '确认耗时与支出'];
  const targetStepNo = 3;
  const confirmStepNo = needsPickerTarget || needsProficiency ? 4 : 3;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-xl dark:bg-bg-dark light:bg-bg-light p-4 space-y-3 max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* 步骤条 */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {stepTitles.map((t, i) => {
            const no = i + 1;
            const done = no < step;
            const active = no === step;
            return (
              <span
                key={t}
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] ${
                  active ? 'bg-primary text-white' : done ? 'bg-emerald-500/15 text-emerald-600' : 'bg-gray-500/10 text-gray-400'
                }`}
              >
                {done ? <Check className="w-3 h-3" /> : null}
                {no}. {t}
              </span>
            );
          })}
        </div>

        {step === 1 && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">新的活动：{activity.label || KIND_LABEL[kind]}</h3>
            <div className="rounded-lg border p-2.5 space-y-1 text-xs dark:border-border-dark light:border-border-light">
              <div className="flex gap-2"><span className="text-gray-400 shrink-0">类型</span><span className="dark:text-text-dark light:text-text-light">{KIND_LABEL[kind]}</span></div>
              {activity.targetText && <div className="flex gap-2"><span className="text-gray-400 shrink-0">目标</span><span className="dark:text-text-dark light:text-text-light">{activity.targetText}</span></div>}
              <div className="flex gap-2"><span className="text-gray-400 shrink-0">耗时</span><span className="dark:text-text-dark light:text-text-light">{activity.costDays} 个工日（每天至多记 1 工日）</span></div>
              {activity.dailyCostGp > 0 && <div className="flex gap-2"><span className="text-gray-400 shrink-0">支出</span><span className="dark:text-text-dark light:text-text-light">每日 {activity.dailyCostGp} gp</span></div>}
              {activity.checkKind && <div className="flex gap-2"><span className="text-gray-400 shrink-0">检定</span><span className="dark:text-text-dark light:text-text-light">{activity.checkKind}{activity.dc ? ` DC${activity.dc}` : ''}</span></div>}
              {kind === 'crafting' && <p className="text-amber-500">该活动需 DM 审批后生效</p>}
              {kind === 'recuperation' && <p className="text-gray-400">每累计 3 个工日触发一次休养检定</p>}
            </div>
            <p className="text-[11px] dark:text-gray-500 light:text-text-light-muted">提交后以今天作为第 1 天开始独立计时。</p>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">选择承担角色</h3>
            <div className="space-y-1.5">
              {characters.map(c => {
                const occupied = occupyingCharacterIds.has(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm cursor-pointer ${
                      characterId === c.id ? 'border-primary bg-primary/10' : 'dark:border-border-dark light:border-border-light'
                    } ${occupied ? 'opacity-60' : ''}`}
                  >
                    <input
                      type="radio"
                      name="downtime-character"
                      checked={characterId === c.id}
                      onChange={() => setCharacterId(c.id)}
                    />
                    <span className="dark:text-text-dark light:text-text-light">{c.name}</span>
                    {occupied && <span className="text-[10px] text-amber-500">已有进行中的计划</span>}
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {step === targetStepNo && (needsPickerTarget || needsProficiency) && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">确定目标</h3>
            {needsPickerTarget && (
              <div className="space-y-1.5">
                <label className="text-xs dark:text-gray-400 light:text-text-light-muted">
                  {kind === 'scrollScribing' ? '选择卷轴' : '选择物品或自由输入'}
                </label>
                <div className="flex gap-2">
                  <input
                    value={freeText}
                    onChange={e => { setFreeText(e.target.value); setTarget(t => ({ ...t, targetText: e.target.value, targetItemId: undefined })); }}
                    placeholder={kind === 'scrollScribing' ? '需从卷轴库选择' : '制作目标名称'}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 dark:text-text-dark light:text-text-light"
                  />
                  <button
                    onClick={() => { setPickerMode(kind === 'scrollScribing' ? 'scroll' : 'craft'); setPickerOpen(true); }}
                    className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-300 light:text-text-light hover:border-primary"
                  >
                    从库选择
                  </button>
                </div>
              </div>
            )}
            {needsProficiency && (
              <div className="space-y-1.5">
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setProfKind('tools')}
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${profKind === 'tools' ? 'border-primary text-primary bg-primary/10' : 'dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted'}`}
                  >
                    工具
                  </button>
                  <button
                    onClick={() => setProfKind('languages')}
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${profKind === 'languages' ? 'border-primary text-primary bg-primary/10' : 'dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted'}`}
                  >
                    语言
                  </button>
                  <button
                    onClick={() => { setProfKind('tools'); setPickerMode('tool'); setPickerOpen(true); }}
                    className="text-xs px-2.5 py-1 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted hover:border-primary"
                  >
                    从工具库选
                  </button>
                </div>
                <input
                  value={freeText}
                  onChange={e => setFreeText(e.target.value)}
                  placeholder={profKind === 'tools' ? '工具名（如 铁匠工具）' : '语言名（如 龙语）'}
                  className="w-full px-2.5 py-1.5 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 dark:text-text-dark light:text-text-light"
                />
              </div>
            )}
          </div>
        )}

        {step === confirmStepNo && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">确认耗时与支出</h3>
            <div className="rounded-lg border p-2.5 space-y-1 text-xs dark:border-border-dark light:border-border-light">
              <div className="flex gap-2"><span className="text-gray-400 shrink-0">角色</span><span className="dark:text-text-dark light:text-text-light">{characters.find(c => c.id === characterId)?.name ?? '?'}</span></div>
              <div className="flex gap-2"><span className="text-gray-400 shrink-0">目标</span><span className="dark:text-text-dark light:text-text-light">{effectiveTargetText() || activity.label}</span></div>
              <div className="flex gap-2"><span className="text-gray-400 shrink-0">耗时</span><span className="dark:text-text-dark light:text-text-light">{activity.costDays} 个工日</span></div>
              {activity.dailyCostGp > 0 && <div className="flex gap-2"><span className="text-gray-400 shrink-0">支出</span><span className="dark:text-text-dark light:text-text-light">每日 {activity.dailyCostGp} gp（欠费当日 0 进度）</span></div>}
            </div>
            {canContinue && (
              <label className="flex items-start gap-2 rounded-lg border border-primary/40 bg-primary/5 px-2.5 py-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={continueProgress}
                  onChange={e => setContinueProgress(e.target.checked)}
                />
                <span className="dark:text-text-dark light:text-text-light">
                  继续以前的活动：沿用「{historyPlan!.targetText}」的进度 {historyPlan!.progressWorkdays}/{activity.costDays} 工日
                </span>
              </label>
            )}
            <p className="text-[11px] dark:text-gray-500 light:text-text-light-muted">
              {kind === 'crafting' ? '提交后进入 DM 审批，审批通过后开始计时。' : '提交后立即生效，以今天为第 1 天。'}
            </p>
          </div>
        )}

        {error && <p className="text-xs text-red-500">{error}</p>}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            onClick={step === 1 ? onClose : () => { setError(''); setStep(s => s - 1); }}
            className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted"
          >
            {step === 1 ? null : <ArrowLeft className="w-3.5 h-3.5" />}
            {step === 1 ? '取消' : '上一步'}
          </button>
          {step < confirmStepNo ? (
            <button
              onClick={goNext}
              className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-primary text-white"
            >
              下一步 <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={() => void submit()}
              disabled={sending}
              className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-primary text-white disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              {sending ? '提交中…' : kind === 'crafting' ? '提交审批' : '确认声明'}
            </button>
          )}
        </div>
      </div>

      {pickerOpen && (
        <EquipmentPicker
          onSelect={handlePicked}
          onClose={() => setPickerOpen(false)}
          filterSelectable={item => {
            if (pickerMode === 'scroll') return isScrollEquipmentItem(item) && !isMagicGenerator(item);
            if (pickerMode === 'tool') return item.category === '工具';
            return isCraftableItem(item);
          }}
        />
      )}
    </div>
  );
}
