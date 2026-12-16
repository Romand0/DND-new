import { useState } from 'react';
import { X } from 'lucide-react';
import type { Character } from '@/types/character';
import type { SystemSelectionAudit } from '@/lib/systemSelection';
import { reconcileSystemSelection } from '@/lib/systemSelection';
import { characterStore } from '@/data/characterStore';

interface Props {
  character: Character;
  audit: SystemSelectionAudit;
  onClose: () => void;
}

export default function SystemSelectionDialog(props: Props) {
  const { character, audit, onClose } = props;
  const memberNames = audit.members.map((member) => member.name);
  const [selected, setSelected] = useState<string[]>(() => {
    const existing = memberNames.filter((name) => audit.selectedNames.includes(name));
    return existing.length > audit.limit ? existing.slice(0, audit.limit) : existing;
  });

  const toggle = (name: string) => {
    setSelected((current) => {
      if (current.includes(name)) return current.filter((item) => item !== name);
      if (current.length >= audit.limit) return current;
      return [...current, name];
    });
  };

  const save = () => {
    characterStore.update(character.id, {
      features: reconcileSystemSelection(character, audit, selected),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 light:bg-black/35 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-xl border p-4 shadow-xl dark:border-border-dark dark:bg-bg-dark light:border-border-light light:bg-bg-light"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold dark:text-text-dark light:text-text-light">
              校正{audit.system}
            </h3>
            <p className="mt-1 text-xs dark:text-text-dark-muted light:text-text-light-muted">
              当前等级累计可选 {audit.limit} 项，卡片现有 {audit.selectedCount} 项。
              {audit.over ? '已超发，请取消多余项。' : '尚未选够，请补齐。'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-2 text-xs tabular-nums dark:text-text-dark light:text-text-light">
          已选 {selected.length} / {audit.limit}
        </div>

        <div className="mt-2 max-h-72 space-y-1 overflow-y-auto pr-1">
          {audit.members.map((member) => {
            const checked = selected.includes(member.name);
            const disabled = !checked && selected.length >= audit.limit;
            return (
              <label
                key={member.name}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                  checked
                    ? 'border-primary/50 bg-primary/5'
                    : 'dark:border-border-dark light:border-border-light'
                } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggle(member.name)}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block font-medium dark:text-text-dark light:text-text-light">{member.name}</span>
                  {member.description && (
                    <span className="mt-0.5 line-clamp-2 block dark:text-text-dark-muted light:text-text-light-muted">
                      {member.description}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </div>

        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-3 py-1.5 text-xs dark:border-border-dark light:border-border-light"
          >
            取消
          </button>
          <button
            type="button"
            disabled={selected.length !== audit.limit}
            onClick={save}
            className="rounded-lg bg-primary px-3 py-1.5 text-xs text-white disabled:opacity-50"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
