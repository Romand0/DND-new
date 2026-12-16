import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Sparkles, Clock, Target, Zap, Hourglass, Edit2, Trash2, GitBranch, Copy } from 'lucide-react';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch } from '@/lib/api';
import { useGoBack } from '@/hooks/useGoBack';
import SpellEditor from '@/components/SpellEditor';
import { SpellFlowBindingManager } from '@/components/SpellFlowBindingManager';
import type { Spell } from '@/types/spell';

const levelLabels: Record<number, string> = {
  0: '戏法', 1: '1环', 2: '2环', 3: '3环', 4: '4环',
  5: '5环', 6: '6环', 7: '7环', 8: '8环', 9: '9环',
};
// 解析 Wikidot 表格表头
function parseWikidotHeaders(wikidot: string): string[] {
  const lines = wikidot.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  for (const line of lines) {
    if (line.startsWith('||')) {
      return line.slice(2, -2).split('||').map(c => c.trim());
    }
  }
  return [];
}

// 解析 Wikidot 表格数据行
function parseWikidotRows(wikidot: string): string[][] {
  const lines = wikidot.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  const rows: string[][] = [];
  for (const line of lines) {
    if (line.startsWith('|') && !line.startsWith('||')) {
      const cells = line.slice(1, -1).split('|').map(c => c.trim());
      rows.push(cells);
    }
  }
  return rows;
}

function renderWithDice(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\d+)d(4|6|8|10|12|20)/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;


  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<span key={key++}>{text.slice(lastIndex, match.index)}</span>);
    }
    parts.push(
      <span key={key++} className="inline-flex items-baseline mx-0.5">
        <span className="text-primary font-bold">{match[1]}</span>
        <span className="px-1.5 py-0.5 mx-0.5 rounded bg-accent/20 text-accent font-mono text-sm font-semibold">
          d{match[2]}
        </span>
      </span>
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push(<span key={key++}>{text.slice(lastIndex)}</span>);
  }

  return parts;
}

// Wikidot 表格转 Markdown，便于粘贴到外部文档
function wikidotToMarkdown(wikidot: string): string {
  const headers = parseWikidotHeaders(wikidot);
  const rows = parseWikidotRows(wikidot);
  if (headers.length === 0 && rows.length === 0) return wikidot;

  const lines: string[] = [];
  if (headers.length > 0) {
    lines.push(`| ${headers.join(' | ')} |`);
    lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
  }
  rows.forEach(row => lines.push(`| ${row.join(' | ')} |`));
  return lines.join('\n');
}

// 复制格式：逐字段标签行；缺省字段整行省略，保持粘贴文本紧凑
function buildSpellCopyText(spell: Spell): string {
  const components = [
    spell.components?.verbal && 'V',
    spell.components?.somatic && 'S',
    spell.components?.material && 'M',
  ].filter(Boolean).join(', ') || '无';
  const materialLine = spell.components?.material && spell.materialInfo
    ? `（材料：${spell.materialInfo}）`
    : '';

  const lines: string[] = [
    `法术名称：${spell.name}`,
    `环级：${levelLabels[spell.level] ?? spell.level}`,
    `学派：${spell.school}`,
    `施法时间：${spell.castingTime}`,
    `射程：${spell.range}`,
    `成分：${components}${materialLine}`,
    `持续时间：${spell.duration}`,
  ];
  if (spell.ritual) lines.push('仪式法术：是');
  if (spell.concentration) lines.push('需要专注：是');
  if (spell.damageType) lines.push(`伤害类型：${spell.damageType}`);
  lines.push(`描述：${spell.description}`);
  if (spell.hasHeightened && spell.heightenedEffect) lines.push(`升环效果：${spell.heightenedEffect}`);
  if (spell.notes) lines.push(`备注：${spell.notes}`);
  lines.push(`可用职业：${(spell.classes ?? []).join(', ')}`);
  if (spell.source) lines.push(`来源：${spell.source}`);

  const table = spell.table as string | undefined;
  if (table) lines.push('', '表格：', wikidotToMarkdown(table));

  return lines.join('\n');
}

