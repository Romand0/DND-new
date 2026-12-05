import React, { useState, useEffect, useCallback } from 'react';
import type { FlowDefinition } from '@/types/flow';
import { BindingService } from '@/services/bindingService';
import { bindingStore } from '@/data/bindingStore';
import flowStore from '@/data/flowStore';
import {
  resolveSpellBindings,
  isSeedOnlyFlow,
  type ResolvedSpellBinding,
} from '@/data/spellFlowBindingResolver';

interface SpellFlowBindingManagerProps {
  spellId: string;
  spellName: string;
  onBindingChange?: () => void;
}

export const SpellFlowBindingManager: React.FC<SpellFlowBindingManagerProps> = ({
  spellId,
  spellName,
  onBindingChange
}) => {
  const [bindings, setBindings] = useState<ResolvedSpellBinding[]>([]);
  const [availableFlows, setAvailableFlows] = useState<FlowDefinition[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const resolved = resolveSpellBindings(spellId);
      setBindings(resolved);
      // 种子独有流程只能通过 spellId 自绑定，手动绑定会撞后端「流程不存在」，
      // 因此不进入可选列表；已发布到 D1 的种子覆盖流程仍可手动绑定。
      const unbound = flowStore.getAll().filter(
        flow => !resolved.some(b => b.flowId === flow.id) && !isSeedOnlyFlow(flow.id)
      );
      setAvailableFlows(unbound);
    } catch (error) {
      console.error('加载绑定信息失败:', error);
    } finally {
      setLoading(false);
    }
  }, [spellId]);

  // 首次加载
  useEffect(() => { loadData(); }, [loadData]);

  // 订阅绑定与流程变化（含种子载入）自动重载
  useEffect(() => {
    const unsubBinding = bindingStore.subscribe(() => { loadData(); });
    const unsubFlow = flowStore.subscribe(() => { loadData(); });
    return () => {
      unsubBinding();
      unsubFlow();
    };
  }, [loadData]);

  const handleBind = async (flowId: string) => {
    try {
      await BindingService.bindSpellToFlow(spellId, flowId);
      // 不需要手动 loadData，subscribe 会自动触发
      onBindingChange?.();
    } catch (error) {
      console.error('绑定失败:', error);
      alert('绑定失败: ' + (error as Error).message);
    }
  };

  const handleUnbind = async (bindingId: string) => {
    try {
      await BindingService.unbindSpellFromFlow(bindingId);
      // 同理，不需要手动 loadData
      onBindingChange?.();
    } catch (error) {
      console.error('解绑失败:', error);
      alert('解绑失败: ' + (error as Error).message);
    }
  };

  if (loading) return <div>加载中...</div>;

  return (
    <div className="binding-manager">
      <h4>法术流程绑定 - {spellName}</h4>

      {/* 已绑定的流程 */}
      {bindings.length > 0 && (
        <div className="bound-flows">
          <h5>已绑定流程 ({bindings.length})</h5>
          <ul className="space-y-2">
            {bindings.map(({ key, flow, source, bindingId }) => {
              return (
                <li key={key} className="flex justify-between items-center p-2 bg-gray-100 rounded">
                  <div>
                    <span className="font-medium">{flow.name}</span>
                    <span className="text-sm text-gray-500 ml-2">({flow.category || 'custom'})</span>
                    {source === 'seed' && (
                      <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] align-middle bg-primary/15 text-primary">
                        种子自绑定
                      </span>
                    )}
                  </div>
                  {source === 'cloud' && bindingId && (
                    <button
                      onClick={() => handleUnbind(bindingId)}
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

      {/* 可选的流程 */}
      {availableFlows.length > 0 && (
        <div className="available-flows">
          <h5>可选流程 ({availableFlows.length})</h5>
          <ul className="space-y-2">
            {availableFlows.map(flow => (
              <li key={flow.id} className="flex justify-between items-center p-2 bg-gray-50 rounded">
                <div>
                  <span className="font-medium">{flow.name}</span>
                  <span className="text-sm text-gray-500 ml-2">({flow.category || 'custom'})</span>
                </div>
                <button
                  onClick={() => handleBind(flow.id)}
                  className="px-3 py-1 bg-blue-500 text-white rounded hover:bg-blue-600 text-sm"
                >
                  绑定
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {bindings.length === 0 && availableFlows.length === 0 && (
        <div className="text-gray-500 text-center py-4">
          暂无可用的流程
        </div>
      )}
    </div>
  );
};
