// 玩家回合提交审核卡（DM 端）：ops 可读 diff + 伤害金额可改 → 应用落库或拒绝回执。
// 绑定校验（boundOk）与回合校验（roundOk）由父组件算好传入；应用失败原因走回执广播。
import { useState } from 'react';
import { Swords, ShieldAlert, ShieldCheck, ShieldQuestion, Send, Ban, Zap } from 'lucide-react';
import type { PlayerActionRequest, TurnCommitOp } from '@/types/realtime';
import type { NextHitInjection } from '@/types/combat';

/** next-hit 强化可选伤害类型 */
const INJECT_TYPES = ['火焰', '光耀', '雷鸣', '心灵', '力场', '寒冷', '闪电', '酸液', '毒素', '黯蚀', '挥砍', '穿刺', '钝击', '未分类'];

/** aoe_save op 朝向中文标签（与 PlayerSpectate BEARING_LABELS 同口径） */
const BEARING_LABELS: Record<string, string> = {
  NW: '西北', N: '北', NE: '东北', W: '西', E: '东', SW: '西南', S: '南', SE: '东南',
};

interface Props {
  request: PlayerActionRequest;
  fromName: string;
  actorName: string;
  /** null = 绑定映射未加载（降级提示）；true/false = 绑定匹配校验结果 */
  boundOk: boolean | null;
  roundOk: boolean;
  currentRound: number;
  /** 参战者 ID → 名称（op 中目标/受益人可读化） */
  combatantNames?: Record<string, string>;
  onApply: (ops: TurnCommitOp[], injection?: NextHitInjection) => void;
  onReject: (reason: string) => void;
}

function opText(op: TurnCommitOp, combatantNames?: Record<string, string>): string {
  if (op.kind === 'end-turn') return '结束回合';
  if (op.kind === 'note') {
    const cost = op.actionCost === 'action' ? '（主动作）' : op.actionCost === 'bonus' ? '（附赠动作）' : '';
    return `行动：${op.roundText}${cost}`;
  }
  if (op.kind === 'move') {
    return `移动：到（第 ${op.to.col + 1} 列，第 ${op.to.row + 1} 行）`;
  }
  if (op.kind === 'cast') {
    const cost = op.actionCost === 'action' ? '（主动作）' : op.actionCost === 'bonus' ? '（附赠动作）' : '';
    const slot = op.slotLevel > 0 ? `${op.slotLevel} 环` : '戏法';
    const conc = op.concentration ? '，专注' : '';
    return `施法：${op.spellName}（${slot}${conc}）${op.targetName ? ` → ${op.targetName}` : ''}${cost}`;
  }
  if (op.kind === 'ready-item') {
    return op.itemName ? `换持：${op.slot === 'left' ? '左手' : '右手'} → ${op.itemName}` : `放下${op.slot === 'left' ? '左手' : '右手'}物品`;
  }
  if (op.kind === 'hand-state') {
    const label = op.state === 'action' ? '进入动作中' : op.state === 'unavailable' ? '标记不可用' : '恢复待用';
    return `手持：${op.slot === 'left' ? '左手' : '右手'}${label}`;
  }
  if (op.kind === 'spell-slot') {
    return op.consume ? `消耗 ${op.level} 环法术位` : `恢复 ${op.level} 环法术位`;
  }
  if (op.kind === 'feature-use') {
    const cost = op.poolKey ? `（${op.cost ?? 1} 点）` : '';
    const act = op.activation === 'action' ? '（主动作）' : op.activation === 'bonus' ? '（附赠动作）' : '';
    const targetName = op.targetId ? (combatantNames?.[op.targetId] ?? '') : '';
    const dir = op.direction ? `，朝向${BEARING_LABELS[op.direction] ?? op.direction}` : '';
    return `主动技能：${op.featureName}${targetName ? ` → ${targetName}` : ''}${dir}${cost}${act}`;
  }
  if (op.kind === 'stop-concentration') {
    return '主动停止专注';
  }
  if (op.kind === 'dash') {
    return '疾走（+移动力）';
  }
  if (op.kind === 'dodge') {
    return '回避（至下回合开始，攻击对己劣势、敏捷豁免优势）';
  }
  if (op.kind === 'hide') {
    return `躲藏（隐匿总值 ${op.stealthTotal}，未被定位前攻击劣势/己方优势，一攻揭晓）`;
  }
  if (op.kind === 'search') {
    return `搜索：察觉 ${op.d20}+${op.bonus}=${op.d20 + op.bonus}（对抗全图躲藏者隐匿值，平局不可见）`;
  }
  const roll = `d20 ${op.d20}+${op.bonus}=${op.d20 + op.bonus}`;
  const verdict = op.critical ? '暴击命中' : op.hit ? '命中' : '未命中';
  const ammo = op.ammoCount ? `，弹药 -${op.ammoCount}` : '';
  const dmg = op.hit && op.damage ? `，${op.damage.amount} 点${op.damage.type}` : '';
  const riders = op.hit && op.riders && op.riders.length > 0
    ? `，命中触发：${op.riders.map(r => `${r.featureName}${r.slotLevel ? `（${r.slotLevel.replace('level', '')} 环）` : ''}${r.saveResult ? `（豁免${r.saveResult === 'fail' ? '失败' : '成功'}）` : ''}`).join('、')}`
    : '';
  return `攻击：${op.weaponName} → ${op.targetName}（${roll} vs AC）${verdict}${dmg}${ammo}${riders}`;
}