export default function SpellDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const goBack = useGoBack(location.pathname.startsWith('/player') ? '/player/spells' : '/spells');
  const { isAdmin } = useAuth();
  const [spell, setSpell] = useState<Spell | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bindingTab, setBindingTab] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'fail'>('idle');
  const copyTextareaRef = useRef<HTMLTextAreaElement>(null);

  // 从后端加载单条法术
  const load = async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const data = await apiFetch(`/spells/${id}`, { method: 'GET', headers });
      setSpell(data);
    } catch (e: any) {
      setError(e.message || '加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [id]);

  const handleSave = async (updatedSpell: Spell) => {
    if (!isAdmin || !id) return;
    setSaving(true);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      await apiFetch(`/spells/${id}`, { method: 'PUT', body: JSON.stringify(updatedSpell), headers });
      setEditorOpen(false);
      load();
    } catch (e: any) {
      setError(e.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!isAdmin || !id) return;
    setSaving(true);
    setError('');
    try {
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      await apiFetch(`/spells/${id}`, { method: 'DELETE', headers });
      navigate('/spells');
    } catch (e: any) {
      setError(e.message || '删除失败');
    } finally {
      setSaving(false);
    }
  };

  const copyText = useMemo(() => (spell ? buildSpellCopyText(spell) : ''), [spell]);

  // 打开弹窗即尝试自动写入剪贴板并全选文本；clipboard API 失败时（非安全上下文等）回退为手动复制
  useEffect(() => {
    if (!copyOpen) return;
    setCopyState('idle');
    copyTextareaRef.current?.select();
    navigator.clipboard?.writeText(copyText).then(
      () => setCopyState('ok'),
      () => setCopyState('fail'),
    );
  }, [copyOpen, copyText]);

  const handleCopyAgain = async () => {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopyState('ok');
    } catch {
      setCopyState('fail');
    }
    setTimeout(() => setCopyState('idle'), 2000);
  };

  if (loading) return <div className="p-8 text-center text-gray-500">加载中...</div>;

  if (!spell) {
    return (
      <div className="space-y-6">
        <button onClick={goBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border transition-colors dark:border-border-dark dark:text-text-dark dark:hover:bg-card-dark light:border-border-light light:text-text-light light:hover:bg-bg-light-2">
          <ArrowLeft className="w-4 h-4" /> 返回列表
        </button>
        <div className="text-center py-20">
          <p className="text-lg dark:text-text-dark-muted light:text-text-light-muted">{error || '未找到该法术'}</p>
        </div>
      </div>
    );
  }

  const renderDescription = (text: string) => {
    return text.split('\n\n').map((paragraph, index) => (
      <p key={index} className={index > 0 ? 'mt-4' : ''}>{renderWithDice(paragraph)}</p>
    ));
  };

  return (
    <div className="space-y-6">
      {/* 顶部导航 + DM 操作（移动端仅图标省空间，title 兜底语义） */}
      <div className="flex items-center justify-between">
        <button onClick={goBack} title="返回列表"
          className="inline-flex items-center gap-2 px-2.5 sm:px-4 py-2 rounded-lg border transition-colors dark:border-border-dark dark:text-text-dark dark:hover:bg-card-dark light:border-border-light light:text-text-light light:hover:bg-bg-light-2">
          <ArrowLeft className="w-4 h-4" /> <span className="hidden sm:inline">返回列表</span>
        </button>
        <div className="flex gap-2">
          <button onClick={() => setCopyOpen(true)}
            className="inline-flex items-center gap-2 px-2.5 sm:px-4 py-2 rounded-lg border dark:border-border-dark dark:text-text-dark hover:bg-white/10 light:border-border-light light:text-text-light light:hover:bg-bg-light-3"
            title="复制法术全部信息到粘贴框">
            <Copy className="w-4 h-4" /> <span className="hidden sm:inline">复制法术</span>
          </button>
          {isAdmin && (
            <>
              <button onClick={() => setEditorOpen(true)} title="编辑"
                className="inline-flex items-center gap-2 px-2.5 sm:px-4 py-2 rounded-lg border dark:border-border-dark dark:text-text-dark hover:bg-white/10 light:border-border-light light:text-text-light light:hover:bg-bg-light-3">
                <Edit2 className="w-4 h-4" /> <span className="hidden sm:inline">编辑</span>
              </button>
              <button onClick={() => setDeleteConfirm(true)} title="删除"
                className="inline-flex items-center gap-2 px-2.5 sm:px-4 py-2 rounded-lg bg-danger/10 text-danger border border-danger/20 hover:bg-danger/20">
                <Trash2 className="w-4 h-4" /> <span className="hidden sm:inline">删除</span>
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-danger/20 text-danger text-sm">{error}</div>
      )}

      <div className="rounded-xl border dark:bg-bg-dark dark:border-border-dark light:bg-bg-light-2 light:border-border-light overflow-hidden">
        <div className="px-6 py-5 border-b dark:border-border-dark light:border-border-light">
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-2xl font-bold flex items-center gap-2 dark:text-text-dark light:text-text-light">
                <Sparkles className="w-6 h-6 text-primary" /> {spell.name}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${spell.level === 0 ? 'bg-gray-500/20 text-gray-400' : 'bg-primary/20 text-primary'}`}>
                  {levelLabels[spell.level]}
                </span>
                <span className="dark:text-text-dark light:text-text-light">{spell.school}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* 四格基础信息 */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-3 rounded-lg dark:bg-white/5 light:bg-bg-light-2">
              <div className="flex items-center gap-2 text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1"><Clock className="w-3.5 h-3.5" />施法时间</div>
              <div className="text-sm font-medium dark:text-text-dark light:text-text-light">{spell.castingTime}</div>
            </div>
            <div className="p-3 rounded-lg dark:bg-white/5 light:bg-bg-light-2">
              <div className="flex items-center gap-2 text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1"><Target className="w-3.5 h-3.5" />射程</div>
              <div className="text-sm font-medium dark:text-text-dark light:text-text-light">{spell.range}</div>
            </div>
            <div className="p-3 rounded-lg dark:bg-white/5 light:bg-bg-light-2">
              <div className="flex items-center gap-2 text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1"><Zap className="w-3.5 h-3.5" />成分</div>
              <div className="text-sm font-medium dark:text-text-dark light:text-text-light">
                {[spell.components.verbal && 'V', spell.components.somatic && 'S', spell.components.material && 'M'].filter(Boolean).join(', ') || '无'}
              </div>
              {spell.components.material && spell.materialInfo && (
                <div className="mt-2 text-xs dark:text-text-dark-muted light:text-text-light-muted">{spell.materialInfo}</div>
              )}
            </div>
            <div className="p-3 rounded-lg dark:bg-white/5 light:bg-bg-light-2">
              <div className="flex items-center gap-2 text-xs dark:text-text-dark-muted light:text-text-light-muted mb-1"><Hourglass className="w-3.5 h-3.5" />持续时间</div>
              <div className="text-sm font-medium dark:text-text-dark light:text-text-light">{spell.duration}</div>
            </div>
          </div>

          {/* 描述 */}
          <div>
            <h3 className="text-sm font-semibold mb-2 dark:text-text-dark light:text-text-light">描述</h3>
            <div className="p-4 rounded-lg dark:bg-white/5 light:bg-bg-light-2 text-sm leading-relaxed dark:text-text-dark light:text-text-light">
              {renderDescription(spell.description)}
            </div>
          </div>

          {/* 升环效果 */}
          {spell.hasHeightened && spell.heightenedEffect && (
            <div>
              <h3 className="text-sm font-semibold mb-2 dark:text-text-dark light:text-text-light">升环效果</h3>
              <div className="p-4 rounded-lg bg-accent/10 text-sm dark:text-text-dark light:text-text-light border border-accent/20">
                {renderDescription(spell.heightenedEffect)}
              </div>
            </div>
          )}

          {/* 备注 */}
          {spell.notes && (
            <div>
              <h3 className="text-sm font-semibold mb-2 dark:text-text-dark light:text-text-light">备注</h3>
              <div className="p-4 rounded-lg bg-primary/10 text-sm dark:text-text-dark light:text-text-light border border-primary/20">
                {spell.notes}
              </div>
            </div>
          )}

          {/* 可用职业 */}
          <div>
            <h3 className="text-sm font-semibold mb-2 dark:text-text-dark light:text-text-light">可用职业</h3>
            <div className="flex flex-wrap gap-2">
              {spell.classes.map((cls) => (
                <span key={cls} className="px-3 py-1 rounded-full text-sm dark:bg-white/10 light:bg-white/70 dark:text-text-dark light:text-text-light">{cls}</span>
              ))}
            </div>
          </div>
        </div>

        {/* 表格（Wikidot 语法） */}
        {spell.table && (
          <div>
            <h3 className="text-sm font-semibold mb-2 dark:text-text-dark light:text-text-light">表格</h3>
            <div className="overflow-x-auto rounded-lg border dark:border-border-dark light:border-border-light">
              <table className="w-full text-sm">
                <thead>
                  <tr className="dark:bg-card-dark light:bg-card-light font-bold">
                    {parseWikidotHeaders(spell.table).map((header, i) => (
                      <th key={i} className="px-3 py-2 text-left whitespace-nowrap">{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parseWikidotRows(spell.table).map((row, ri) => (
                    <tr key={ri} className={ri % 2 === 0 ? 'bg-green-50 dark:bg-green-900/20' : 'bg-white dark:bg-transparent'}>
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-3 py-2 border-t dark:border-border-dark/50 light:border-border-light/50">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 绑定流程管理 */}
        {isAdmin && (
          <div className="border-t dark:border-border-dark light:border-border-light pt-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold flex items-center gap-2 dark:text-text-dark light:text-text-light">
                <GitBranch className="w-5 h-5 text-primary" />
                流程绑定管理
              </h3>
              <button
                onClick={() => setBindingTab(!bindingTab)}
                className="px-4 py-2 rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-white/10 light:hover:bg-bg-light-3"
              >
                {bindingTab ? '隐藏' : '显示'}
              </button>
            </div>
            
            {bindingTab && (
              <div className="mt-4">
                <SpellFlowBindingManager
                  spellId={spell.id}
                  spellName={spell.name}
                  onBindingChange={() => load()}
                />
              </div>
            )}
          </div>
        )}

      </div>

      {/* SpellEditor 模态框 */}
      {editorOpen && (
        <SpellEditor
          spell={spell}
          isOpen={editorOpen}
          onClose={() => setEditorOpen(false)}
          onSave={handleSave}
        />
      )}

      {/* 复制法术弹窗 */}
      {copyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 light:bg-black/35" onClick={() => setCopyOpen(false)} />
          <div className="relative w-full max-w-lg rounded-xl border p-6 dark:bg-bg-dark dark:border-border-dark light:bg-bg-light light:border-border-light shadow-2xl">
            <h3 className="text-lg font-bold mb-2 dark:text-text-dark light:text-text-light">复制法术</h3>
            <p className={`text-sm mb-4 ${
              copyState === 'ok' ? 'text-green-600' : copyState === 'fail' ? 'text-danger' : 'dark:text-text-dark-muted light:text-text-light-muted'
            }`}>
              {copyState === 'ok'
                ? '已自动复制到剪贴板'
                : copyState === 'fail'
                  ? '自动复制失败，请手动全选复制'
                  : '以下为法术完整信息，已尝试自动复制'}
            </p>
            <textarea
              ref={copyTextareaRef}
              readOnly
              value={copyText}
              rows={14}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full p-3 rounded-lg border bg-transparent text-sm font-mono resize-none dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light"
            />
            <div className="flex justify-end gap-3 mt-4">
              <button onClick={() => setCopyOpen(false)}
                className="px-4 py-2 rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-white/10 light:hover:bg-bg-light-3">
                关闭
              </button>
              <button onClick={handleCopyAgain}
                className="px-4 py-2 bg-primary hover:bg-primary/80 text-white rounded-lg">
                复制
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 删除确认 */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 light:bg-black/35" onClick={() => setDeleteConfirm(false)} />
          <div className="relative w-full max-w-sm rounded-xl border p-6 dark:bg-bg-dark dark:border-border-dark light:bg-bg-light light:border-border-light shadow-2xl">
            <h3 className="text-lg font-bold mb-2 dark:text-text-dark light:text-text-light">确认删除</h3>
            <p className="text-sm mb-6 dark:text-text-dark-muted light:text-text-light-muted">
              确定要删除法术「{spell.name}」吗？此操作不可撤销。
            </p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setDeleteConfirm(false)} disabled={saving}
                className="px-4 py-2 rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-white/10 disabled:opacity-50 light:hover:bg-bg-light-3">
                取消
              </button>
              <button onClick={handleDelete} disabled={saving}
                className="px-4 py-2 bg-danger hover:bg-danger/80 text-white rounded-lg disabled:opacity-50">
                {saving ? '删除中...' : '删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
