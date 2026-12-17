// 休整计划声明弹窗：按活动 kind 分支目标择取（手作审批 / 抄卷轴选条目 / 训练选熟练项 / 其余直接确认）
import { useState } from 'react';
import EquipmentPicker from '@/components/EquipmentPicker';
import { isMagicGenerator } from '@/data/magicGenerators';
import { isScrollEquipmentItem } from '@/data/spellScrolls';
import { declareDowntimePlan, declareDowntimeCraft } from '@/lib/downtimePortalApi';
import type { Character } from '@/types/character';
import type { EquipmentItem } from '@/types/equipment';
import type { DowntimeActivityKind } from '@/types/story';

export interface DeclareTarget {
  targetText: string;
  targetItemId?: string;
  targetProficiencyName?: string;
  targetProficiencyKind?: 'tools' | 'languages';
}

interface Props {
  activity: {
    id: string;
    label: string;
    kind: DowntimeActivityKind;
    targetText: string;
    costDays: number;
    dailyCostGp: number;
  };
  characters: Character[];
  onClose: () => void;
  /** 声明成功回调（message 已含结果描述，调用方刷新投影） */
  onDeclared: (message: string) => void | Promise<void>;
}

// 手作候选：排除魔法生成器与卷轴（卷轴走 scrollScribing）
const isCraftableItem = (item: EquipmentItem): boolean =>
  !isMagicGenerator(item) && !isScrollEquipmentItem(item);

export default function DeclareDialog({ activity, characters, onClose, onDeclared }: Props) {
  const [characterId, setCharacterId] = useState(characters[0]?.id ?? '');
  const [target, setTarget] = useState<DeclareTarget>({ targetText: activity.targetText });
  const [freeText, setFreeText] = useState('');
  const [profKind, setProfKind] = useState<'tools' | 'languages'>('tools');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<'craft' | 'scroll' | 'tool'>('craft');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const kind = activity.kind;
  const needsPickerTarget = kind === 'crafting' || kind === 'scrollScribing';
  const needsProficiency = kind === 'training';

  const effectiveTarget = (): DeclareTarget => {
    if (needsProficiency) {
      return {
        targetText: freeText.trim(),
        targetProficiencyName: freeText.trim(),
        targetProficiencyKind: profKind,
      };
    }
    if (kind === 'profession' || kind === 'recuperation') {
      return { targetText: activity.targetText || activity.label };
    }
    return { ...target, targetText: target.targetText || freeText.trim() };
  };

  function handlePicked(item: EquipmentItem, quantity?: number) {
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

  async function submit() {
    if (!characterId) { setError('请选择角色'); return; }
    setSending(true);
    setError('');
    try {
      if (kind === 'crafting') {
        const t = effectiveTarget();
        if (!t.targetText) { setError('请选择或输入制作目标'); return; }
        await declareDowntimeCraft({
          characterId,
          decisionKind: 'downtime_craft',
          decisionLabel: `手作审批：${t.targetText}`,
          note: `活动「${activity.label}」· 需 ${activity.costDays} 个工日${activity.dailyCostGp > 0 ? ` · 每日 ${activity.dailyCostGp} gp` : ''}`,
          downtimeCraft: {
            activityId: activity.id,
            activityLabel: activity.label,
            kind: 'crafting',
            targetText: t.targetText,
            ...(t.targetItemId ? { targetItemId: t.targetItemId } : {}),
            workdayCost: activity.costDays,
            ...(activity.dailyCostGp > 0 ? { dailyCostGp: activity.dailyCostGp } : {}),
          },
        });
        await onDeclared('手作申请已提交，等待 DM 审批');
        return;
      }
      const t = effectiveTarget();
      await declareDowntimePlan({ characterId, activityId: activity.id, ...t });
      await onDeclared(`已声明「${t.targetText || activity.label}」，开始独立计时`);
    } catch (e: any) {
      setError(e?.message || '声明失败，请重试');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-xl dark:bg-bg-dark light:bg-bg-light p-4 space-y-3 max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <h3 className="text-sm font-bold dark:text-text-dark light:text-text-light">声明休整计划：{activity.label}</h3>

        {characters.length > 1 && (
          <div className="space-y-1">
            <label className="text-xs dark:text-gray-400 light:text-text-light-muted">角色</label>
            <select
              value={characterId}
              onChange={e => setCharacterId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border text-sm dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light"
            >
              {characters.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        )}

        <div className="text-xs dark:text-gray-400 light:text-text-light-muted">
          需 {activity.costDays} 个工日{activity.dailyCostGp > 0 ? ` · 每日 ${activity.dailyCostGp} gp 支出` : ''}
          {kind === 'crafting' ? ' · 需 DM 审批' : kind === 'recuperation' ? ' · 每 3 工日触发检定' : ''}
        </div>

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

        {error && <p className="text-xs text-red-500">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-xs px-3 py-1.5 rounded-lg border dark:border-border-dark light:border-border-light dark:text-gray-400 light:text-text-light-muted">
            取消
          </button>
          <button
            onClick={() => void submit()}
            disabled={sending}
            className="text-xs px-3 py-1.5 rounded-lg bg-primary text-white disabled:opacity-50"
          >
            {sending ? '提交中…' : kind === 'crafting' ? '提交审批' : '确认声明'}
          </button>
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
