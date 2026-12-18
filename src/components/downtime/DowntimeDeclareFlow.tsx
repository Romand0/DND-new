// 休整计划声明分步向导（纠偏版：五类静态活动卡，玩家自行声明，无 DM 活动库）：
// 步骤 1 活动类型 → 2 承担角色 → 3 目标择取（按 kind 条件出现）→ 4 耗时与支出确认（价格派生默认值可改）→ 提交。
// 手作（crafting）提交走 DM 审批通道（decision-request），其余四类即时生效；
// profession/recuperation 为持续型（ongoing），无完成目标，仅由 DM 收回入口或换活动终止。
// resumePlan：携带旧计划快照重走声明（继续以前的活动），预填全部字段并直接落到确认步。
import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, GraduationCap, Hammer, HeartPulse, ScrollText, Wrench } from 'lucide-react';
import EquipmentPicker from '@/components/EquipmentPicker';
import { isMagicGenerator } from '@/data/magicGenerators';
import { isScrollEquipmentItem } from '@/data/spellScrolls';
import { declareDowntimePlan, declareDowntimeCraft } from '@/lib/downtimePortalApi';
import type { Character } from '@/types/character';
import type { EquipmentItem } from '@/types/equipment';
import type { DowntimeActivityKind, DowntimePlan } from '@/types/story';

export const DOWNTIME_KIND_LABEL: Record<DowntimeActivityKind, string> = {
  crafting: '手作',
  profession: '专业实践',
  recuperation: '休养',
  training: '训练',
  scrollScribing: '抄录卷轴',
};

// 五类静态活动卡：即玩家声明内容本身（kind + 目标 + 工日 + 每日支出），无 DM 预置
const KIND_CARDS: { kind: DowntimeActivityKind; icon: typeof Hammer; desc: string }[] = [
  { kind: 'crafting', icon: Hammer, desc: '制作物品，需 DM 审批工具与条件' },
  { kind: 'profession', icon: Wrench, desc: '持续型：以专长谋生，无固定产出' },
  { kind: 'recuperation', icon: HeartPulse, desc: '持续型：每 3 工日触发一次休养检定' },
  { kind: 'training', icon: GraduationCap, desc: '学习语言或工具熟练项' },
  { kind: 'scrollScribing', icon: ScrollText, desc: '从卷轴库选定一条卷轴抄录' },
];

interface Props {
  characters: Character[];
  /** 占用中的角色 id（pendingApproval/active），选择时提示 */
  occupyingCharacterIds: Set<string>;
  /** 指定活动类型（跳过类型选择步） */
  initialKind?: DowntimeActivityKind;
  /** 旧计划快照（继续以前的活动）：预填全部字段并直接落到确认步 */
  resumePlan?: DowntimePlan & { characterId: string };
  onClose: () => void;
  /** 声明成功回调（message 已含结果描述，调用方刷新投影） */
  onDeclared: (message: string) => void | Promise<void>;
}

// 手作候选：排除魔法生成器与卷轴（卷轴走 scrollScribing）
const isCraftableItem = (item: EquipmentItem): boolean =>
  !isMagicGenerator(item) && !isScrollEquipmentItem(item);

// 价格派生（统一换算铜币 → gp）：工日 = 每 5 gp 折 1 工日向上取整至少 1；每日支出 = 半价原料按工日分摊取整
function priceToGp(price: EquipmentItem['price']): number {
  const { amount = 0, unit = 'gp' } = price ?? {};
  const floored = Math.floor(amount);
  const copper = unit === 'pp' ? floored * 1000 : unit === 'gp' ? floored * 100 : unit === 'ep' ? floored * 20 : unit === 'sp' ? floored * 10 : floored;
  return copper / 100;
}
function deriveWorkdays(gp: number): number {
  return Math.max(1, Math.ceil(gp / 5));
}
function deriveDailyGp(gp: number, workdays: number): number {
  return Math.max(0, Math.round((gp / 2) / workdays));
}

