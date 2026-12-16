import React, { useMemo, useState } from 'react';
import { ArrowRight, CornerDownRight, ChevronDown, ChevronRight } from 'lucide-react';
import type { FlowDefinition } from '@/types/flow';
import { NODE_TYPE_REGISTRY } from '@/types/flow';
import { buildFlowOutline } from '@/utils/flow-editor/flow-outline';
import { describeNodeConfig } from '@/utils/flowDescribe';

interface FlowStructureOutlineProps {
  flow: FlowDefinition;
}

/**
 * 流程结构大纲：按拓扑顺序把节点与衔接关系列成线性步骤，不涉及坐标。
 * 平面化卡片 + 属性详情默认折叠。
 */
export default function FlowStructureOutline({ flow }: FlowStructureOutlineProps) {
  const steps = useMemo(() => buildFlowOutline(flow), [flow]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const toggle = (nodeId: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  if (steps.length === 0) {
    return (
      <div className="text-sm dark:text-text-dark-muted light:text-text-light-muted">
        该流程暂无节点
      </div>
    );
  }

  return (
    <ol className="space-y-1.5">
      {steps.map((step, index) => {
        const meta = NODE_TYPE_REGISTRY.find(m => m.type === step.node.type);
        const descriptions = describeNodeConfig(step.node);
        const isOpen = expanded.has(step.node.id);

        return (
          <li key={step.node.id}>
            <div className="rounded-lg border dark:border-border-dark light:border-border-light overflow-hidden">
              {/* 卡片头：序号 + 标签 + 展开开关 */}
              <button
                onClick={() => toggle(step.node.id)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white flex-shrink-0"
                  style={{ backgroundColor: meta?.color || '#6b7280' }}
                >
                  {index + 1}
                </span>
                <span className="font-semibold text-sm dark:text-text-dark light:text-text-light truncate">
                  {step.node.label}
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] flex-shrink-0 dark:bg-white/10 light:bg-bg-light-2 dark:text-text-dark-muted light:text-text-light-muted">
                  {step.typeLabel}
                </span>
                {descriptions.length > 0 && (
                  <span className="ml-auto flex items-center gap-1 text-[10px] dark:text-text-dark-muted light:text-text-light-muted flex-shrink-0">
                    <span>{descriptions.length} 项属性</span>
                    {isOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </span>
                )}
                {descriptions.length === 0 && step.transitions.length === 0 && (
                  <span className="ml-auto text-[10px] dark:text-text-dark-muted light:text-text-light-muted flex-shrink-0">
                    终点
                  </span>
                )}
              </button>

              {/* 展开区：自然语言属性 + 衔接关系 */}
              {isOpen && (
                <div className="px-2.5 pb-2 space-y-1.5">
                  {descriptions.length > 0 && (
                    <ul className="space-y-0.5">
                      {descriptions.map((line, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-1.5 text-xs dark:text-text-dark-muted light:text-text-light-muted"
                        >
                          <span className="mt-1.5 w-1 h-1 rounded-full flex-shrink-0 dark:bg-text-dark-muted light:bg-text-light-muted opacity-60" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {step.transitions.length === 0 ? (
                    <div className="text-xs dark:text-text-dark-muted light:text-text-light-muted">
                      （终点，无后续衔接）
                    </div>
                  ) : (
                    <ul className="space-y-0.5">
                      {step.transitions.map(t => (
                        <li
                          key={t.edgeId}
                          className="flex items-center gap-1.5 text-xs dark:text-text-dark-muted light:text-text-light-muted"
                        >
                          <CornerDownRight className="w-3 h-3 flex-shrink-0 opacity-60" />
                          {!t.isDefault && (
                            <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-medium">
                              {t.label}
                            </span>
                          )}
                          <ArrowRight className="w-3 h-3 flex-shrink-0 opacity-60" />
                          <span className="dark:text-text-dark light:text-text-light">
                            {t.targetLabel}
                          </span>
                          {t.condition && (
                            <span className="text-[10px] opacity-70">（{t.condition}）</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
