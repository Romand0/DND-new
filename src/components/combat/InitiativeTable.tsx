import { useEffect, useRef, useState } from 'react';
import { X, Play, Pencil, Keyboard, Undo2, Trash2, Zap, ChevronDown, ChevronRight } from 'lucide-react';
import type { Combatant, RoundAction } from '@/types/combat';
import { renderLogText } from '@/lib/logRichText';

interface Props {
  combatants: Combatant[];
  rounds: RoundAction[];
  batchMode: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onOpenInfoPanel: (c: Combatant) => void;
  onRemoveCombatant: (id: string) => void;
  onOpenSurpriseAttack: (round: number) => void;
  onOpenReactions?: (c: Combatant) => void;
  selectedCell: { round: number; combatantId: string } | null;
  onSelectCell: (cell: { round: number; combatantId: string } | null) => void;
  editingCell: { round: number; combatantId: string } | null;
  onSetEditingCell: (cell: { round: number; combatantId: string } | null) => void;
  onCellChange: (round: number, combatantId: string, value: string) => void;
  isPlayback: boolean;
  playbackStarted: boolean;
  playbackPaused: boolean;
  currentTurn: { round: number; combatantId: string } | null;
  onStartPlayback: () => void;
  onOpenManualRecord: (round: number, combatantId: string) => void;
  onOpenRewind: (round: number, combatantId: string, combatantIdx: number) => void;
}