export default function PlayerActionReviewCard({ request, fromName, actorName, boundOk, roundOk, currentRound, combatantNames, onApply, onReject }: Props) {
  const ops = request.action?.ops ?? [];
  // 伤害金额可编辑：按 op 下标存编辑值（未编辑的 op 用原始 amount）
  const [damageEdits, setDamageEdits] = useState<Record<number, number>>({});
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectInput, setShowRejectInput] = useState(false);
  // 中途注入「下次命中」伤害强化（审批闸门内临时武器增益，入账时折入首个命中并消费）
  const [injectOn, setInjectOn] = useState(false);
  const [injectAmount, setInjectAmount] = useState('5');
  const [injectType, setInjectType] = useState('火焰');
  const [injectCharges, setInjectCharges] = useState('1');
  const hasAttackOp = ops.some((op) => op.kind === 'attack');

  const applyEdits = () => {
    const edited = ops.map((op, i) => {
      if (op.kind === 'attack' && op.damage && damageEdits[i] !== undefined) {
        return { ...op, damage: { ...op.damage, amount: damageEdits[i] } };
      }
      return op;
    });
    let injection: NextHitInjection | undefined;
    if (injectOn) {
      const amount = Math.trunc(Number(injectAmount) || 0);
      const charges = Math.max(1, Math.trunc(Number(injectCharges) || 1));
      if (amount !== 0) injection = { amount, damageType: injectType, charges, label: 'DM 强化' };
    }
    onApply(edited, injection);
  };

  return (
    <div className="p-3 rounded-xl border shadow-lg space-y-2 dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light">
      <div className="flex items-center gap-1.5 text-sm font-bold dark:text-text-dark light:text-text-light">
        <Swords className="w-4 h-4 text-primary shrink-0" />
        玩家回合提交
        {boundOk === true && <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />}
        {boundOk === false && <ShieldAlert className="w-3.5 h-3.5 text-red-500" />}
        {boundOk === null && <ShieldQuestion className="w-3.5 h-3.5 opacity-50" />}
      </div>
      <div className="text-xs space-y-0.5 dark:text-text-dark-muted light:text-text-light-muted">
        <p>
          行动者：{actorName} · 发起者：{fromName}
          {boundOk === true && <span className="text-emerald-500">（绑定已验证）</span>}
          {boundOk === false && <span className="text-red-500">（绑定不匹配，谨慎处理）</span>}
          {boundOk === null && <span className="opacity-60">（绑定未验证）</span>}
        </p>
        {!roundOk && (
          <p className="text-red-500">
            回合已推进（提交时第 {request.round} 轮，当前第 {currentRound} 轮）——应用会被拒绝，请让玩家重新提交
          </p>
        )}
      </div>

      {/* ops 可读列表 + 伤害编辑 */}
      <div className="space-y-1">
        {ops.map((op, i) => (
          <div key={i} className="rounded-lg px-2 py-1.5 text-xs space-y-1 dark:bg-bg-dark light:bg-bg-light-2">
            <div className="dark:text-text-dark light:text-text-light">{opText(op, combatantNames)}</div>
            {op.kind === 'attack' && op.damage && (
              <div className="flex items-center gap-1.5">
                <span className="dark:text-text-dark-muted light:text-text-light-muted">伤害改为</span>
                <input
                  type="number"
                  value={damageEdits[i] ?? op.damage.amount}
                  onChange={(e) => setDamageEdits((prev) => ({ ...prev, [i]: Number(e.target.value) || 0 }))}
                  className="w-20 px-1.5 py-0.5 rounded border text-xs font-mono dark:bg-card-dark dark:border-border-dark dark:text-text-dark light:bg-card-light light:border-border-light light:text-text-light"
                />
                <span className="dark:text-text-dark-muted light:text-text-light-muted">点{op.damage.type}（可在此做抗性减免）</span>
              </div>
            )}
          </div>
        ))}
        {ops.length === 0 && <div className="text-xs opacity-60">（无操作，仅结束回合）</div>}
      </div>

      {/* 中途注入：下一次命中的伤害强化（入账时折入首个命中攻击，经抗性结算后消费） */}
      {hasAttackOp && (
        <div className="rounded-lg px-2 py-1.5 text-xs space-y-1 border dark:border-border-dark light:border-border-light">
          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input type="checkbox" checked={injectOn} onChange={(e) => setInjectOn(e.target.checked)} className="w-3.5 h-3.5 accent-primary" />
            <Zap className="w-3.5 h-3.5 text-primary" />
            <span className="dark:text-text-dark light:text-text-light">注入下次命中强化</span>
          </label>
          {injectOn && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                type="number"
                value={injectAmount}
                onChange={(e) => setInjectAmount(e.target.value)}
                className="w-16 px-1.5 py-0.5 rounded border text-xs font-mono dark:bg-card-dark dark:border-border-dark dark:text-text-dark light:bg-card-light light:border-border-light light:text-text-light"
              />
              <span className="dark:text-text-dark-muted light:text-text-light-muted">点</span>
              <select
                value={injectType}
                onChange={(e) => setInjectType(e.target.value)}
                className="px-1.5 py-0.5 rounded border text-xs dark:bg-card-dark dark:border-border-dark dark:text-text-dark light:bg-card-light light:border-border-light light:text-text-light"
              >
                {INJECT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <span className="dark:text-text-dark-muted light:text-text-light-muted">次数</span>
              <input
                type="number"
                min={1}
                value={injectCharges}
                onChange={(e) => setInjectCharges(e.target.value)}
                className="w-12 px-1.5 py-0.5 rounded border text-xs font-mono dark:bg-card-dark dark:border-border-dark dark:text-text-dark light:bg-card-light light:border-border-light light:text-text-light"
              />
              <span className="opacity-60 dark:text-text-dark-muted light:text-text-light-muted">作用于包内首个命中；无命中则留待下次</span>
            </div>
          )}
        </div>
      )}

      {showRejectInput ? (
        <div className="flex gap-1.5">
          <input
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="拒绝原因（可选）"
            className="flex-1 px-2 py-1 rounded border text-xs dark:bg-card-dark dark:border-border-dark dark:text-text-dark light:bg-card-light light:border-border-light light:text-text-light"
          />
          <button
            onClick={() => onReject(rejectReason.trim() || 'DM 拒绝了该回合提交')}
            className="px-3 py-1 text-xs rounded-lg bg-danger text-white hover:opacity-90 transition-opacity shrink-0"
          >
            确认拒绝
          </button>
          <button
            onClick={() => setShowRejectInput(false)}
            className="px-2 py-1 text-xs rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light shrink-0"
          >
            取消
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <button
            onClick={applyEdits}
            disabled={!roundOk}
            className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs rounded-lg bg-primary text-white hover:bg-primary-dark transition-colors disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5" />
            应用并广播
          </button>
          <button
            onClick={() => setShowRejectInput(true)}
            className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-danger/10 hover:text-danger transition-colors"
          >
            <Ban className="w-3.5 h-3.5" />
            拒绝
          </button>
        </div>
      )}
    </div>
  );
}