export default function DowntimeDeclareFlow({ characters, occupyingCharacterIds, initialKind, resumePlan, onClose, onDeclared }: Props) {
  // resumePlan 直接落到确认步（有目标类型为第 4 步，持续型为第 3 步）
  const [step, setStep] = useState(resumePlan ? ((resumePlan.kind === 'crafting' || resumePlan.kind === 'scrollScribing' || resumePlan.kind === 'training') ? 4 : 3) : 1);
  const [kind, setKind] = useState<DowntimeActivityKind | null>(initialKind ?? resumePlan?.kind ?? null);
  const [characterId, setCharacterId] = useState(resumePlan?.characterId ?? '');
  const [targetText, setTargetText] = useState(resumePlan?.targetText ?? '');
  const [targetItemId, setTargetItemId] = useState<string | undefined>(resumePlan?.targetItemId);
  const [profKind, setProfKind] = useState<'tools' | 'languages'>(resumePlan?.targetProficiencyKind ?? 'tools');
  const [workdays, setWorkdays] = useState(resumePlan && !resumePlan.ongoing && resumePlan.workdayCost > 0 ? resumePlan.workdayCost : 1);
  const [dailyGp, setDailyGp] = useState(resumePlan?.dailyCostGp ?? 0);
  const [continueProgress, setContinueProgress] = useState(Boolean(resumePlan && resumePlan.progressWorkdays > 0));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<'craft' | 'scroll' | 'tool'>('craft');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const needsTarget = kind === 'crafting' || kind === 'scrollScribing' || kind === 'training';
  const targetStepNo = 3;
  const confirmStepNo = needsTarget ? 4 : 3;
  const resumedProgress = resumePlan && continueProgress ? Math.max(0, Math.round(resumePlan.progressWorkdays)) : undefined;

  function handlePicked(item: EquipmentItem) {
    setPickerOpen(false);
    const gp = priceToGp(item.price);
    if (pickerMode === 'tool') {
      setProfKind('tools');
      setTargetText(item.name);
      setTargetItemId(undefined);
      return;
    }
    // 从库选定条目：按价格派生默认工日与支出（玩家可在确认步修改）
    setTargetText(item.name);
    setTargetItemId(item.id);
    setWorkdays(deriveWorkdays(gp));
    setDailyGp(deriveDailyGp(gp, deriveWorkdays(gp)));
  }

  function pickKind(k: DowntimeActivityKind) {
    setKind(k);
    setError('');
    setStep(2);
  }

  function validateStep(current: number): string {
    if (current === 2) {
      if (!characterId) return '请选择承担角色';
      if (occupyingCharacterIds.has(characterId)) return '该角色已有进行中的休整计划';
      return '';
    }
    if (current === targetStepNo && needsTarget) {
      if (kind === 'scrollScribing' && !targetItemId) return '请从卷轴库选择卷轴';
      if (!targetText.trim()) return kind === 'training' ? (profKind === 'tools' ? '请输入工具名' : '请输入语言名') : '请选择或输入目标';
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
    if (!kind || !characterId) { setError('数据不完整，请重新选择'); return; }
    setSending(true);
    setError('');
    try {
      if (kind === 'crafting') {
        const t = targetText.trim();
        if (!t) { setError('请选择或输入制作目标'); return; }
        await declareDowntimeCraft({
          characterId,
          decisionKind: 'downtime_craft',
          decisionLabel: `手作审批：${t}`,
          note: `需 ${Math.max(1, Math.round(workdays))} 个工日${dailyGp > 0 ? ` · 每日 ${Math.round(dailyGp)} gp` : ''}`,
          downtimeCraft: {
            kind: 'crafting',
            targetText: t,
            ...(targetItemId ? { targetItemId } : {}),
            workdayCost: Math.max(1, Math.round(workdays)),
            ...(dailyGp > 0 ? { dailyCostGp: Math.round(dailyGp) } : {}),
          },
        });
        await onDeclared('手作申请已提交，等待 DM 审批');
        return;
      }
      if (kind === 'profession' || kind === 'recuperation') {
        await declareDowntimePlan({
          characterId,
          kind,
          targetText: DOWNTIME_KIND_LABEL[kind],
          ongoing: true,
          ...(resumedProgress ? { continueProgress: resumedProgress } : {}),
        });
        await onDeclared(`已声明「${DOWNTIME_KIND_LABEL[kind]}」，以今天为第 1 天开始计时`);
        return;
      }
      const t = targetText.trim();
      if (kind === 'training') {
        await declareDowntimePlan({
          characterId,
          kind: 'training',
          targetText: t,
          targetProficiencyName: t,
          targetProficiencyKind: profKind,
          workdayCost: Math.max(1, Math.round(workdays)),
          ...(dailyGp > 0 ? { dailyCostGp: Math.round(dailyGp) } : {}),
          ...(resumedProgress ? { continueProgress: resumedProgress } : {}),
        });
      } else {
        if (!targetItemId) { setError('请从卷轴库选择卷轴'); return; }
        await declareDowntimePlan({
          characterId,
          kind: 'scrollScribing',
          targetText: t,
          targetItemId,
          workdayCost: Math.max(1, Math.round(workdays)),
          ...(dailyGp > 0 ? { dailyCostGp: Math.round(dailyGp) } : {}),
          ...(resumedProgress ? { continueProgress: resumedProgress } : {}),
        });
      }
      await onDeclared(`已声明「${t}」，以今天为第 1 天开始计时`);
    } catch (e: any) {
      setError(e?.message || '声明失败，请重试');
    } finally {
      setSending(false);
    }
  }

  const stepTitles = ['选择活动', '选择角色', ...(needsTarget ? ['确定目标'] : []), '确认声明'];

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
            <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">新的活动</h3>
            <div className="grid grid-cols-1 gap-1.5">
              {KIND_CARDS.map(card => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.kind}
                    onClick={() => pickKind(card.kind)}
                    className="flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors hover:border-primary hover:bg-primary/5 dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light"
                  >
                    <Icon className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium dark:text-text-dark light:text-text-light">{DOWNTIME_KIND_LABEL[card.kind]}</div>
                      <div className="text-[11px] dark:text-gray-400 light:text-text-light-muted mt-0.5">{card.desc}</div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-gray-400 ml-auto mt-0.5 shrink-0" />
                  </button>
                );
              })}
            </div>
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

        {step === targetStepNo && needsTarget && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">确定目标</h3>
            {(kind === 'crafting' || kind === 'scrollScribing') && (
              <div className="space-y-1.5">
                <label className="text-xs dark:text-gray-400 light:text-text-light-muted">
                  {kind === 'scrollScribing' ? '选择卷轴（唯一来源）' : '选择物品或自由输入'}
                </label>
                <div className="flex gap-2">
                  <input
                    value={targetText}
                    onChange={e => { setTargetText(e.target.value); setTargetItemId(undefined); }}
                    disabled={kind === 'scrollScribing'}
                    placeholder={kind === 'scrollScribing' ? '需从卷轴库选择' : '制作目标名称'}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 dark:text-text-dark light:text-text-light disabled:opacity-60"
                  />
                  <button
                    onClick={() => { setPickerMode(kind === 'scrollScribing' ? 'scroll' : 'craft'); setPickerOpen(true); }}
                    className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-300 light:text-text-light hover:border-primary"
                  >
                    从库选择
                  </button>
                </div>
                {kind === 'crafting' && (
                  <p className="text-[11px] dark:text-gray-500 light:text-text-light-muted">需 DM 审批；审批页会展示角色背包中的工具供核对</p>
                )}
              </div>
            )}
            {kind === 'training' && (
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
                  value={targetText}
                  onChange={e => { setTargetText(e.target.value); setTargetItemId(undefined); }}
                  placeholder={profKind === 'tools' ? '工具名（如 铁匠工具）' : '语言名（如 龙语）'}
                  className="w-full px-2.5 py-1.5 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 dark:text-text-dark light:text-text-light"
                />
              </div>
            )}
          </div>
        )}

        {step === confirmStepNo && kind && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">确认声明</h3>
            <div className="rounded-lg border p-2.5 space-y-1 text-xs dark:border-border-dark light:border-border-light">
              <div className="flex gap-2"><span className="text-gray-400 shrink-0">角色</span><span className="dark:text-text-dark light:text-text-light">{characters.find(c => c.id === characterId)?.name ?? '?'}</span></div>
              <div className="flex gap-2"><span className="text-gray-400 shrink-0">类型</span><span className="dark:text-text-dark light:text-text-light">{DOWNTIME_KIND_LABEL[kind]}</span></div>
              {needsTarget && <div className="flex gap-2"><span className="text-gray-400 shrink-0">目标</span><span className="dark:text-text-dark light:text-text-light">{targetText.trim() || '（未填）'}</span></div>}
              {needsTarget && (
                <>
                  <div className="flex items-center gap-2">
                    <span className="text-gray-400 shrink-0">耗时</span>
                    <input
                      type="number"
                      min={1}
                      value={workdays}
                      onChange={e => setWorkdays(Math.max(1, Math.round(Number(e.target.value) || 1)))}
                      className="w-16 px-1.5 py-0.5 rounded-lg border text-xs dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 dark:text-text-dark light:text-text-light"
                    />
                    <span className="dark:text-gray-400 light:text-text-light-muted">个工日（每天至多记 1 工日）</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-gray-400 shrink-0">支出</span>
                    <input
                      type="number"
                      min={0}
                      value={dailyGp}
                      onChange={e => setDailyGp(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                      className="w-16 px-1.5 py-0.5 rounded-lg border text-xs dark:border-border-dark light:border-border-light dark:bg-black/20 light:bg-bg-light-2 dark:text-text-dark light:text-text-light"
                    />
                    <span className="dark:text-gray-400 light:text-text-light-muted">gp / 天（欠费当日 0 进度）</span>
                  </div>
                  {targetItemId && (
                    <p className="text-[11px] dark:text-gray-500 light:text-text-light-muted">工日与支出已按条目价格派生默认值，可修改</p>
                  )}
                </>
              )}
              {!needsTarget && (
                <p className="text-[11px] dark:text-gray-500 light:text-text-light-muted">
                  持续型活动：无固定完成时间，直到 DM 收回休整期入口或你更换活动为止。
                </p>
              )}
            </div>
            {resumePlan && (resumePlan.progressWorkdays > 0 || resumePlan.ongoing) && (
              <label className="flex items-start gap-2 rounded-lg border border-primary/40 bg-primary/5 px-2.5 py-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={continueProgress}
                  onChange={e => setContinueProgress(e.target.checked)}
                />
                <span className="dark:text-text-dark light:text-text-light">
                  继续以前的活动：沿用「{resumePlan.targetText}」的进度 {resumePlan.progressWorkdays}{resumePlan.ongoing ? '' : `/${resumePlan.workdayCost}`} 工日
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
