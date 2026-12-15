// 特殊规则管理：集中展示并挂载 5E 之外的规则——三宝书内置补丁、拓展规则书、其他出版物。
// 5E 基础规则常开（含死亡豁免/力竭/休息/专注/掩护等）；可挂载规则按团组写入 campaign.ruleVariants。
// 支持整本书接入（批量挂载该书可挂载规则）或按条选择；内容可见性仍在「团组设置 · 规则书集」。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Sparkles, Check, BookOpen, AlertTriangle } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { fetchCampaign, updateCampaign } from '@/lib/api';
import type { Campaign } from '@/types/campaign';
import type { RuleVariant } from '@/types/ruleVariant';
import { RULE_VARIANTS } from '@/data/ruleVariants';
import { BASE_RULES } from '@/data/baseRules';
import {
  buildRuleSections,
  ruleMountStatus,
  RULE_SECTION_LABEL,
} from '@/data/ruleVariantSections';
import { listPublicationsByCategory } from '@/data/publications';

const CATEGORY_LABEL: Record<RuleVariant['category'], string> = {
  grafted: '嫁接',
  optional: '可选',
  variant: '变体',
  subsystem: '子系统',
};

const STATUS_LABEL: Record<ReturnType<typeof ruleMountStatus>, string> = {
  always: '内嵌常开',
  mountable: '可挂载',
  planned: '待接入引擎',
};

