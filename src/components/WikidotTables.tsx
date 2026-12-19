// Wikidot 表格渲染组件：|| 表头 || / | 数据行 |，多块以空行分隔（同一字段承载多张表）
// 法术（SpellDetail）与装备（EquipmentDetail / CharacterEquipmentCard）共用同一解析与样式
import { spaceCjkLatin } from '@/lib/textSpacing';

export function splitWikidotBlocks(table: string): string[] {
  return table
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
}

// 解析 Wikidot 表格表头（首个 || 行）
export function parseWikidotHeaders(wikidot: string): string[] {
  const lines = wikidot.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  for (const line of lines) {
    if (line.startsWith('||')) {
      return line.slice(2, -2).split('||').map((c) => c.trim());
    }
  }
  return [];
}

// 解析 Wikidot 表格数据行（| 行，排除 || 表头）
export function parseWikidotRows(wikidot: string): string[][] {
  const lines = wikidot.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  const rows: string[][] = [];
  for (const line of lines) {
    if (line.startsWith('|') && !line.startsWith('||')) {
      const cells = line.slice(1, -1).split('|').map((c) => c.trim());
      rows.push(cells);
    }
  }
  return rows;
}

interface Props {
  table: string;
}

export default function WikidotTables({ table }: Props) {
  const blocks = splitWikidotBlocks(table);
  if (blocks.length === 0) return null;
  return (
    <div className="space-y-3">
      {blocks.map((block, bi) => {
        const headers = parseWikidotHeaders(block);
        const rows = parseWikidotRows(block);
        return (
          <div key={bi} className="overflow-x-auto rounded-lg border dark:border-border-dark light:border-border-light">
            <table className="w-full text-sm">
              {headers.length > 0 && (
                <thead>
                  <tr className="dark:bg-card-dark light:bg-card-light font-bold">
                    {headers.map((header, i) => (
                      <th key={i} className="px-3 py-2 text-left whitespace-nowrap">{spaceCjkLatin(header)}</th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {rows.map((row, ri) => (
                  <tr key={ri} className={ri % 2 === 0 ? 'bg-green-50 dark:bg-green-900/20' : 'bg-white dark:bg-transparent'}>
                    {row.map((cell, ci) => (
                      <td key={ci} className="px-3 py-2 border-t dark:border-border-dark/50 light:border-border-light/50">{spaceCjkLatin(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
