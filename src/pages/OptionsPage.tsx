import { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Users, Sparkles, Crown, Shield, Search, ChevronDown, ChevronRight } from 'lucide-react';
import optionStore from '@/data/optionStore';
import RichText, { stripRichSyntax } from '@/components/RichText';
import type { CharacterOption, OptionCategory, OptionTrait, ClassTableRow } from '@/types/characterOption';

const CATEGORY_TABS: { key: OptionCategory; label: string; icon: typeof Users }[] = [
  { key: 'race', label: '种族', icon: Users },
  { key: 'background', label: '背景', icon: Sparkles },
  { key: 'class', label: '职业', icon: Crown },
  { key: 'subclass', label: '子职业', icon: Shield },
];

const CATEGORY_LABEL: Record<OptionCategory, string> = {
  race: '种族',
  subrace: '亚种',
  background: '背景',
  class: '职业',
  subclass: '子职业',
};

const ABILITY_ORDER = ['力量', '敏捷', '体质', '智力', '感知', '魅力'];

function AbilityBonusBadges({ bonus }: { bonus: Record<string, number> }) {
  const entries = ABILITY_ORDER.filter((a) => bonus[a]).map((a) => [a, bonus[a]] as const);
  if (!entries.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([a, v]) => (
        <span key={a} className="px-2 py-0.5 rounded-full bg-primary/15 text-primary text-xs font-medium">
          {a} +{v}
        </span>
      ))}
    </div>
  );
}

function MechanicsBadges({ option }: { option: CharacterOption }) {
  const m = option.mechanics || {};
  const badges: string[] = [];
  if (m.size) badges.push(`体型：${m.size}`);
  if (m.speed) badges.push(`速度：${m.speed}尺`);
  if (m.darkvision) badges.push(`黑暗视觉：${m.darkvision}尺`);
  if (m.hitDie) badges.push(`生命骰：d${m.hitDie}`);
  if (m.equipment) badges.push(`装备：${m.equipment}`);
  if (!badges.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5 mb-3">
      {badges.map((b) => (
        <span key={b} className="px-2 py-0.5 rounded-full dark:bg-white/5 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light dark:text-gray-300 light:text-text-light text-xs">
          {b}
        </span>
      ))}
    </div>
  );
}

