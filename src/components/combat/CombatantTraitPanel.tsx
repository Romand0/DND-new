// NPC 回合图鉴特性面板（DM 端，放映模式沙盘下方常驻区块）：
// 当前回合参战者由怪物图鉴模板派生时，展示该条目「其他信息 > 特性」版块；
// 结构化 traits 缺失时回退 features 原文，与 MonsterDetail 展示口径一致。
// 每条特性提供「使用」入口，复用战斗面板同一套路由（引擎 / manual 跳转手动记录）。
import { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Wand2 } from 'lucide-react';
import type { NpcTemplate } from '@/types/combat';
import type { Feature } from '@/types/character';
import { npcTemplateFeatures } from '@/data/npcFeatures';
import RichText from '@/components/RichText';

interface Props {
  template: NpcTemplate;
  /** 点击「使用」时把该条特性交给战斗结算链路（与参战者信息面板同源） */
  onUse?: (feature: Feature) => void;
}

/** 图鉴提取的条目名是中英粘连（如「俯冲攻击DiveAttack」），拆为「中文名（英文名）」展示（复刻 MonsterDetail 锚定正则） */
function splitTraitName(name: string): { zh: string; en: string } {
  const m = name.match(/^([\u4e00-\u9fff（）·]+)\s*(.*)$/);
  const zh = m ? m[1] : name;
  const en = m && m[2] ? m[2].replace(/\s+/g, ' ').trim() : '';
  return { zh, en };
}

export default function CombatantTraitPanel(props: Props) {
  const { template, onUse } = props;
  const [expanded, setExpanded] = useState(true);
  const features = npcTemplateFeatures(template);

  return (
    <div className="rounded-xl border p-3 dark:bg-card-dark dark:border-border-dark light:bg-card-light light:border-border-light">
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center justify-between gap-2"
        title={expanded ? '收起特性' : '展开特性'}
      >
        <span className="flex items-center gap-2 text-sm font-bold dark:text-text-dark light:text-text-light">
          <BookOpen className="w-4 h-4 text-primary" />
          特性
          <span className="text-xs font-normal dark:text-text-dark-muted light:text-text-light-muted">{template.name}</span>
        </span>
        {expanded ? (
          <ChevronUp className="w-4 h-4 dark:text-text-dark-muted light:text-text-light-muted" />
        ) : (
          <ChevronDown className="w-4 h-4 dark:text-text-dark-muted light:text-text-light-muted" />
        )}
      </button>
      {expanded && (
        <div className="mt-2 space-y-2">
          {features.length > 0 ? (
            features.map((f) => {
              const { zh, en } = splitTraitName(f.name);
              return (
                <div key={f.id ?? f.name} className="flex items-start justify-between gap-2 text-sm dark:text-text-dark light:text-text-light">
                  <div className="min-w-0">
                    <span className="font-medium">{zh}</span>
                    {en && <span className="text-xs text-gray-500 ml-1">（{en}）</span>}
                    <RichText text={f.description ?? ''} className="mt-1" />
                  </div>
                  {onUse && (
                    <button
                      type="button"
                      onClick={() => onUse(f)}
                      className="flex-shrink-0 flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors dark:bg-bg-dark-2 light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/15 active:scale-[0.98]"
                      title="使用该特性（未接引擎的跳转手动记录）"
                    >
                      <Wand2 className="w-3 h-3" />
                      使用
                    </button>
                  )}
                </div>
              );
            })
          ) : (
            <div className="text-sm dark:text-text-dark light:text-text-light">无</div>
          )}
        </div>
      )}
    </div>
  );
}
