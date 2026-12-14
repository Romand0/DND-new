// 物资通知卡（玩家端只读）：宝藏只读清单 / 装备到货通知。无任何写入或领取入口。
import { Package, PackageCheck } from 'lucide-react';
import type { SupplyPayload } from '@/types/roundTable';

interface Props {
  payload: SupplyPayload;
  createdAt: number;
}

const moneyLine = (c?: SupplyPayload['currency']): string => {
  if (!c) return '';
  const parts: string[] = [];
  if (c.pp) parts.push(`${c.pp} pp`);
  if (c.gp) parts.push(`${c.gp} gp`);
  if (c.ep) parts.push(`${c.ep} ep`);
  if (c.sp) parts.push(`${c.sp} sp`);
  if (c.cp) parts.push(`${c.cp} cp`);
  return parts.join(' · ');
};

export default function SupplyMessageCard({ payload, createdAt }: Props) {
  const isTreasure = payload.supplyKind === 'treasure';
  const money = moneyLine(payload.currency);
  return (
    <div className="rounded-lg border p-3 dark:border-border-dark light:border-border-light space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-bold dark:text-text-dark light:text-text-light">
          {isTreasure ? <Package className="w-4 h-4 text-amber-500" /> : <PackageCheck className="w-4 h-4 text-emerald-500" />}
          {isTreasure ? `宝藏投送：${payload.title ?? '未命名宝藏'}` : `装备到货：${payload.characterName ?? '角色'}`}
        </div>
        <span className="text-[11px] shrink-0 dark:text-text-dark-muted light:text-text-light-muted">
          {new Date(createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>

      {isTreasure && money && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">货币：{money}</div>
      )}

      {(payload.items ?? []).length > 0 && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
          {isTreasure ? '物品：' : '内容：'}
          {(payload.items ?? []).map((it, i) => (
            <span key={i}>{i > 0 ? '、' : ''}{it.name}×{it.quantity}</span>
          ))}
        </div>
      )}

      {isTreasure && typeof payload.experience === 'number' && payload.experience > 0 && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">经验：{payload.experience}</div>
      )}

      {payload.note && (
        <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">附言：{payload.note}</div>
      )}

      <div className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
        {isTreasure ? '只读预览，具体分配由 DM 处理' : '装备已写入该角色背包'}
      </div>
    </div>
  );
}