export default function SpecialRules() {
  const { current, campaignRole, refresh: refreshContext } = useCampaign();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [loading, setLoading] = useState(false);

  const isDM = campaignRole === 'dm';

  const load = useCallback(async () => {
    if (!current) return;
    setLoading(true);
    try {
      const detail = await fetchCampaign<Campaign>(current.id);
      setCampaign(detail);
    } catch (e) {
      console.error('[SpecialRules] 加载失败:', e);
    } finally {
      setLoading(false);
    }
  }, [current]);

  useEffect(() => {
    load();
  }, [load]);

  // 拓展来源集合：目录中的拓展书 + 已知拓展书（XGE 等尚未入目录者）
  const expansionSources = useMemo(() => {
    const cats = listPublicationsByCategory();
    return new Set<string>([...cats.expansion.map((p) => p.source), '珊娜萨的万事指南']);
  }, []);

  const sections = useMemo(
    () => buildRuleSections(RULE_VARIANTS, expansionSources),
    [expansionSources],
  );

  const mounted = useMemo(() => new Set(campaign?.ruleVariants ?? []), [campaign]);
  const mountableTotal = useMemo(
    () => RULE_VARIANTS.filter((r) => r.implemented && r.mountable).length,
    [],
  );
  const mountedCount = mountableTotal === 0 ? 0 : mounted.size;

  const applyVariants = async (next: string[]) => {
    if (!current || !campaign) return;
    const prev = campaign.ruleVariants ?? [];
    setCampaign({ ...campaign, ruleVariants: next });
    try {
      await updateCampaign(current.id, { ruleVariants: next });
      await refreshContext();
    } catch (e) {
      alert(`特殊规则更新失败：${e instanceof Error ? e.message : String(e)}`);
      setCampaign({ ...campaign, ruleVariants: prev });
    }
  };

  const toggleRule = async (id: string) => {
    if (!isDM) return;
    const s = new Set(mounted);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    await applyVariants([...s]);
  };

  const mountBook = async (ids: string[], mount: boolean) => {
    if (!isDM || ids.length === 0) return;
    const s = new Set(mounted);
    for (const id of ids) {
      if (mount) s.add(id);
      else s.delete(id);
    }
    await applyVariants([...s]);
  };

  if (!current) {
    return (
      <div className="p-8 text-center text-sm dark:text-text-dark-muted light:text-text-light-muted">
        尚未加入任何团组；特殊规则的挂载以团组为单位
      </div>
    );
  }

  const toggleBtnClass = (on: boolean) => {
    const base = 'px-2.5 py-1 rounded-lg text-xs border transition-colors flex-shrink-0 ';
    const state = on
      ? 'border-primary bg-primary/10 text-primary'
      : 'dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary/50';
    return base + state + (isDM ? '' : ' opacity-60 cursor-not-allowed');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2 dark:text-text-dark light:text-text-light">
          <Sparkles className="w-7 h-7 text-primary" />
          特殊规则
        </h1>
        <p className="mt-1 text-sm dark:text-text-dark-muted light:text-text-light-muted">
          5E 基础规则常开；三宝书补丁、拓展书与其他出版物的规则可按整本或按条挂载到本团组
        </p>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        <span className="px-2.5 py-1 rounded-lg dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light">
          基础规则 {BASE_RULES.length} 条 · 常开
        </span>
        <span className="px-2.5 py-1 rounded-lg dark:bg-bg-dark light:bg-bg-light-2 dark:text-text-dark light:text-text-light">
          可挂载 {mountableTotal} 条 · 已挂载 {mountedCount}
        </span>
        {!isDM && (
          <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-500 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" /> 只读：仅团组 DM 可修改
          </span>
        )}
      </div>

      {/* 5E 基础规则（常开） */}
      <section className="p-4 rounded-xl border dark:border-border-dark light:border-border-light space-y-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-sm font-semibold dark:text-text-dark light:text-text-light">5E 基础规则</h2>
          <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">已接入 · 始终生效</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {BASE_RULES.map((r) => (
            <div key={r.id} className="p-3 rounded-lg border dark:border-border-dark light:border-border-light">
              <div className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                <span className="text-sm font-medium dark:text-text-dark light:text-text-light">{r.name}</span>
                <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">{r.nameEn}</span>
              </div>
              <p className="mt-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">{r.summary}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 三宝书补丁 / 拓展 / 其他出版物 */}
      {sections.map((section) => {
        const ruleCount = section.groups.reduce((n, g) => n + g.rules.length, 0);
        return (
          <section
            key={section.key}
            className="p-4 rounded-xl border dark:border-border-dark light:border-border-light space-y-3"
          >
            <div className="flex items-baseline gap-2">
              <BookOpen className="w-4 h-4 text-primary" />
              <h2 className="text-sm font-semibold dark:text-text-dark light:text-text-light">
                {RULE_SECTION_LABEL[section.key]}
              </h2>
              <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">{ruleCount} 条</span>
            </div>

            {section.groups.map((group) => {
              const mountable = group.mountableIds;
              const allMounted = mountable.length > 0 && mountable.every((id) => mounted.has(id));
              return (
                <div key={group.source} className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold dark:text-text-dark light:text-text-light">{group.source}</span>
                    <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                      {group.rules.length} 条
                    </span>
                    {mountable.length > 0 ? (
                      <button
                        type="button"
                        disabled={!isDM}
                        onClick={() => mountBook(mountable, !allMounted)}
                        className={toggleBtnClass(allMounted)}
                        title={isDM ? '整本接入/移除该书可挂载规则' : '仅团组 DM 可修改'}
                      >
                        {allMounted ? '整本移除' : '整本接入'}
                      </button>
                    ) : (
                      <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
                        {group.rules.every((r) => ruleMountStatus(r) === 'always') ? '整本常开' : '暂无可挂载规则'}
                      </span>
                    )}
                  </div>

                  <div className="space-y-2">
                    {group.rules.map((r) => {
                      const status = ruleMountStatus(r);
                      const active = mounted.has(r.id);
                      return (
                        <div
                          key={r.id}
                          className="p-3 rounded-lg border dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light-2"
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium dark:text-text-dark light:text-text-light">{r.name}</span>
                                <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">{r.nameEn}</span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded dark:bg-white/10 light:bg-bg-light-3 dark:text-text-dark light:text-text-light">
                                  {CATEGORY_LABEL[r.category]}
                                </span>
                                <span
                                  className={
                                    'text-[10px] px-1.5 py-0.5 rounded ' +
                                    (status === 'planned'
                                      ? 'dark:bg-white/10 light:bg-bg-light-3 dark:text-text-dark-muted light:text-text-light-muted'
                                      : 'bg-emerald-500/10 text-emerald-500')
                                  }
                                >
                                  {STATUS_LABEL[status]}
                                </span>
                              </div>
                              <p className="text-xs dark:text-text-dark light:text-text-light">{r.summary}</p>
                              {r.overrides && (
                                <p className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">覆盖：{r.overrides}</p>
                              )}
                              {r.note && (
                                <p className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">※ {r.note}</p>
                              )}
                              {r.codeRef && (
                                <p className="text-[10px] font-mono dark:text-text-dark-muted light:text-text-light-muted opacity-70">
                                  {r.codeRef}
                                </p>
                              )}
                            </div>
                            {status === 'mountable' ? (
                              <button
                                type="button"
                                disabled={!isDM}
                                onClick={() => toggleRule(r.id)}
                                className={toggleBtnClass(active)}
                                title={isDM ? (active ? '点击关闭' : '点击挂载') : '仅团组 DM 可修改'}
                              >
                                {active ? '已挂载' : '挂载'}
                              </button>
                            ) : (
                              <span className="text-[11px] flex-shrink-0 dark:text-text-dark-muted light:text-text-light-muted">
                                {status === 'always' ? '内嵌生效' : '未开放'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}

      {loading && (
        <p className="text-xs text-center dark:text-text-dark-muted light:text-text-light-muted">加载中…</p>
      )}
    </div>
  );
}
