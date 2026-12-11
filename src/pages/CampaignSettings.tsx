// 团组管理页：信息编辑、规则书集（基础/拓展/模组分区按钮式选择）、成员管理、邀请码。
// DM 或站点管理员可改设置与成员；成员只读。角色移入移出团组在角色列表页操作。

import { useCallback, useEffect, useRef, useState } from 'react';
import { Users, RefreshCw, Link2, Check, X, Shield, User, AlertTriangle } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import {
  fetchCampaign,
  updateCampaign,
  fetchCampaignMembers,
  updateCampaignMemberRole,
  removeCampaignMember,
  resetCampaignInviteCode,
} from '@/lib/api';
import type { Campaign, CampaignMember } from '@/types/campaign';
import {
  BASE_5E_BOOKS,
  BASE_SYSTEMS,
  listPublicationsByCategory,
  type BaseSystem,
  type Publication,
} from '@/data/publications';
import { listRuleVariantsBySource } from '@/data/ruleVariants';
import type { RuleVariant } from '@/types/ruleVariant';

const RULE_CATEGORY_LABEL: Record<RuleVariant['category'], string> = {
  grafted: '嫁接',
  optional: '可选',
  variant: '变体',
  subsystem: '子系统',
};

export default function CampaignSettings() {
  const { current, campaignRole, refresh: refreshContext } = useCampaign();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [members, setMembers] = useState<CampaignMember[]>([]);
  const [inviteCode, setInviteCode] = useState('');
  const [expansion, setExpansion] = useState<Publication[]>([]);
  const [modules, setModules] = useState<Publication[]>([]);
  const [confirmDeselect, setConfirmDeselect] = useState<{ name: string; books: string[] } | null>(null);
  const [copied, setCopied] = useState(false);
  // 基础规则书必选（5R 未开发时默认 5E）：每个团组首次进入时补齐一次，避免老团组基础为空
  const baseInitRef = useRef<string | null>(null);

  const isDM = campaignRole === 'dm';

  const load = useCallback(async () => {
    if (!current) return;
    try {
      const [detail, memberList] = await Promise.all([
        fetchCampaign<Campaign & { inviteCode: string }>(current.id),
        fetchCampaignMembers<CampaignMember[]>(current.id),
      ]);
      setCampaign(detail);
      setInviteCode(detail.inviteCode || '');
      setMembers(memberList);
      const cats = listPublicationsByCategory();
      setExpansion(cats.expansion);
      setModules(cats.module);
    } catch (e) {
      console.error('[CampaignSettings] 加载失败:', e);
    }
  }, [current]);

  useEffect(() => {
    load();
  }, [load]);

  // 基础规则书必选：老团组无基础书时默认补 5E 三宝书（每团组仅一次，5R 未开发不可选）
  useEffect(() => {
    if (!campaign || !isDM) return;
    if (baseInitRef.current === campaign.id) return;
    baseInitRef.current = campaign.id;
    if (!BASE_5E_BOOKS.every((b) => campaign.rulebooks.includes(b))) {
      const next = [...new Set([...BASE_5E_BOOKS, ...campaign.rulebooks])];
      updateCampaign(current!.id, { rulebooks: next })
        .then(() => refreshContext())
        .catch((e) => console.error('[CampaignSettings] 默认 5E 基础补齐失败:', e));
      setCampaign({ ...campaign, rulebooks: next });
    }
  }, [campaign, isDM, current, refreshContext]);

  const handleSaveInfo = async () => {
    if (!current || !campaign) return;
    try {
      await updateCampaign(current.id, { name: campaign.name, description: campaign.description });
      await refreshContext();
      alert('已保存');
    } catch (e) {
      alert(`保存失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const applyRulebooks = async (next: string[]) => {
    if (!current || !campaign) return;
    const prev = campaign.rulebooks;
    setCampaign({ ...campaign, rulebooks: next });
    try {
      await updateCampaign(current.id, { rulebooks: next });
      await refreshContext();
    } catch (e) {
      alert(`规则书集更新失败：${e instanceof Error ? e.message : String(e)}`);
      setCampaign({ ...campaign, rulebooks: prev });
    }
  };

  const baseSelected = (sys: BaseSystem) =>
    sys.books.length > 0 && sys.books.every((b) => campaign?.rulebooks.includes(b));

  // 基础必选：选中态即补齐全组；取消不开放（5R 未开发时基础恒为 5E）
  const selectSystem = async (sys: BaseSystem) => {
    if (!isDM || !campaign || !sys.developed || baseSelected(sys)) return;
    await applyRulebooks([...new Set([...campaign.rulebooks, ...sys.books])]);
  };

  const requestRemove = (name: string, books: string[]) => setConfirmDeselect({ name, books });

  const togglePublication = async (pub: Publication) => {
    if (!isDM || !campaign) return;
    const selected = campaign.rulebooks.includes(pub.source);
    if (selected) { requestRemove(pub.name, [pub.source]); return; }
    await applyRulebooks([...new Set([...campaign.rulebooks, pub.source])]);
  };

  const confirmRemove = async () => {
    if (!confirmDeselect || !campaign) return;
    const drop = new Set(confirmDeselect.books);
    setConfirmDeselect(null);
    await applyRulebooks(campaign.rulebooks.filter((b) => !drop.has(b)));
  };

  // 拓展规则选集：只改 campaign.ruleVariants（引擎按 isRuleVariantEnabled 读取）
  const applyRuleVariants = async (next: string[]) => {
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

  const toggleRuleVariant = async (id: string) => {
    if (!isDM || !campaign) return;
    const cur = new Set(campaign.ruleVariants ?? []);
    if (cur.has(id)) cur.delete(id);
    else cur.add(id);
    await applyRuleVariants([...cur]);
  };

  const ruleToggleClass = (on: boolean) => {
    const base = 'px-2.5 py-1 rounded-lg text-xs border transition-colors flex-shrink-0 ';
    const state = on
      ? 'border-primary bg-primary/10 text-primary'
      : 'dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary/50';
    return base + state + (isDM ? '' : ' opacity-60 cursor-not-allowed');
  };

  // 统一按钮式：选中 / 可点 / 锁定（未开发）/ 只读（非 DM）四态
  const bookButtonClass = (selected: boolean, locked = false) => {
    const base = 'px-3 py-1.5 rounded-lg border text-sm flex items-center gap-2 transition-colors ';
    if (selected) return base + 'border-primary bg-primary/10 text-primary';
    if (locked)
      return base + 'opacity-50 cursor-not-allowed dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted';
    if (!isDM)
      return base + 'opacity-60 cursor-not-allowed dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light';
    return base + 'dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary/50';
  };

  const handleRoleChange = async (userId: string, role: 'dm' | 'player') => {
    if (!current) return;
    try {
      await updateCampaignMemberRole(current.id, userId, role);
      await load();
    } catch (e) {
      alert(`角色变更失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleRemove = async (userId: string, username: string) => {
    if (!current) return;
    if (!confirm(`确定把 ${username} 移出团组？其产生的数据（角色卡等）保留在团组内。`)) return;
    try {
      await removeCampaignMember(current.id, userId);
      await load();
    } catch (e) {
      alert(`移出失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleResetInvite = async () => {
    if (!current) return;
    if (!confirm('重置后旧邀请码立即失效，确定？')) return;
    try {
      const res = await resetCampaignInviteCode<{ inviteCode: string }>(current.id);
      setInviteCode(res.inviteCode);
    } catch (e) {
      alert(`重置失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt('复制以下邀请码：', inviteCode);
    }
  };

  if (!current) {
    return (
      <div className="p-8 text-center text-sm dark:text-text-dark-muted light:text-text-light-muted">
        尚未加入任何团组；可在顶栏切换器中创建或凭邀请码加入
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <section className="p-4 rounded-xl border dark:border-border-dark light:border-border-light space-y-3">
        <h2 className="text-sm font-semibold dark:text-text-dark light:text-text-light flex items-center gap-2">
          <Users className="w-4 h-4" />
          团组信息
        </h2>
        <div className="grid gap-2">
          <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted">名称</label>
          <input
            value={campaign?.name ?? ''}
            disabled={!isDM}
            onChange={(e) => campaign && setCampaign({ ...campaign, name: e.target.value })}
            className="px-2 py-1.5 rounded-lg border text-sm bg-transparent dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light disabled:opacity-60"
          />
          <label className="text-xs dark:text-text-dark-muted light:text-text-light-muted">描述</label>
          <textarea
            value={campaign?.description ?? ''}
            disabled={!isDM}
            rows={2}
            onChange={(e) => campaign && setCampaign({ ...campaign, description: e.target.value })}
            className="px-2 py-1.5 rounded-lg border text-sm bg-transparent dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light disabled:opacity-60"
          />
          {isDM && (
            <button
              onClick={handleSaveInfo}
              className="self-start px-3 py-1.5 rounded-lg text-xs bg-primary text-white hover:bg-primary/90 transition-colors"
            >
              保存信息
            </button>
          )}
        </div>
      </section>

      <section className="p-4 rounded-xl border dark:border-border-dark light:border-border-light space-y-4">
        <h2 className="text-sm font-semibold dark:text-text-dark light:text-text-light">规则书集</h2>
        <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
          团组内查询装备库/法术库/角色选项/怪物图鉴时，只显示所选出版物的条目加上本团组自建条目；出版物数据保持全局，此处仅是筛选配置
        </p>

        {/* 基础：规则系统二选一，默认 5E；5R 未开发 */}
        <div className="space-y-2">
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-semibold dark:text-text-dark light:text-text-light">基础</span>
            <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">规则系统，二选一（默认 5E）</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {BASE_SYSTEMS.map((sys) => {
              const selected = baseSelected(sys);
              return (
                <button
                  key={sys.system}
                  type="button"
                  disabled={!isDM || !sys.developed || selected}
                  onClick={() => selectSystem(sys)}
                  className={bookButtonClass(selected, !sys.developed)}
                  title={selected ? '基础规则书为必选项' : undefined}
                >
                  {selected && <Check className="w-3.5 h-3.5" />}
                  <span>{sys.name}</span>
                  {!sys.developed && (
                    <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] bg-white/10">未开发</span>
                  )}
                </button>
              );
            })}
          </div>
          {baseSelected(BASE_SYSTEMS[0]) && (
            <p className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
              含：{BASE_5E_BOOKS.join(' · ')}
            </p>
          )}
        </div>

        {/* 拓展：扩展规则书与增补（暂无则提示） */}
        <div className="space-y-2">
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-semibold dark:text-text-dark light:text-text-light">拓展</span>
            <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">扩展规则书与增补</span>
          </div>
          {expansion.length === 0 ? (
            <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">暂无拓展出版物（后续接入扩展书后自动出现）</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {expansion.map((pub) => {
                const selected = campaign?.rulebooks.includes(pub.source) ?? false;
                return (
                  <button
                    key={pub.source}
                    type="button"
                    disabled={!isDM}
                    onClick={() => togglePublication(pub)}
                    className={bookButtonClass(selected)}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                    <span>{pub.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 模组：冒险模组出版物 */}
        <div className="space-y-2">
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-semibold dark:text-text-dark light:text-text-light">模组</span>
            <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">冒险模组，取消选中会隐藏其内容</span>
          </div>
          {modules.length === 0 ? (
            <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">暂无模组出版物</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {modules.map((pub) => {
                const selected = campaign?.rulebooks.includes(pub.source) ?? false;
                return (
                  <button
                    key={pub.source}
                    type="button"
                    disabled={!isDM}
                    onClick={() => togglePublication(pub)}
                    className={bookButtonClass(selected)}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                    <span>{pub.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 特殊规则：拓展/可选规则的统一出处与团组层挂载 */}
      <section className="p-4 rounded-xl border dark:border-border-dark light:border-border-light space-y-4">
        <div className="flex items-baseline gap-2">
          <h2 className="text-sm font-semibold dark:text-text-dark light:text-text-light">特殊规则</h2>
          <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">
            5E 默认之外的嫁接/可选/变体规则，按来源标注
          </span>
        </div>
        <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
          内嵌规则随引擎自动生效；「可挂载」规则按本团组开启或关闭，选择结果写入团组设置
        </p>
        {[...listRuleVariantsBySource()].map(([source, rules]) => (
          <div key={source} className="space-y-2">
            <div className="flex items-baseline gap-2">
              <span className="text-xs font-semibold dark:text-text-dark light:text-text-light">{source}</span>
              <span className="text-[11px] dark:text-text-dark-muted light:text-text-light-muted">{rules.length} 条</span>
            </div>
            <div className="space-y-2">
              {rules.map((r) => {
                const active = (campaign?.ruleVariants ?? []).includes(r.id);
                const mountable = !!r.mountable && r.implemented;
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
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 dark:text-text-dark light:text-text-light">
                            {RULE_CATEGORY_LABEL[r.category]}
                          </span>
                          <span
                            className={
                              'text-[10px] px-1.5 py-0.5 rounded ' +
                              (r.implemented ? 'bg-emerald-500/10 text-emerald-500' : 'bg-white/10 dark:text-text-dark-muted light:text-text-light-muted')
                            }
                          >
                            {r.implemented ? '已接入' : '待接入引擎'}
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
                          <p className="text-[10px] font-mono dark:text-text-dark-muted light:text-text-light-muted opacity-70">{r.codeRef}</p>
                        )}
                      </div>
                      {mountable ? (
                        <button
                          type="button"
                          disabled={!isDM}
                          onClick={() => toggleRuleVariant(r.id)}
                          className={ruleToggleClass(active)}
                          title={isDM ? (active ? '点击关闭' : '点击挂载') : '仅团组 DM 可修改'}
                        >
                          {active ? '已挂载' : '挂载'}
                        </button>
                      ) : (
                        <span className="text-[11px] flex-shrink-0 dark:text-text-dark-muted light:text-text-light-muted">
                          {r.implemented ? '内嵌生效' : '未开放'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="p-4 rounded-xl border dark:border-border-dark light:border-border-light space-y-3">
        <h2 className="text-sm font-semibold dark:text-text-dark light:text-text-light flex items-center gap-2">
          <Link2 className="w-4 h-4" />
          邀请码
        </h2>
        <div className="flex items-center gap-2">
          <code className="px-3 py-1.5 rounded-lg bg-white/5 border dark:border-border-dark light:border-border-light text-sm font-mono tracking-widest dark:text-text-dark light:text-text-light">
            {inviteCode || '—'}
          </code>
          <button onClick={copyInvite} className="px-2 py-1.5 rounded-lg text-xs dark:text-text-dark-muted light:text-text-light-muted hover:text-primary transition-colors">
            {copied ? <Check className="w-3.5 h-3.5" /> : '复制'}
          </button>
          {isDM && (
            <button
              onClick={handleResetInvite}
              className="px-2 py-1.5 rounded-lg text-xs dark:text-text-dark-muted light:text-text-light-muted hover:text-primary transition-colors flex items-center gap-1"
              title="重置后旧邀请码立即失效"
            >
              <RefreshCw className="w-3 h-3" />
              重置
            </button>
          )}
        </div>
        <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
          玩家凭此码在顶栏切换器「凭邀请码加入」中加入本团组，角色为玩家
        </p>
      </section>

      <section className="p-4 rounded-xl border dark:border-border-dark light:border-border-light space-y-3">
        <h2 className="text-sm font-semibold dark:text-text-dark light:text-text-light">成员（{members.length}）</h2>
        <div className="space-y-1.5">
          {members.map((m) => (
            <div key={m.userId} className="flex items-center gap-2 px-3 py-2 rounded-lg dark:bg-bg-dark light:bg-bg-light-2">
              {m.role === 'dm' ? (
                <Shield className="w-4 h-4 text-primary flex-shrink-0" />
              ) : (
                <User className="w-4 h-4 dark:text-text-dark-muted light:text-text-light-muted flex-shrink-0" />
              )}
              <span className="text-sm dark:text-text-dark light:text-text-light flex-1 truncate">{m.username}</span>
              {isDM && m.userId !== current.createdBy && (
                <>
                  <button
                    onClick={() => handleRoleChange(m.userId, m.role === 'dm' ? 'player' : 'dm')}
                    className="px-2 py-1 rounded text-xs dark:text-text-dark-muted light:text-text-light-muted hover:text-primary transition-colors"
                    title={m.role === 'dm' ? '降为玩家' : '升为 DM'}
                  >
                    {m.role === 'dm' ? '降为玩家' : '升为 DM'}
                  </button>
                  <button
                    onClick={() => handleRemove(m.userId, m.username)}
                    className="p-1 rounded hover:bg-danger/20 text-danger"
                    title="移出团组"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              {(!isDM || m.userId === current.createdBy) && (
                <span className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                  {m.role === 'dm' ? 'DM' : '玩家'}
                </span>
              )}
            </div>
          ))}
        </div>
      </section>

      {confirmDeselect && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setConfirmDeselect(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border shadow-2xl p-4 space-y-3 dark:bg-card-dark light:bg-card-light dark:border-border-dark light:border-border-light"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-danger">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <h3 className="text-sm font-semibold dark:text-text-dark light:text-text-light">
                取消选中「{confirmDeselect.name}」？
              </h3>
            </div>
            <p className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
              取消后，该出版物的装备 / 法术 / 角色选项 / 怪物将不再在本团组内显示；角色卡上已有的引用不受影响。
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmDeselect(null)}
                className="px-3 py-1.5 rounded-lg text-xs border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light hover:border-primary/50 transition-colors"
              >
                保留
              </button>
              <button
                onClick={confirmRemove}
                className="px-3 py-1.5 rounded-lg text-xs bg-danger text-white hover:bg-danger/90 transition-colors"
              >
                确认取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
