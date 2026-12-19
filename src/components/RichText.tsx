// 轻量富文本语法：**粗体**、++小标题++（独占一行，上下大间距）、@@@@（空一行）
// 纯文本存储、渲染期解析，全部输出 React 节点；不走 dangerouslySetInnerHTML
import { Fragment, type ReactNode } from 'react';
import { spaceCjkLatin } from '@/lib/textSpacing';

// 列表/选择器等摘要场景去标记，避免直接露出 ** ++ @@@@
export function stripRichSyntax(text: string): string {
  return spaceCjkLatin(
    text
      .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
      .replace(/\+\+([^\n]+?)\+\+/g, '$1')
      .replace(/@@@@/g, '\n')
  );
}

function renderInline(
  line: string,
  key: string,
  renderPlain?: (t: string) => ReactNode
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const spaced = spaceCjkLatin(line);
  const re = /\*\*([^*\n]+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(spaced)) !== null) {
    if (m.index > last) {
      const seg = spaced.slice(last, m.index);
      nodes.push(<Fragment key={`${key}-t${i++}`}>{renderPlain ? renderPlain(seg) : seg}</Fragment>);
    }
    nodes.push(
      <strong key={`${key}-b${i++}`} className="font-bold">
        {renderPlain ? renderPlain(m[1]) : m[1]}
      </strong>
    );
    last = m.index + m[0].length;
  }
  if (last < spaced.length) {
    const seg = spaced.slice(last);
    nodes.push(<Fragment key={`${key}-t${i++}`}>{renderPlain ? renderPlain(seg) : seg}</Fragment>);
  }
  return nodes;
}

type Block =
  | { kind: 'text'; content: string }
  | { kind: 'heading'; content: string }
  | { kind: 'blank' };

function splitBlocks(text: string): Block[] {
  const out: Block[] = [];
  // @@@@ 空一行：切段并在段间插入空行块
  const sections = text.replace(/\r\n/g, '\n').split('@@@@');
  sections.forEach((section, si) => {
    if (si > 0) out.push({ kind: 'blank' });
    // ++...++ 提升为独立小标题块；前后文本各自成块，边界换行裁掉避免叠空行
    const headRe = /\+\+([^\n]+?)\+\+/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = headRe.exec(section)) !== null) {
      const before = section.slice(last, m.index).replace(/^\n+|\n+$/g, '');
      if (before.trim()) out.push({ kind: 'text', content: before });
      out.push({ kind: 'heading', content: m[1].trim() });
      last = m.index + m[0].length;
    }
    const rest = section.slice(last).replace(/^\n+|\n+$/g, '');
    if (rest.trim()) out.push({ kind: 'text', content: rest });
  });
  return out;
}

interface Props {
  text: string;
  className?: string;
  headingClassName?: string;
  // 保留既有内联装饰（如法术骰子高亮），只作用在非粗体片段上
  renderPlain?: (text: string) => ReactNode;
}

export default function RichText({ text, className = '', headingClassName, renderPlain }: Props) {
  return (
    <div className={className}>
      {splitBlocks(text).map((b, i) => {
        if (b.kind === 'blank') {
          // 与一行正文等高，视觉等价「空一行」
          return <div key={i} aria-hidden="true" className="leading-relaxed select-none">&nbsp;</div>;
        }
        if (b.kind === 'heading') {
          return (
            <div key={i} className={headingClassName ?? 'mt-4 mb-2 text-[1.05em] font-semibold leading-snug'}>
              {renderInline(b.content, `h${i}`, renderPlain)}
            </div>
          );
        }
        const lines = b.content.split('\n');
        return (
          <div key={i}>
            {lines.map((line, li) => {
              if (!line.trim()) {
                return (
                  <div key={li} aria-hidden="true" className="leading-relaxed select-none">
                    &nbsp;
                  </div>
                );
              }
              return (
                <div key={li} style={{ textIndent: '2em' }} className="leading-relaxed">
                  {renderInline(line, `p${i}-l${li}`, renderPlain)}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