export default function InitiativeTable(props: Props) {
  const {
    combatants, rounds, batchMode, selectedIds,
    onToggleSelect, onOpenInfoPanel, onRemoveCombatant, onOpenSurpriseAttack, onOpenReactions,
    selectedCell, onSelectCell, editingCell, onSetEditingCell, onCellChange,
    isPlayback, playbackStarted, playbackPaused, currentTurn,
    onStartPlayback, onOpenManualRecord, onOpenRewind,
  } = props;

  // 与玩家观战表格一致的历史轮折叠：仅放映开始后启用，当前轮自动展开，其余轮折叠为摘要条
  const [expandedRounds, setExpandedRounds] = useState<Set<number>>(new Set());
  const prevRoundRef = useRef<number | null>(null);
  const collapsible = isPlayback && playbackStarted;
  const activeRound = isPlayback && playbackStarted && currentTurn ? currentTurn.round : null;

  useEffect(() => {
    if (activeRound == null || activeRound === prevRoundRef.current) return;
    prevRoundRef.current = activeRound;
    setExpandedRounds((prev) => {
      if (prev.has(activeRound)) return prev;
      const next = new Set(prev);
      next.add(activeRound);
      return next;
    });
  }, [activeRound]);

  const toggleRound = (idx: number) =>
    setExpandedRounds((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });

  return (
    <div className="overflow-x-auto rounded-lg border dark:border-border-dark light:border-border-light max-w-[900px]">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="dark:bg-card-dark light:bg-card-light">
            <th className="p-2 border-r dark:border-border-dark light:border-border-light sticky left-0 dark:bg-card-dark light:bg-card-light z-10 w-16 text-center">
              轮次
            </th>
            {combatants.map((c, idx) => {
              const downed = c.isDead || c.isUnconscious;
              return (
              <th key={c.id} className={`p-2 pt-7 border-r dark:border-border-dark light:border-border-light min-w-[120px] max-w-[200px] relative group ${downed ? 'opacity-40' : ''}`}>
                <div className="absolute top-1 left-1 w-6 h-6 rounded-full dark:bg-gray-600 dark:text-white light:bg-gray-300 light:text-black text-xs font-bold flex items-center justify-center">
                  {idx + 1}
                  {/* 死亡：在数字标记上打红叉 */}
                  {c.isDead && (
                    <svg
                      className="absolute inset-0 w-full h-full pointer-events-none"
                      viewBox="0 0 100 100"
                      style={{ filter: 'drop-shadow(0 0 1px rgba(0,0,0,0.6))' }}
                    >
                      <line x1="20" y1="20" x2="80" y2="80" stroke="#ef4444" strokeWidth="14" strokeLinecap="round" />
                      <line x1="80" y1="20" x2="20" y2="80" stroke="#ef4444" strokeWidth="14" strokeLinecap="round" />
                    </svg>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {batchMode && (
                    <input
                      type="checkbox"
                      checked={selectedIds.has(c.id)}
                      onChange={() => onToggleSelect(c.id)}
                      className="shrink-0 cursor-pointer"
                    />
                  )}
                  {/* 名称：参战者信息按钮，点击展开「双击弹窗」（CombatantInfoPanel，等价沙盘双击棋子） */}
                  <button
                    type="button"
                    onClick={() => onOpenInfoPanel(c)}
                    className="font-medium truncate flex-1 min-w-0 text-left px-1.5 py-0.5 rounded-md border border-transparent
                               dark:text-text-dark light:text-text-light
                               dark:hover:border-primary/40 dark:hover:bg-primary/10
                               light:hover:border-primary/40 light:hover:bg-primary/10
                               transition-colors focus:outline-none focus:ring-1 focus:ring-primary/60
                               hover:underline hover:underline-offset-2 hover:decoration-primary/70"
                    title="点击查看参战者详情 / 编辑信息"
                  >
                    <span className="inline-flex items-center gap-1">
                      <Pencil className="w-3 h-3 opacity-50 shrink-0" />
                      <span>{c.name}</span>
                      {/* 专注徽标：正在维持专注类法术 */}
                      {c.concentration && (
                        <span
                          className="shrink-0 px-1 py-0.5 rounded bg-amber-500/20 text-amber-500 text-[10px] font-normal"
                          title={`维持专注：「${c.concentration.spellName}」（自第 ${c.concentration.startedRound} 轮起）`}
                        >
                          专注
                        </span>
                      )}
                      {/* 激励骰徽标：持有未消费的次数型检定加值（吟游诗人激励等） */}
                      {(() => {
                        const mod = c.pendingCheckModifiers?.find(m => !m.consumed && m.remainingUses > 0);
                        if (!mod) return null;
                        const dieLabel = mod.dice.sides > 0 ? ` d${mod.dice.sides}` : '';
                        return (
                          <span
                            className="shrink-0 px-1 py-0.5 rounded bg-sky-500/20 text-sky-400 text-[10px] font-normal"
                            title={mod.reason}
                          >
                            激励{dieLabel}
                          </span>
                        );
                      })()}
                      {/* 反应徽标：持有未决反应（借机攻击/法术反应等），点击重开处理弹窗 */}
                      {(() => {
                        const open = (c.pendingReactions || []).filter(o => !o.consumed);
                        if (open.length === 0 || !onOpenReactions) return null;
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenReactions(c);
                            }}
                            className="shrink-0 inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-amber-500/20 text-amber-500 text-[10px] font-normal hover:bg-amber-500/30 transition-colors cursor-pointer"
                            title={`${open.length} 个未决反应（点击处理）`}
                          >
                            <Zap className="w-3 h-3" />
                            {open.length}
                          </button>
                        );
                      })()}
                    </span>
                  </button>
                </div>
                {/* 先攻：只读显示（不可再点击编辑） */}
                <div
                  className="text-xs opacity-60 select-none"
                  title={`先攻：${c.initiative}（只读）`}
                >
                  先攻 {c.initiative}
                </div>
                {/* HP 条：复用玩家观战表格样式，区别是 DM 侧 PC/NPC 均显示数值 */}
                {c.maxHp != null && c.maxHp > 0 && (() => {
                  const temp = Math.max(0, c.tempHp ?? 0);
                  const hpRatio = Math.max(0, Math.min(1, (c.currentHp + temp) / c.maxHp));
                  return (
                    <div className="mt-1 space-y-1">
                      <div className="flex items-baseline justify-between gap-1 font-mono text-[10px] opacity-70">
                        <span>HP</span>
                        <span>{c.currentHp}{temp > 0 ? `+${temp}` : ''}/{c.maxHp}</span>
                      </div>
                      <div className="h-1 rounded-full bg-neutral-500/20 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            hpRatio > 0.5 ? 'bg-emerald-500' : hpRatio > 0.25 ? 'bg-amber-500' : 'bg-red-500'
                          }`}
                          style={{ width: `${hpRatio * 100}%` }}
                        />
                      </div>
                    </div>
                  );
                })()}
                {/* 单个删除按钮：仅非批量模式显示 */}
                {!batchMode && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveCombatant(c.id);
                    }}
                    className="absolute top-1 right-1 p-0.5 rounded hover:bg-danger/20 text-danger opacity-0 group-hover:opacity-100 transition-opacity"
                    title="删除参战者"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rounds.map((round, roundIndex) => {
            const isCurrentRound = collapsible && currentTurn?.round === roundIndex;
            const isExpanded = !collapsible || expandedRounds.has(roundIndex);
            if (!isExpanded) {
              // 折叠行：与玩家侧一致的单格摘要条（该轮行动记录条数）
              const actionCount = combatants.filter(
                (c) => (round[c.id] || '') !== '' && round[c.id] !== '被突袭',
              ).length;
              return (
                <tr
                  key={roundIndex}
                  onClick={() => toggleRound(roundIndex)}
                  className={`border-t dark:border-border-dark/50 light:border-border-light/50 cursor-pointer select-none ${
                    isCurrentRound ? 'bg-yellow-400/5 dark:bg-yellow-300/5' : 'hover:bg-white/5 light:hover:bg-bg-light-3'
                  }`}
                >
                  <td
                    colSpan={combatants.length + 1}
                    className={`p-1.5 text-xs dark:text-text-dark-muted light:text-text-light-muted ${
                      isCurrentRound ? 'ring-1 ring-inset ring-yellow-400/60' : ''
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <ChevronRight className="w-3.5 h-3.5" />
                      第 {roundIndex + 1} 轮 · {actionCount} 条行动记录
                      {isCurrentRound && <span className="text-yellow-600 dark:text-yellow-400 font-medium">（当前）</span>}
                    </span>
                  </td>
                </tr>
              );
            }
            return (
            <tr key={roundIndex} className="border-t dark:border-border-dark/50 light:border-border-light/50">
              <td className="p-2 border-r dark:border-border-dark light:border-border-light dark:bg-bg-dark light:bg-bg-light font-medium text-center">
                <span className="inline-flex items-center justify-center gap-1">
                  {collapsible && (
                    <button
                      type="button"
                      onClick={() => toggleRound(roundIndex)}
                      className="p-0.5 rounded hover:bg-white/10 opacity-60 light:hover:bg-bg-light-3"
                      title="收起该轮"
                    >
                      <ChevronDown className="w-3 h-3" />
                    </button>
                  )}
                  {roundIndex === 0 ? (
                    <button
                      onClick={() => onOpenSurpriseAttack(roundIndex)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-primary/10 text-primary transition-colors cursor-pointer"
                      title="设置被突袭角色"
                    >
                      {roundIndex + 1}
                    </button>
                  ) : (
                    roundIndex + 1
                  )}
                </span>
              </td>
              {combatants.map((c) => {
                const action = round[c.id] || '';
                const isEditing =
                  editingCell?.round === roundIndex &&
                  editingCell?.combatantId === c.id;
                const isSurprised = action === '被突袭';
                const isSelected = selectedCell?.round === roundIndex && selectedCell?.combatantId === c.id;
                // 暂停放映：不高亮任何回合格（因为不处于任何参战者的回合）
                const isCurrentTurn = isPlayback && playbackStarted && !playbackPaused && currentTurn?.round === roundIndex && currentTurn?.combatantId === c.id;
                // 放映模式下：
                // - 未开始放映：所有非被突袭格子可点击（用于选择放映起点）
                // - 已开始放映：当前回合格子可记录/手动输入；其它任何已发生或后续格子也允许点击（用于回溯）
                const cellClickable = isPlayback
                  ? (!isSurprised && (
                      !playbackStarted || true  // 已开始放映后允许点开任意格子查看并回溯
                    ))
                  : true;

                if (isSurprised) {
                  return (
                    <td
                      key={c.id}
                      className="p-2 border-r dark:border-border-dark light:border-border-light min-w-[120px] max-w-[200px] dark:bg-yellow-500/10 light:bg-yellow-100/50 text-center"
                      title="被突袭：本回合被突袭，失去先攻"
                    >
                      <span className="text-xs font-medium text-yellow-600 dark:text-yellow-400">被突袭</span>
                    </td>
                  );
                }

                return (
                  <td
                    key={c.id}
                    className={`p-2 border-r dark:border-border-dark light:border-border-light min-w-[120px] max-w-[200px] transition-colors relative ${
                      isSelected ? 'bg-primary/10 ring-2 ring-inset ring-primary/30' : cellClickable ? 'hover:bg-white/5 light:hover:bg-bg-light-3 cursor-pointer' : 'opacity-60'
                    } ${isCurrentTurn ? 'ring-2 ring-yellow-400 dark:ring-yellow-300 animate-pulse bg-yellow-400/10 dark:bg-yellow-300/10' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isEditing) return;
                      if (isPlayback) {
                        // 放映模式：所有非被突袭格子都可被点开
                        // （未开始放映 → 显示播放按钮；已开始放映 → 当前回合显示记录/手动输入，其它显示回溯）
                        onSelectCell({ round: roundIndex, combatantId: c.id });
                        onSetEditingCell(null);
                      } else {
                        onSelectCell({ round: roundIndex, combatantId: c.id });
                        onSetEditingCell(null);
                      }
                    }}
                  >
                    {isEditing ? (
                      <textarea
                        autoFocus
                        value={action}
                        onChange={(e) => onCellChange(roundIndex, c.id, e.target.value)}
                        onBlur={() => onSetEditingCell(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') onSetEditingCell(null);
                        }}
                        className="w-full bg-transparent outline-none resize-none text-xs"
                        rows={2}
                      />
                    ) : isSelected ? (
                      <div className="flex flex-col items-center gap-1 py-1 relative">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectCell(null);
                          }}
                          className="absolute -top-1 -right-1 p-0.5 rounded-full bg-danger text-white hover:bg-danger/80 transition-colors z-10"
                          title="取消"
                          type="button"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        <div className="whitespace-pre-wrap text-xs min-h-[2em] w-full text-center opacity-50 italic">
                          {action || '空白记录'}
                        </div>
                        {isPlayback && !playbackStarted ? (
                          // 放映模式 + 未开始放映 → 显示播放按钮（放映模式不要手动记录按钮）
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartPlayback();
                              onSelectCell(null);
                            }}
                            className="p-2 rounded-lg bg-primary text-white hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-1 text-xs"
                            title="从这里开始放映"
                          >
                            <Play className="w-3 h-3" />
                            开始放映
                          </button>
                        ) : isPlayback && playbackStarted ? (
                          // 放映模式 + 已开始放映：仅当前回合/之前的回合格支持「手动记录/手动输入」，所有回合格都支持「回溯」
                          <>
                            {(isCurrentTurn ||
                              roundIndex < (currentTurn?.round ?? Infinity) ||
                              (roundIndex === (currentTurn?.round ?? -1) &&
                                (combatants.findIndex(x => x.id === c.id)) < (combatants.findIndex(x => x.id === currentTurn?.combatantId) ?? Infinity))
                            ) ? (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenManualRecord(roundIndex, c.id);
                                  }}
                                  className="p-2 rounded-lg bg-primary text-white hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-1 text-xs"
                                  title="手动记录"
                                >
                                  <Pencil className="w-3 h-3" />
                                  记录
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSetEditingCell({ round: roundIndex, combatantId: c.id });
                                    onSelectCell(null);
                                  }}
                                  className="text-xs px-2 py-0.5 rounded border dark:border-border-dark light:border-border-light hover:bg-white/5 transition-colors flex items-center gap-1 light:hover:bg-bg-light-3"
                                  title="手动输入"
                                >
                                  <Keyboard className="w-3 h-3" />
                                  手动输入
                                </button>
                              </>
                            ) : null}
                            {/* 放映模式：任何已过/当前/后续回合格都提供回溯（只要不是纯占位符） */}
                            {action !== '被突袭' && action !== '昏迷中，无法行动' && action !== '死亡' && (() => {
                              const cidx = combatants.findIndex(x => x.id === c.id);
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenRewind(roundIndex, c.id, cidx);
                                  }}
                                  className="text-xs px-2 py-0.5 rounded border border-amber-500/40 text-amber-500 hover:bg-amber-500/10 transition-colors flex items-center gap-1"
                                  title="回溯到此回合（之后所有记录清空并还原生命值/沙盘）"
                                >
                                  <Undo2 className="w-3 h-3" />
                                  回溯到此
                                </button>
                              );
                            })()}
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenManualRecord(roundIndex, c.id);
                              }}
                              className="p-2 rounded-lg bg-primary text-white hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-1 text-xs"
                              title="手动记录"
                            >
                              <Pencil className="w-3 h-3" />
                              记录
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSetEditingCell({ round: roundIndex, combatantId: c.id });
                                onSelectCell(null);
                              }}
                              className="text-xs px-2 py-0.5 rounded border dark:border-border-dark light:border-border-light hover:bg-white/5 transition-colors flex items-center gap-1 light:hover:bg-bg-light-3"
                              title="手动输入"
                            >
                              <Keyboard className="w-3 h-3" />
                              手动输入
                            </button>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="whitespace-pre-wrap break-words text-xs min-h-[2em]">{renderLogText(action || '')}</div>
                    )}
                  </td>
                );
              })}
            </tr>
          );
          })}
        </tbody>
      </table>
    </div>
  );
}