/** 熟练项集中卡片：同源全部熟练项（豁免/护甲武器/技能/工具/语言）合一张卡，替代散落徽标 */
function ProficienciesCard({ option }: { option: CharacterOption }) {
  const m = option.mechanics || {};
  const groups: { label: string; value: string }[] = [];
  if (m.savingThrows?.length) groups.push({ label: '豁免', value: m.savingThrows.join('、') });
  if (m.proficiencies) groups.push({ label: '护甲与武器', value: m.proficiencies });
  if (m.skills) groups.push({ label: '技能', value: m.skills });
  if (m.tools) groups.push({ label: '工具', value: m.tools });
  if (m.languages) groups.push({ label: '语言', value: m.languages });
  if (groups.length === 0) return null;
  return (
    <div className="mb-4">
      <h4 className="text-sm font-semibold dark:text-gray-300 light:text-text-light mb-2">熟练项</h4>
      <div className="p-3 rounded-lg dark:bg-white/5 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light space-y-2">
        {groups.map((g) => (
          <div key={g.label} className="text-sm">
            <span className="text-xs dark:text-gray-500 light:text-text-light-muted mr-2 inline-block w-20">{g.label}</span>
            <span className="dark:text-gray-300 light:text-text-light">{g.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TraitList({ traits, title }: { traits: OptionTrait[]; title: string }) {
  if (!traits.length) return null;
  return (
    <div className="mb-4">
      <h4 className="text-sm font-semibold dark:text-gray-300 light:text-text-light mb-2">{title}</h4>
      <div className="space-y-2">
        {traits.map((t) => (
          <div key={t.name} className="p-3 rounded-lg dark:bg-white/5 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light">
            <div className="text-sm font-medium dark:text-gray-200 light:text-text-light">
              {t.name}
              {t.nameEn && <span className="ml-2 text-xs dark:text-gray-500 light:text-text-light-muted">{t.nameEn}</span>}
            </div>
            {t.text && <RichText text={t.text} className="mt-1 text-sm dark:text-gray-400 light:text-text-light-muted" />}
            {t.options && t.options.length > 0 && (
              <div className="mt-2 pl-3 border-l-2 dark:border-white/10 light:border-border-light space-y-2">
                <div className="text-xs dark:text-gray-500 light:text-text-light-muted">可选条目（{t.options.length}）</div>
                {t.options.map((o) => (
                  <div key={o.name}>
                    <div className="text-sm dark:text-gray-300 light:text-text-light">
                      {o.name}
                      {o.nameEn && <span className="ml-2 text-xs dark:text-gray-500 light:text-text-light-muted">{o.nameEn}</span>}
                    </div>
                    {o.text && <RichText text={o.text} className="text-xs dark:text-gray-400 light:text-text-light-muted" />}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function ClassTable({ table }: { table: ClassTableRow[] }) {
  if (!table.length) return null;
  // 法术位列取全部行键并集：低等级行的环阶列是「—」，按首行取键会退化成只有 1 环
  const ZH_RING: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const ringNum = (l: string): number | null => {
    const m = l.match(/^([一二三四五六七八九1-9])环$/);
    return m ? (ZH_RING[m[1]] ?? Number(m[1])) : null;
  };
  const slotLabels = Object.keys(
    table.reduce<Record<string, string>>((acc, r) => Object.assign(acc, r.slots), {})
  ).sort((a, b) => {
    const ra = ringNum(a);
    const rb = ringNum(b);
    if (ra !== null && rb !== null) return ra - rb;
    if (ra !== null) return -1;
    if (rb !== null) return 1;
    return 0; // 契约施法列（已知法术/法术位等）保持并集出现序
  });
  return (
    <div className="mb-4">
      <h4 className="text-sm font-semibold dark:text-gray-300 light:text-text-light mb-2">职业表</h4>
      <div className="overflow-x-auto rounded-lg border dark:border-border-dark light:border-border-light">
        <table className="w-full text-xs">
          <thead className="dark:bg-white/5 light:bg-bg-light-2">
            <tr>
              <th className="px-2 py-1.5 text-left dark:text-gray-300 light:text-text-light">等级</th>
              <th className="px-2 py-1.5 text-left dark:text-gray-300 light:text-text-light">熟练</th>
              <th className="px-2 py-1.5 text-left dark:text-gray-300 light:text-text-light">职业特性</th>
              {slotLabels.map((l) => (
                <th key={l} className="px-2 py-1.5 text-left dark:text-gray-300 light:text-text-light">{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.level} className="border-t dark:border-border-dark/60 light:border-border-light/60">
                <td className="px-2 py-1 dark:text-gray-200 light:text-text-light">{r.level}</td>
                <td className="px-2 py-1 dark:text-gray-400 light:text-text-light-muted">+{r.proficiency}</td>
                <td className="px-2 py-1 dark:text-gray-400 light:text-text-light-muted">{r.features.join('，') || '—'}</td>
                {slotLabels.map((l) => (
                  <td key={l} className="px-2 py-1 dark:text-gray-500 light:text-text-light-muted">{r.slots?.[l] ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OptionCard({ option, expanded, highlighted, onToggle }: { option: CharacterOption; expanded: boolean; highlighted?: boolean; onToggle: () => void }) {
  // 建议特征默认只展示前 3 条，点击卡片展开全部
  const [openChars, setOpenChars] = useState<Set<number>>(new Set());
  const toggleChar = (i: number) => {
    setOpenChars((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };
  return (
    <div
      id={`option-card-${option.id}`}
      className={`scroll-mt-4 rounded-xl border dark:bg-white/[0.03] light:bg-card-light overflow-hidden transition-shadow ${
        highlighted ? 'border-primary ring-2 ring-primary/40' : 'dark:border-border-dark light:border-border-light'
      }`}
    >
      <button onClick={onToggle} className="w-full flex items-center gap-3 p-4 text-left dark:hover:bg-white/5 light:hover:bg-bg-light-2 transition-colors">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium dark:text-gray-200 light:text-text-light">{option.name}</span>
            {option.nameEn && <span className="text-xs dark:text-gray-500 light:text-text-light-muted">{option.nameEn}</span>}
            {option.parentName && (
              <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-xs">{option.parentName}</span>
            )}
          </div>
          {option.description && (
            <p className="mt-1 text-xs dark:text-gray-500 light:text-text-light-muted line-clamp-1">{stripRichSyntax(option.description)}</p>
          )}
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {(option.traits.length > 0 || option.table) && (
            <span className="text-xs dark:text-gray-500 light:text-text-light-muted">{option.traits.length} 条特质</span>
          )}
          {expanded ? <ChevronDown className="w-4 h-4 dark:text-gray-500 light:text-text-light-muted" /> : <ChevronRight className="w-4 h-4 dark:text-gray-500 light:text-text-light-muted" />}
        </div>
      </button>
      {expanded && (
        <div className="px-4 pb-4 border-t dark:border-border-dark/60 light:border-border-light/60 pt-3">
          <MechanicsBadges option={option} />
          {option.mechanics?.abilityBonus && (
            <div className="mb-3">
              <AbilityBonusBadges bonus={option.mechanics.abilityBonus} />
            </div>
          )}
          <ProficienciesCard option={option} />
          {option.table && <ClassTable table={option.table} />}
          <TraitList traits={option.traits} title={option.category === 'class' || option.category === 'subclass' ? '职业特性' : '种族特质'} />
          {option.parentTraits && <TraitList traits={option.parentTraits} title={`继承自${option.parentName}的特质`} />}
          {option.feature && (
            <TraitList traits={[option.feature]} title="背景特性" />
          )}
          {option.characteristics && option.characteristics.length > 0 && (
            <div>
              <h4 className="text-sm font-semibold dark:text-gray-300 light:text-text-light mb-2">建议特征</h4>
              <div className="grid gap-2 sm:grid-cols-2">
                {option.characteristics.map((c, i) => {
                  const open = openChars.has(i);
                  return (
                  <div
                    key={i}
                    onClick={() => c.entries.length > 3 && toggleChar(i)}
                    className={`p-2.5 rounded-lg dark:bg-white/5 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light ${c.entries.length > 3 ? 'cursor-pointer dark:hover:border-primary/40 light:hover:border-primary/40 transition-colors' : ''}`}
                  >
                    <div className="text-xs dark:text-gray-500 light:text-text-light-muted mb-1 flex items-center justify-between">
                      <span>
                        d{c.die.replace('d', '')}-{c.kind}
                      </span>
                      {c.entries.length > 3 && (
                        <span className="dark:text-gray-600 light:text-text-light-muted">{open ? '收起' : `展开全部 ${c.entries.length} 条`}</span>
                      )}
                    </div>
                    {(open ? c.entries : c.entries.slice(0, 3)).map((e, j) => (
                      <p key={j} className="text-xs dark:text-gray-400 light:text-text-light-muted leading-relaxed">{e}</p>
                    ))}
                  </div>
                  );
                })}
              </div>
            </div>
          )}
          {option.subclasses && option.subclasses.length > 0 && (
            <div className="mt-2">
              <h4 className="text-sm font-semibold dark:text-gray-300 light:text-text-light mb-2">子职业</h4>
              <div className="flex flex-wrap gap-1.5">
                {option.subclasses.map((s) => (
                  <span key={s} className="px-2 py-0.5 rounded-full dark:bg-white/5 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light text-xs dark:text-gray-300 light:text-text-light">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function OptionsPage() {
  const [category, setCategory] = useState<OptionCategory>('race');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [options, setOptions] = useState<CharacterOption[]>(() => optionStore.getAll());
  const [searchParams] = useSearchParams();
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [highlightMissing, setHighlightMissing] = useState(false);
  const highlightId = searchParams.get('highlight');
  const categoryParam = searchParams.get('category');

  useEffect(() => {
    const unsub = optionStore.subscribe(() => setOptions(optionStore.getAll()));
    setOptions(optionStore.getAll());
    // 预热种子 + 云端覆盖行（异步，就绪后 subscribe 触发重渲染）
    optionStore.fetchAll().catch(() => { /* 离线时保留本地种子 */ });
    return unsub;
  }, []);

  useEffect(() => {
    if (!categoryParam) return;
    if (categoryParam === 'subrace') {
      setCategory('race');
      return;
    }
    if (categoryParam === 'race' || categoryParam === 'background' || categoryParam === 'class' || categoryParam === 'subclass') {
      setCategory(categoryParam);
    }
  }, [categoryParam]);

  useEffect(() => {
    if (!highlightId) {
      setHighlightedId(null);
      setHighlightMissing(false);
      return;
    }
    setExpandedId(highlightId);
    setHighlightedId(highlightId);
    const scrollTimer = window.setTimeout(() => {
      document.getElementById(`option-card-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    const clearTimer = window.setTimeout(() => setHighlightedId(null), 2600);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightId, category, options.length]);

  useEffect(() => {
    if (!highlightId) {
      setHighlightMissing(false);
      return;
    }
    if (options.length === 0) return;
    setHighlightMissing(!options.some((option) => option.id === highlightId));
  }, [highlightId, options]);

  const filtered = useMemo(() => {
    const list = options.filter((o) => o.category === category || (category === 'race' && o.category === 'subrace'));
    if (!search.trim()) return list;
    const q = search.trim().toLowerCase();
    return list.filter(
      (o) => o.name.toLowerCase().includes(q) || o.nameEn.toLowerCase().includes(q) || (o.parentName && o.parentName.toLowerCase().includes(q))
    );
  }, [options, category, search]);

  // 亚种/子职业按母项分组排序
  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      if (a.parentName !== b.parentName) return a.parentName.localeCompare(b.parentName, 'zh');
      return a.name.localeCompare(b.name, 'zh');
    });
  }, [filtered]);

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold dark:text-gray-100 light:text-text-light">角色选项</h1>
        <span className="text-sm dark:text-gray-500 light:text-text-light-muted">{sorted.length} 条 · 玩家手册 2014</span>
      </div>

      {/* 分类切换 */}
      <div className="flex gap-2 mb-4 overflow-x-auto pb-1">
        {CATEGORY_TABS.map((t) => {
          const count = options.filter((o) => o.category === t.key || (t.key === 'race' && o.category === 'subrace')).length;
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setCategory(t.key)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                category === t.key
                  ? 'bg-primary text-white'
                  : 'dark:bg-white/5 light:bg-bg-light-2 dark:text-gray-400 light:text-text-light-muted dark:hover:bg-white/10 light:hover:bg-bg-light-3 dark:hover:text-gray-200 light:hover:text-text-light'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
              <span className={`text-xs ${category === t.key ? 'text-white/70' : 'dark:text-gray-600 light:text-text-light-muted'}`}>{count}</span>
            </button>
          );
        })}
      </div>

      {/* 搜索 */}
      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 dark:text-gray-500 light:text-text-light-muted" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索名称…"
          className="w-full pl-10 pr-4 py-2.5 rounded-lg dark:bg-white/5 light:bg-bg-light-2 border dark:border-border-dark light:border-border-light text-sm dark:text-gray-200 light:text-text-light dark:placeholder:text-gray-600 light:placeholder:text-text-light-muted focus:outline-none focus:border-primary/50"
        />
      </div>

      {highlightMissing && (
        <div className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-600">
          目标条目已变更，未能定位；已保留当前分类。
        </div>
      )}

      {/* 列表 */}
      <div className="space-y-2">
        {sorted.map((o) => (
          <OptionCard
            key={o.id}
            option={o}
            expanded={expandedId === o.id}
            highlighted={highlightedId === o.id}
            onToggle={() => setExpandedId(expandedId === o.id ? null : o.id)}
          />
        ))}
        {sorted.length === 0 && (
          <div className="text-center py-16 dark:text-gray-500 light:text-text-light-muted text-sm">暂无{CATEGORY_LABEL[category]}数据</div>
        )}
      </div>
    </div>
  );
}
