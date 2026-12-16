import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useEditorState } from '@/data/editorState';
import { Search, Plus, Edit2, Trash2, GripVertical, ExternalLink } from 'lucide-react';
import {
  CREATURE_SIZE_LABELS, CREATURE_TYPE_LABELS,
  CR_FILTER_VALUES, normalizeCr, crToNumber,
  type CreatureSize, type CreatureType,
} from '@/types/combat';
import type { NpcTemplate } from '@/types/combat';
import MonsterCard from '@/components/MonsterCard';
import MonsterEditor from '@/components/MonsterEditor';
import npcTemplateStore from '@/data/npcTemplateStore';
import { getSeedEditUrl } from '@/lib/seedGitHub';

// 筛选状态持久化 key
const STORAGE_KEY_SEARCH = 'monsterList.search';
const STORAGE_KEY_TYPE = 'monsterList.type';
const STORAGE_KEY_CR = 'monsterList.cr';
const STORAGE_KEY_SIZE = 'monsterList.size';
const STORAGE_KEY_SCROLL = 'monsterList.scroll';

// 读取已保存的筛选状态
function loadSearchQuery(): string {
  try { return sessionStorage.getItem(STORAGE_KEY_SEARCH) || ''; } catch { return ''; }
}
function loadTypeFilter(): CreatureType | 'all' {
  try {
    const v = sessionStorage.getItem(STORAGE_KEY_TYPE);
    if (v === null || v === 'all') return 'all';
    // 验证是否为有效的 CreatureType
    if (Object.keys(CREATURE_TYPE_LABELS).includes(v)) {
      return v as CreatureType;
    }
    return 'all';
  } catch { return 'all'; }
}
function loadCrFilter(): string | 'all' {
  try {
    const v = sessionStorage.getItem(STORAGE_KEY_CR);
    if (v === null || v === 'all') return 'all';
    return normalizeCr(v) ?? 'all';
  } catch { return 'all'; }
}
function loadSizeFilter(): CreatureSize | 'all' {
  try {
    const v = sessionStorage.getItem(STORAGE_KEY_SIZE);
    if (v === null || v === 'all') return 'all';
    // 验证是否为有效的 CreatureSize
    const num = parseInt(v, 10);
    if (num >= 0 && num <= 5) {
      return num as CreatureSize;
    }
    return 'all';
  } catch { return 'all'; }
}

