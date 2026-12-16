// DM 圆桌审批卡：展示战斗外施法申报（法术/方式/环级/材料/目标/效果），通过则原子扣费写日志，驳回不扣费。
// 材料不满足时可勾选「豁免材料」，需填写理由；驳回同样需要理由。
import { useState } from 'react';
import { Sparkles, Hourglass, Check, X, AlertTriangle, CheckCircle2, Ban, Dices } from 'lucide-react';
import type { TableMessage } from '@/types/roundTable';
import type { SpellCastRequestPayload, SpellCastDecisionPayload } from '@/types/spellCast';
import * as api from '@/lib/api';
import { parseCastingTimeMinutes } from '@/data/downtimeBudget';
import { recordIsolatedTimeEntry } from '@/data/downtimeIsolation';

interface Props {
  message: TableMessage;
  payload: SpellCastRequestPayload;
  result?: SpellCastDecisionPayload;
  onResolved: () => void;
}

const METHOD_LABELS: Record<string, string> = {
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

export default function SpellDeclarationCard({ message, payload, result, onResolved }: Props) {
  const [reason, setReason] = useState('');
  const [waive, setWaive] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // 信箱增量按 created_at 游标，状态回填不会实时下发；以结果消息判定已决，避免重复审批
  const decided = !!result || message.status === 'answered' || message.status === 'cancelled';
  const isPending = !decided && message.status === 'pending';
  const isProcessing = !decided && message.status === 'processing';
  const applied = result?.applied;
  const cost = payload.cost;

  const resolve = async (approved: boolean) => {
    if (!approved && !reason.trim()) {
      setError('驳回需要填写理由');
      return;
    }
    if (approved && waive && !reason.trim()) {
      setError('豁免材料需要填写理由');
      return;
    }
    setSending(true);
    setError('');
    try {
      const res = await api.sendSpellDecision({
        replyTo: message.id,
        approved,
        reason: reason.trim() || undefined,
        waiveMaterials: approved && waive,
      });
      // 通过且有可计时施法时间：申报角色若在当前休整场景隔离态，时长计入其非休整耗时（幂等重放不重复记）
      if (approved && !res.idempotent && payload.sceneId && payload.characterId) {
        const minutes = parseCastingTimeMinutes(payload.spellMeta.castingTime);
        if (minutes > 0) {
          recordIsolatedTimeEntry(payload.characterId, 'spell_hourly', minutes, `施法：${payload.spellName}`);
        }
      }
      onResolved();
    } catch (e: any) {
      setError(e?.message || '裁定失败，请重试');
    } finally {
      setSending(false);
    }
  };

  const methodLabel = METHOD_LABELS[payload.method] ?? payload.method;
  const levelLabel = payload.method === 'scroll'
    ? (cost.scrollName || '卷轴')
    : payload.method === 'slot' && typeof cost.slotLevel === 'number'
      ? `${cost.slotLevel} 环法术位`
      : '仪式（不占法术位）';

  return (
    <div className="rounded-xl border p-4 border-accent/40 dark:bg-card-dark light:bg-card-light space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-bold dark:text-text-dark light:text-text-light flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-accent" />
          {payload.characterName} · 施法申报：{payload.spellName}
        </div>
        {isPending && (
          <span className="flex items-center gap-1 text-xs text-amber-500 shrink-0">
            <Hourglass className="w-3.5 h-3.5" />
            待审批
          </span>
        )}
        {isProcessing && (
          <span className="flex items-center gap-1 text-xs text-amber-500 shrink-0">
            <Hourglass className="w-3.5 h-3.5" />
            处理中
          </span>
        )}
        {result && (
          <span className={`flex items-center gap-1 text-xs shrink-0 ${result.approved ? 'text-emerald-500' : 'text-red-500'}`}>
            {result.approved ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
            {result.approved ? '已通过' : '已驳回'}
          </span>
        )}
        {!result && message.status === 'answered' && <span className="text-xs text-emerald-500 shrink-0">已裁定</span>}
        {!result && message.status === 'cancelled' && (
          <span className="flex items-center gap-1 text-xs shrink-0 dark:text-text-dark-muted light:text-text-light-muted">
            <Ban className="w-3.5 h-3.5" />
            已撤回
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">
        <div>方式：{methodLabel}</div>
        <div>消耗：{levelLabel}</div>
        <div>施法时间：{payload.spellMeta.castingTime}</div>
        <div>射程：{payload.spellMeta.range}</div>
        <div>持续：{payload.spellMeta.duration}</div>
        <div>成分：{payload.spellMeta.componentsText}</div>
      </div>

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

      {!cost.satisfied && (
        <div className="flex items-center gap-1 text-xs text-amber-500">
          <AlertTriangle className="w-3.5 h-3.5" />
          材料不满足：驳回或勾选豁免材料（需理由）
        </div>
      )}

      <div className="rounded-lg p-3 dark:bg-bg-dark light:bg-bg-light-2 space-y-1 text-xs">
        {payload.targetText && (
          <div className="dark:text-text-dark light:text-text-light">
            <span className="dark:text-text-dark-muted light:text-text-light-muted">目标：</span>
            {payload.targetText}
          </div>
        )}
        {payload.effectText && (
          <div className="dark:text-text-dark light:text-text-light whitespace-pre-wrap">
            <span className="dark:text-text-dark-muted light:text-text-light-muted">预期效果：</span>
            {payload.effectText}
          </div>
        )}
        {payload.roll && (
          <div className="flex items-center gap-1 text-primary font-mono">
            <Dices className="w-3.5 h-3.5" />
            {payload.roll.expression}
            {payload.roll.dice.length > 0 ? `：${payload.roll.dice.join(' + ')}` : ''}
            {payload.roll.bonus !== 0
              ? `${payload.roll.dice.length > 0 ? ' ' : ''}${payload.roll.bonus >= 0 ? '+' : ''}${payload.roll.bonus}`
              : ''}
            {` = ${payload.roll.total}`}
          </div>
        )}
        {payload.note && (
          <div className="dark:text-text-dark-muted light:text-text-light-muted whitespace-pre-wrap">备注：{payload.note}</div>
        )}
        <div className="dark:text-text-dark-muted light:text-text-light-muted">
          {new Date(message.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>

      {result && !result.approved && result.reason && (
        <div className="text-xs text-red-500">驳回理由：{result.reason}</div>
      )}

      {result?.approved && applied && (
        <div className="rounded-lg p-3 border border-emerald-500/30 text-xs space-y-1">
          <div className="flex items-center gap-1 text-emerald-600 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5" />
            已落账
          </div>
          {typeof applied.slotLevel === 'number' && (
            <div className="dark:text-text-dark-muted light:text-text-light-muted">
              消耗 {applied.slotLevel} 环法术位：{applied.slotUsedBefore} → {applied.slotUsedAfter}
            </div>
          )}
          {applied.consumed.length > 0 && (
            <div className="dark:text-text-dark-muted light:text-text-light-muted">
              扣除：{applied.consumed.map((c) => `${c.name} x${c.quantity}`).join('、')}
            </div>
          )}
          {applied.waivedMaterials && <div className="text-amber-500">已豁免材料费用</div>}
        </div>
      )}

      {isPending && (
        <div className="space-y-2 pt-1">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="裁定理由（驳回 / 豁免材料必填）"
            className="w-full px-2.5 py-1.5 rounded-lg border text-xs dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light dark:text-text-dark light:text-text-light outline-none focus:border-primary"
          />
          <label className="flex items-center gap-1.5 text-xs dark:text-text-dark-muted light:text-text-light-muted">
            <input
              type="checkbox"
              checked={waive}
              onChange={(e) => setWaive(e.target.checked)}
            />
            豁免材料（仅通过时生效）
          </label>
          <div className="flex items-center gap-2">
            <button
              onClick={() => resolve(true)}
              disabled={sending}
              className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 transition-colors disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              通过并扣费
            </button>
            <button
              onClick={() => resolve(false)}
              disabled={sending}
              className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-red-500/15 text-red-500 hover:bg-red-500/25 transition-colors disabled:opacity-50"
            >
              <X className="w-3.5 h-3.5" />
              驳回
            </button>
            {error && <span className="text-xs text-red-500">{error}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
