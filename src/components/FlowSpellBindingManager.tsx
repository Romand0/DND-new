import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type { Spell } from '@/types/spell';
import { BindingService } from '@/services/bindingService';
import { bindingStore } from '@/data/bindingStore';
import flowStore from '@/data/flowStore';
import { spellStore } from '@/data/spellStore';
import { getSeedFlow } from '@/data/flowSeed';
import { fetchAllSpells, fetchBindingsByFlow } from '@/lib/api';

interface FlowSpellBindingManagerProps {
  flowId: string;
  flowName: string;
  status?: 'draft' | 'published';
  onBindingChange?: () => void;
}

interface BoundItem {
  spell: Spell;
  source: 'cloud' | 'seed';
  bindingId?: string;
}

export const FlowSpellBindingManager: React.FC<FlowSpellBindingManagerProps> = ({
  flowId,
  flowName,
  status = 'draft',
  onBindingChange
}) => {
  const [boundItems, setBoundItems] = useState<BoundItem[]>([]);
  const [availableSpells, setAvailableSpells] = useState<Spell[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      // 以云端为真源：此前读本地缓存（bindingStore），与云端漂移时会显示幽灵绑定且解绑 404
      const [allSpells, bindings] = await Promise.all([
        fetchAllSpells<Spell[]>(),
        fetchBindingsByFlow<any[]>(flowId),
      ]);
      const items: BoundItem[] = bindings
        .filter(b => b.spell)
        .map(b => ({ spell: b.spell as Spell, source: 'cloud' as const, bindingId: b.id }));
      const boundIds = new Set(items.map(item => item.spell.id));

      // 种子流程通过 spellId 自绑定，D1 无绑定行；补一条只读绑定
      const seed = getSeedFlow(flowId);
      if (seed?.spellId && !boundIds.has(seed.spellId)) {
        const seedSpell =
          allSpells.find(spell => spell.id === seed.spellId) ??
          spellStore.getById(seed.spellId);
        if (seedSpell) {
          items.push({ spell: seedSpell, source: 'seed' });
          boundIds.add(seedSpell.id);
        }
      }

      setBoundItems(items);
      setAvailableSpells(allSpells.filter(spell => !boundIds.has(spell.id)));
    } catch (error) {
      console.error('加载绑定信息失败:', error);
    } finally {
      setLoading(false);
    }
  }, [flowId]);

  useEffect(() => { loadData(); }, [loadData]);

  // 同名判定：法术名与流程名完全一致（忽略大小写与首尾空格）
  const isSameNameAsFlow = useCallback((spell: Spell) => {
    const key = flowName.trim().toLowerCase();
    return key !== '' && spell.name.trim().toLowerCase() === key;
  }, [flowName]);

  // 可选法术列表；与流程同名的条目稳定置顶（Array.sort 自 ES2019 起稳定），便于直接绑定同名法术
  const sortedAvailableSpells = useMemo(() => {
    return [...availableSpells].sort(
      (a, b) => Number(isSameNameAsFlow(b)) - Number(isSameNameAsFlow(a))
    );
  }, [availableSpells, isSameNameAsFlow]);

  // 订阅绑定与流程变化（含种子载入）自动重载
  useEffect(() => {
    const unsubBinding = bindingStore.subscribe(() => { loadData(); });
    const unsubFlow = flowStore.subscribe(() => { loadData(); });
    return () => {
      unsubBinding();
      unsubFlow();
    };
  }, [loadData]);

  const handleBind = async (spellId: string) => {
    try {
      await BindingService.bindSpellToFlow(spellId, flowId);
      onBindingChange?.();
    } catch (error) {
      console.error('绑定失败:', error);
      alert('绑定失败: ' + (error as Error).message);
    }
  };

  const handleUnbind = async (item: BoundItem) => {
    if (!item.bindingId) return;
    try {
      await BindingService.unbindSpellFromFlow(item.bindingId);
      onBindingChange?.();
      await loadData();
    } catch (error) {
      console.error('解绑失败:', error);
      alert('解绑失败: ' + (error as Error).message);
    }
  };

  if (loading) return <div>加载中...</div>;

  return (
    <div className="binding-manager">
      <h4>流程法术绑定 - {flowName}</h4>

      {/* 状态提示 */}
      <div className={`mb-4 p-3 rounded-lg ${
        status === 'published'
          ? 'bg-blue-50 border border-blue-200'
          : 'bg-gray-50 border border-gray-200'
      }`}>
        <p className="text-sm">
          {status === 'published'
            ? '已发布流程：建议绑定法术以便正常使用。绑定后可以随时更改。'
            : '草稿流程：法术绑定是可选的。绑定后可以在发布时自动使用。'
          }
        </p>
      </div>

      {/* 已绑定的法术 */}
      {boundItems.length > 0 && (
        <div className="bound-spells">
          <h5>已绑定法术 ({boundItems.length})</h5>
          <ul className="space-y-2">
            {boundItems.map(item => {
              const spell = item.spell;
              return (
                <li key={`${item.source}:${spell.id}`} className="flex justify-between items-center p-2 bg-gray-100 rounded">
                  <div>
                    <span className="font-medium">{spell.name}</span>
                    <span className="text-sm text-gray-500 ml-2">
                      {spell.level}环 {spell.school}
                    </span>
                    {item.source === 'seed' && (
                      <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] align-middle bg-primary/15 text-primary">
                        种子自绑定
                      </span>
                    )}
                  </div>
                  {item.source === 'cloud' && (
                    <button
                      onClick={() => handleUnbind(item)}
                      className="px-3 py-1 bg-red-500 text-white rounded hover:bg-red-600 text-sm"
                    >
                      解绑
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* 可选的法术 */}
      {sortedAvailableSpells.length > 0 && (
        <div className="available-spells">
          <h5>可选法术 ({sortedAvailableSpells.length})</h5>
          <ul className="space-y-2">
            {sortedAvailableSpells.map(spell => (
              <li key={spell.id} className="flex justify-between items-center p-2 bg-gray-50 rounded">
                <div>
                  <span className="font-medium">
                    {spell.name}
                    {isSameNameAsFlow(spell) && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] align-middle bg-primary/15 text-primary">同名</span>
                    )}
                  </span>
                  <span className="text-sm text-gray-500 ml-2">
                    {spell.level}环 {spell.school}
                  </span>
                </div>
                <button
                  onClick={() => handleBind(spell.id)}
                  className="px-3 py-1 bg-blue-500 text-white rounded hover:bg-blue-600 text-sm"
                >
                  绑定
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 状态特定的提示 */}
      {boundItems.length === 0 && (
        <div className={`p-4 rounded-lg text-center ${
          status === 'published'
            ? 'bg-red-50 border border-red-200 text-red-700'
            : 'bg-gray-50 border border-gray-200 text-gray-500'
        }`}>
          {status === 'published'
            ? '已发布流程建议绑定至少一个法术以便使用'
            : '暂未绑定法术，可以随时添加'
          }
        </div>
      )}

      {boundItems.length > 0 && availableSpells.length === 0 && (
        <div className="text-gray-500 text-center py-4">
          所有可用的法术都已绑定
        </div>
      )}
    </div>
  );
};