export default function MonsterList() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const { current } = useCampaign();
  const [templates, setTemplates] = useState<NpcTemplate[]>([]);
  const [searchQuery, setSearchQuery] = useState(loadSearchQuery);
  const [typeFilter, setTypeFilter] = useState<CreatureType | 'all'>('all');
  const [crFilter, setCrFilter] = useState<string | 'all'>(loadCrFilter);
  const [sizeFilter, setSizeFilter] = useState<CreatureSize | 'all'>('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<NpcTemplate | undefined>();
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEditorState(editorOpen);

  // 筛选状态写入 sessionStorage
  useEffect(() => { try { sessionStorage.setItem(STORAGE_KEY_SEARCH, searchQuery); } catch {} }, [searchQuery]);
  useEffect(() => { try { sessionStorage.setItem(STORAGE_KEY_TYPE, typeFilter === 'all' ? 'all' : typeFilter); } catch {} }, [typeFilter]);
  useEffect(() => { try { sessionStorage.setItem(STORAGE_KEY_CR, String(crFilter)); } catch {} }, [crFilter]);
  useEffect(() => { try { sessionStorage.setItem(STORAGE_KEY_SIZE, sizeFilter === 'all' ? 'all' : String(sizeFilter)); } catch {} }, [sizeFilter]);

  // 滚动位置保存 + 返回时恢复
  useEffect(() => {
    const onScroll = () => { try { sessionStorage.setItem(STORAGE_KEY_SCROLL, String(window.scrollY)); } catch {} };
    window.addEventListener('scroll', onScroll, { passive: true });
    const saved = sessionStorage.getItem(STORAGE_KEY_SCROLL);
    if (saved) {
      const top = parseInt(saved, 10);
      if (!isNaN(top)) requestAnimationFrame(() => { window.scrollTo(0, top); });
    }
    return () => window.removeEventListener('scroll', onScroll);
  }, [loading]);

  const load = () => {
    setLoading(true);
    setError('');
    try {
      setTemplates(npcTemplateStore.getAll());
    } catch (e: any) {
      setError(e.message || '加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // 云端同步：D1 为真源；首次部署时库为空会自动把 421 条种子批量上云（幂等），完成后 notify 刷新列表
  useEffect(() => {
    npcTemplateStore.fetchAll().catch(() => { /* 离线时保留本地缓存 */ });
  }, []);

  // 静态枚举（不再依赖数据）
  const ALL_CREATURE_TYPES: CreatureType[] = Object.keys(CREATURE_TYPE_LABELS) as CreatureType[];
  const ALL_CREATURE_SIZES: CreatureSize[] = [0, 1, 2, 3, 4, 5];

  const filteredTemplates = useMemo(() => {
    return templates.filter(t => {
      const matchesSearch =
        t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.templateId.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.type?.toLowerCase().includes(searchQuery.toLowerCase());
      // 优先匹配枚举字段，回退匹配旧文本
      const matchesType = typeFilter === 'all'
        || t.creatureType === typeFilter
        || t.type === CREATURE_TYPE_LABELS[typeFilter];
      const matchesCr = crFilter === 'all' || normalizeCr(t.cr) === crFilter;
      // 优先匹配枚举字段，回退匹配旧文本
      const matchesSize = sizeFilter === 'all'
        || t.creatureSize === sizeFilter
        || t.size === CREATURE_SIZE_LABELS[sizeFilter];
      return matchesSearch && matchesType && matchesCr && matchesSize;
    });
  }, [templates, searchQuery, typeFilter, crFilter, sizeFilter]);

  const clearAllFilters = () => {
    setTypeFilter('all');
    setCrFilter('all');
    setSizeFilter('all');
    setSearchQuery('');
  };
  const hasAnyFilter = typeFilter !== 'all' || crFilter !== 'all' || sizeFilter !== 'all' || searchQuery !== '';

  const sortedTemplates = useMemo(() => {
    return [...filteredTemplates].sort((a, b) => {
      const aCr = crToNumber(a.cr);
      const bCr = crToNumber(b.cr);
      if (aCr !== bCr) return aCr - bCr;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
  }, [filteredTemplates]);

  const handleSaveTemplate = (template: NpcTemplate) => {
    if (!isAdmin) return;
    setSaving(true);
    setError('');
    try {
      if (editingTemplate) {
        npcTemplateStore.update(editingTemplate.id, template);
      } else {
        npcTemplateStore.create(template);
      }
      setEditorOpen(false);
      setEditingTemplate(undefined);
      load();
    } catch (e: any) {
      setError(e.message || '保存失败');
      throw e;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTemplate = (id: string) => {
    if (!isAdmin) return;
    setSaving(true);
    setError('');
    try {
      npcTemplateStore.delete(id);
      setDeleteConfirm(null);
      load();
    } catch (e: any) {
      setError(e.message || '删除失败');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (template: NpcTemplate) => {
    if (!isAdmin) return;
    setEditingTemplate(template);
    setEditorOpen(true);
  };

  const handleAdd = () => {
    if (!isAdmin) return;
    setEditingTemplate(undefined);
    setEditorOpen(true);
  };

  const crLabels: Record<string, string> = {
    '0': '0',
    '1/8': '1⁄8',
    '1/4': '1⁄4',
    '1/2': '1⁄2',
    '1': '1', '2': '2', '3': '3', '4': '4', '5': '5',
    '6': '6', '7': '7', '8': '8', '9': '9', '10': '10',
    '11': '11', '12': '12', '13': '13', '14': '14', '15': '15',
    '16': '16', '17': '17', '18': '18', '19': '19', '20': '20',
  };

  if (loading) return <div className="p-8 text-center text-gray-500">加载中...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2 dark:text-text-dark light:text-text-light">
            <span className="text-3xl">👹</span> 怪物图鉴
          </h1>
          <p className="mt-1 text-sm dark:text-text-dark-muted light:text-text-light-muted">共 {templates.length} 个怪物模板</p>
        </div>
        {isAdmin && (
          current ? (
            <button onClick={handleAdd} className="inline-flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary/90 text-white rounded-lg transition-colors">
              <Plus className="w-4 h-4" /> 新建怪物
            </button>
          ) : (
            <span className="self-center text-xs text-gray-500" title="加入或创建团组后再添加自定义条目">
              加入或创建团组后再添加自定义条目
            </span>
          )
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-danger/20 text-danger text-sm">{error}</div>}

      {/* 搜索框 */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 dark:text-text-dark-muted light:text-text-light-muted" />
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="搜索怪物名称、模板 ID 或种类..."
          className="w-full pl-10 pr-4 py-2 rounded-lg border bg-transparent outline-none dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light focus:border-primary"
        />
      </div>

      {/* 筛选区 */}
      <div className="space-y-2.5 rounded-xl border p-3 dark:bg-bg-dark dark:border-border-dark light:bg-bg-light-2 light:border-border-light">
        {/* 种类 */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted shrink-0 w-10">种类</span>
          <button
            onClick={() => setTypeFilter('all')}
            className={`px-2.5 py-1 rounded-full text-xs transition-colors ${typeFilter === 'all' ? 'bg-primary text-white' : 'dark:bg-white/5 light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10'}`}
          >全部</button>
          {ALL_CREATURE_TYPES.map(ct => (
            <button
              key={ct}
              onClick={() => setTypeFilter(typeFilter === ct ? 'all' : ct)}
              className={`px-2.5 py-1 rounded-full text-xs transition-colors ${typeFilter === ct ? 'bg-primary text-white' : 'dark:bg-white/5 light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10'}`}
            >{CREATURE_TYPE_LABELS[ct]}</button>
          ))}
        </div>
        {/* CR */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted shrink-0 w-10">CR</span>
          <button
            onClick={() => setCrFilter('all')}
            className={`px-2.5 py-1 rounded-full text-xs transition-colors ${crFilter === 'all' ? 'bg-primary text-white' : 'dark:bg-white/5 light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10'}`}
          >全部</button>
          {CR_FILTER_VALUES.map(cr => (
            <button
              key={cr}
              onClick={() => setCrFilter(crFilter === cr ? 'all' : cr)}
              className={`px-2.5 py-1 rounded-full text-xs transition-colors ${crFilter === cr ? 'bg-primary text-white' : 'dark:bg-white/5 light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10'}`}
            >{crLabels[cr] || cr}</button>
          ))}
        </div>
        {/* 尺寸 */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium dark:text-text-dark-muted light:text-text-light-muted shrink-0 w-10">尺寸</span>
          <button
            onClick={() => setSizeFilter('all')}
            className={`px-2.5 py-1 rounded-full text-xs transition-colors ${sizeFilter === 'all' ? 'bg-primary text-white' : 'dark:bg-white/5 light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10'}`}
          >全部</button>
          {ALL_CREATURE_SIZES.map(cs => (
            <button
              key={cs}
              onClick={() => setSizeFilter(sizeFilter === cs ? 'all' : cs)}
              className={`px-2.5 py-1 rounded-full text-xs transition-colors ${sizeFilter === cs ? 'bg-primary text-white' : 'dark:bg-white/5 light:bg-bg-light-2 dark:text-text-dark light:text-text-light hover:bg-primary/10'}`}
            >{CREATURE_SIZE_LABELS[cs]}</button>
          ))}
        </div>
        {/* 清空 */}
        {hasAnyFilter && (
          <div className="pt-1">
            <button
              onClick={clearAllFilters}
              className="text-xs text-danger hover:underline"
            >清空所有筛选</button>
          </div>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block rounded-xl border dark:bg-bg-dark dark:border-border-dark light:bg-bg-light-2 light:border-border-light overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b dark:border-border-dark light:border-border-light">
              <th className="text-left px-4 py-3 text-sm font-medium dark:text-text-dark-muted light:text-text-light-muted">名称</th>
              <th className="text-center px-4 py-3 text-sm font-medium w-16 dark:text-text-dark-muted light:text-text-light-muted">CR</th>
              <th className="text-center px-4 py-3 text-sm font-medium w-20 dark:text-text-dark-muted light:text-text-light-muted">体型·种类</th>
              <th className="text-center px-4 py-3 text-sm font-medium w-16 dark:text-text-dark-muted light:text-text-light-muted">AC</th>
              <th className="text-center px-4 py-3 text-sm font-medium w-16 dark:text-text-dark-muted light:text-text-light-muted">HP</th>
              <th className="text-center px-4 py-3 text-sm font-medium w-20 dark:text-text-dark-muted light:text-text-light-muted">速度</th>
              <th className="text-center px-4 py-3 text-sm font-medium w-20 dark:text-text-dark-muted light:text-text-light-muted">攻击</th>
              {isAdmin && <th className="text-right px-4 py-3 text-sm font-medium w-24 dark:text-text-dark-muted light:text-text-light-muted">操作</th>}
            </tr>
          </thead>
          <tbody>
            {sortedTemplates.length === 0 ? (
              <tr><td colSpan={isAdmin ? 7 : 6} className="px-4 py-12 text-center text-sm dark:text-text-dark-muted light:text-text-light-muted">暂无匹配的怪物</td></tr>
            ) : (
              sortedTemplates.map(template => (
                <tr key={template.id} className="border-b last:border-0 dark:border-border-dark/50 light:border-border-light/50 hover:bg-white/5 transition-colors light:hover:bg-bg-light-3">
                  <td className="px-4 py-3">
                    <button onClick={() => navigate(`/monsters/${template.id}`)} className="text-left font-medium hover:text-primary dark:text-text-dark light:text-text-light">
                      {template.name}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${template.cr === undefined ? 'bg-gray-500/20 text-gray-400' : 'bg-primary/20 text-primary'}`}>
                        {template.cr === undefined ? '—' : crLabels[normalizeCr(template.cr) ?? ''] || template.cr}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center text-sm dark:text-text-dark light:text-text-light">
                    {(() => {
                      const sz = template.creatureSize !== undefined ? CREATURE_SIZE_LABELS[template.creatureSize] : template.size;
                      const tp = template.creatureType !== undefined ? CREATURE_TYPE_LABELS[template.creatureType] : template.type;
                      return (sz && tp) ? `${sz}·${tp}` : '—';
                    })()}
                  </td>
                  <td className="px-4 py-3 text-center text-sm dark:text-text-dark light:text-text-light">{template.ac}</td>
                  <td className="px-4 py-3 text-center text-sm dark:text-text-dark light:text-text-light">{template.maxHp}</td>
                  <td className="px-4 py-3 text-center text-sm dark:text-text-dark light:text-text-light">{template.speed}尺</td>
                  <td className="px-4 py-3 text-center text-sm dark:text-text-dark light:text-text-light">{template.attacks.length}</td>
                  {isAdmin && (
                    <td className="px-4 py-3">
                      {npcTemplateStore.isSeedItem(template.id) ? (
                        getSeedEditUrl('monsters', template.id) ? (
                          <div className="flex items-center justify-end">
                            <a
                              href={getSeedEditUrl('monsters', template.id)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border dark:border-border-dark light:border-border-light dark:text-text-dark-muted light:text-text-light-muted hover:border-primary hover:text-primary"
                              title="种子条目只读，点击在 GitHub 编辑源文件"
                            >
                              <ExternalLink className="w-3.5 h-3.5" /> GitHub
                            </a>
                          </div>
                        ) : (
                          <div className="text-right text-[11px] dark:text-text-dark-muted light:text-text-light-muted">种子 · 只读</div>
                        )
                      ) : (
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => handleEdit(template)} className="p-1.5 rounded hover:bg-white/10 dark:text-text-dark-muted light:text-text-light-muted hover:text-primary light:hover:bg-bg-light-3" title="编辑"><Edit2 className="w-4 h-4" /></button>
                          <button onClick={() => setDeleteConfirm(template.id)} className="p-1.5 rounded hover:bg-danger/20 dark:text-text-dark-muted light:text-text-light-muted hover:text-danger" title="删除"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {sortedTemplates.length === 0 ? (
          <div className="text-center py-12 text-sm dark:text-text-dark-muted light:text-text-light-muted rounded-xl border dark:bg-bg-dark dark:border-border-dark light:bg-bg-light-2 light:border-border-light">
            暂无匹配的怪物
          </div>
        ) : (
          sortedTemplates.map(template => (
            <MonsterCard key={template.id} template={template} />
          ))
        )}
      </div>

      <MonsterEditor
        template={editingTemplate}
        isOpen={editorOpen}
        onClose={() => { setEditorOpen(false); setEditingTemplate(undefined); }}
        onSave={handleSaveTemplate}
      />

      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 light:bg-black/35" onClick={() => setDeleteConfirm(null)} />
          <div className="relative w-full max-w-sm rounded-xl border p-6 dark:bg-bg-dark dark:border-border-dark light:bg-bg-light light:border-border-light shadow-2xl">
            <h3 className="text-lg font-bold mb-2 dark:text-text-dark light:text-text-light">确认删除</h3>
            <p className="text-sm mb-6 dark:text-text-dark-muted light:text-text-light-muted">
              确定要删除怪物「{templates.find(t => t.id === deleteConfirm)?.name}」吗?此操作不可撤销。
            </p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setDeleteConfirm(null)} disabled={saving}
                className="px-4 py-2 rounded-lg border dark:border-border-dark dark:text-text-dark light:border-border-light light:text-text-light hover:bg-white/10 disabled:opacity-50 light:hover:bg-bg-light-3">
                取消
              </button>
              <button onClick={() => handleDeleteTemplate(deleteConfirm)} disabled={saving}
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
