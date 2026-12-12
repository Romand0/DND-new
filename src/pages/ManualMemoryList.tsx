import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import manualMemoryStore, { type ManualMemory, type ManualMemoryFields } from '@/data/manualMemoryStore';
import type { ManualRecordType } from '@/types/combat';
import { Bookmark, Trash2, ArrowLeft, Pencil } from 'lucide-react';

const TYPE_LABELS: Record<ManualRecordType, string> = {
  attack: '攻击',
  damage: '直接伤害',
  recovery: '恢复',
  save: '豁免判定',
  range: '范围施法',
  zone: '区域施法',
  status: '状态/条件',
};

function stepSummary(type: ManualRecordType, f: ManualMemoryFields): string {
  switch (type) {
    case 'attack':
    case 'damage': {
      const parts = [] as string[];
      if (f.damage) parts.push(`伤害 ${f.damage}`);
      parts.push(f.damageType || '未声明类型');
      if (type === 'attack' && f.attackBonus) parts.push(`命中加值 ${f.attackBonus}`);
      if (f.gateEnabled) parts.push('内联豁免门');
      return parts.join(' · ');
    }
    case 'recovery':
      return `恢复 ${f.healAmount || '?'} · ${f.healMethod || '未填方式'}`;
    case 'save':
      return `DC ${f.saveDc || '?'} · ${f.saveAbility} 豁免 · 成功${f.halfOnSave ? '半伤' : '免伤'}${f.gateEnabled ? ' · 内联豁免门' : ''}`;
    case 'status':
      return `${f.statusMode === 'apply' ? '附加' : '解除'} ${f.statusKey || '?'} · 持续 ${f.statusDurationRounds || '0'} 回合`;
    case 'zone':
      return `${f.zoneShape} ${f.zoneSizeFt || '?'} 尺 · ${f.zoneType} · 持续 ${f.zoneDurationRounds || '0'} 回合${f.zoneMovable ? ' · 可移动' : ''}`;
    case 'range':
      return '范围施法（目标现场选择）';
    default:
      return '';
  }
}

export default function ManualMemoryList() {
  const navigate = useNavigate();
  const [memories, setMemories] = useState<ManualMemory[]>([]);

  const load = useCallback(() => setMemories(manualMemoryStore.getAll()), []);

  useEffect(() => {
    load();
    return manualMemoryStore.subscribe(load);
  }, [load]);

  const handleDelete = (id: string) => {
    if (!window.confirm('确定删除该条操作记忆？删除后不可恢复')) return;
    manualMemoryStore.remove(id);
  };

  const handleClear = () => {
    if (memories.length === 0) return;
    if (!window.confirm('确定清空全部操作记忆？不可恢复')) return;
    manualMemoryStore.clear();
  };

  const handleRename = (m: ManualMemory) => {
    const name = window.prompt('重命名操作记忆', m.label);
    if (name != null) manualMemoryStore.rename(m.id, name);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2 dark:text-text-dark light:text-text-light">
            <Bookmark className="w-7 h-7 text-primary" />
            操作记忆库
          </h1>
          <p className="mt-1 text-sm dark:text-text-dark-muted light:text-text-light-muted">
            共 {memories.length} 条记忆，走同一技能时可选择预填；按当前团组隔离
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => navigate('/combat')}
            className="px-3 py-2 text-sm border dark:border-border-dark light:border-border-light dark:text-text-dark light:text-text-light rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回战斗列表
          </button>
          <button
            onClick={handleClear}
            disabled={memories.length === 0}
            className="px-3 py-2 text-sm border border-danger/50 text-danger hover:bg-danger/10 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            清空全部
          </button>
        </div>
      </div>

      {memories.length === 0 ? (
        <div className="text-center py-12 rounded-xl border-2 border-dashed dark:border-border-dark light:border-border-light">
          <Bookmark className="w-16 h-16 mx-auto mb-4 opacity-30 dark:text-text-dark-muted light:text-text-light-muted" />
          <p className="dark:text-text-dark-muted light:text-text-light-muted">
            暂无操作记忆。在战斗中使用手动记录完成一次声明后会自动记住
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {memories.map(m => (
            <div
              key={m.id}
              className="p-4 rounded-xl border dark:border-border-dark light:border-border-light dark:bg-card-dark light:bg-card-light"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold dark:text-text-dark light:text-text-light truncate flex items-center gap-2">
                    {m.label}
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30 shrink-0">
                      {m.steps.length} 步
                    </span>
                  </h3>
                  <div className="mt-1 space-y-0.5">
                    {m.steps.map((s, i) => (
                      <div
                        key={i}
                        className="text-sm dark:text-text-dark-muted light:text-text-light-muted flex items-start gap-1.5"
                      >
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 shrink-0 mt-0.5">
                          {i + 1}. {TYPE_LABELS[s.templateType]}
                        </span>
                        <span className="min-w-0">{stepSummary(s.templateType, s.fields)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted mt-1">
                    调用 {m.useCount} 次 · 更新于 {new Date(m.updatedAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleRename(m)}
                    className="p-2 rounded-lg hover:bg-primary/15 text-primary transition-colors"
                    title="重命名"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(m.id)}
                    className="p-2 rounded-lg hover:bg-danger/20 text-danger transition-colors"
                    title="删除记忆"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
