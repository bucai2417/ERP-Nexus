import type { ReactNode } from 'react';
import type { ChatToolSource } from '../../services/api';

interface AnswerMarkdownProps {
  text: string;
  citationCount?: number;
  onCitation?: (index: number) => void;
  toolSources?: ChatToolSource[];
  onToolSource?: (id: string) => void;
}

interface RenderCtx {
  citationCount: number;
  onCitation?: (index: number) => void;
  toolSourceIds: Set<string>;
  onToolSource?: (id: string) => void;
}

const ATTACHMENT_PATH = /^\/api\/v1\/ai\/chat\/attachments\/[0-9a-fA-F-]{36}\/content$/;
const ATTACHMENT_SCHEME = /^attachment:\/\/([0-9a-fA-F-]{36})$/;

/** 仅允许 http/https 外链与站内聊天附件地址，拒绝 javascript:/data: 等危险协议。 */
function safeUrl(raw: string): string | null {
  const value = raw.trim();
  const scheme = value.match(ATTACHMENT_SCHEME);
  if (scheme) return `/api/v1/ai/chat/attachments/${scheme[1]}/content`;
  if (ATTACHMENT_PATH.test(value)) return value;
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
    } catch {
      return null;
    }
  }
  return null;
}

function renderInline(
  text: string,
  ctx: RenderCtx,
  keyPrefix: string,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\[(\d{1,2})\]|\[T(\d{1,2})\])/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const key = `${keyPrefix}-${i++}`;
    if (match[2] !== undefined && match[3] !== undefined) {
      const src = safeUrl(match[3]);
      if (src) {
        nodes.push(
          <a key={key} href={src} target="_blank" rel="noopener noreferrer nofollow" className="nx-ai-md-img-link">
            <img className="nx-ai-md-img" src={src} alt={match[2] || 'image'} loading="lazy" />
          </a>,
        );
      } else {
        nodes.push(match[2] || match[0]);
      }
    } else if (match[4] !== undefined && match[5] !== undefined) {
      const href = safeUrl(match[5]);
      if (href) {
        nodes.push(
          <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow" className="nx-ai-md-link">
            {match[4]}
          </a>,
        );
      } else {
        nodes.push(match[4]);
      }
    } else if (match[6] !== undefined) {
      nodes.push(<strong key={key}>{match[6]}</strong>);
    } else if (match[7] !== undefined) {
      nodes.push(<code key={key} className="nx-ai-md-code-inline">{match[7]}</code>);
    } else if (match[8] !== undefined) {
      const n = Number(match[8]);
      if (n >= 1 && n <= ctx.citationCount) {
        nodes.push(
          <button
            key={key}
            type="button"
            className="nx-ai-cite"
            title={`[${n}]`}
            onClick={() => ctx.onCitation?.(n - 1)}
          >
            {n}
          </button>,
        );
      } else {
        nodes.push(match[0]);
      }
    } else if (match[9] !== undefined) {
      const sourceId = `T${Number(match[9])}`;
      if (ctx.toolSourceIds.has(sourceId)) {
        nodes.push(
          <button
            key={key}
            type="button"
            className="nx-ai-tool-cite"
            title={sourceId}
            onClick={() => ctx.onToolSource?.(sourceId)}
          >
            {sourceId}
          </button>,
        );
      } else {
        nodes.push(match[0]);
      }
    } else {
      nodes.push(match[0]);
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function splitRow(row: string): string[] {
  const trimmed = row.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i++;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

/** 安全 Markdown 渲染：不注入 HTML，解析标题/列表/任务列表/表格/代码块/引用/分隔线/图片/链接/粗体/行内代码/引用角标/工具来源标记。 */
export function AnswerMarkdown({ text, citationCount = 0, onCitation, toolSources = [], onToolSource }: AnswerMarkdownProps) {
  const ctx: RenderCtx = {
    citationCount,
    onCitation,
    toolSourceIds: new Set(toolSources.map(source => source.id)),
    onToolSource,
  };
  const lines = (text ?? '').replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line.trim())) {
      const lang = line.trim().slice(3).trim().replace(/[^\w+#-]/g, '').slice(0, 20);
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        code.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <div key={key++} className="nx-ai-md-code">
          {lang && <div className="nx-ai-md-code-lang">{lang}</div>}
          <pre className="nx-ai-md-pre"><code>{code.join('\n')}</code></pre>
        </div>,
      );
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = Math.min(6, heading[1].length);
      blocks.push(
        <div key={key++} className={`nx-ai-md-h nx-ai-md-h${level}`}>
          {renderInline(heading[2].trim(), ctx, `h${key}`)}
        </div>,
      );
      i++;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={key++} className="nx-ai-md-table-wrap">
          <table className="nx-ai-md-table">
            <thead>
              <tr>
                {head.map((cell, ci) => <th key={ci}>{renderInline(cell, ctx, `th${key}-${ci}`)}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => <td key={ci}>{renderInline(cell, ctx, `td${key}-${ri}-${ci}`)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote key={key++} className="nx-ai-md-quote">
          {renderInline(quote.join('\n'), ctx, `q${key}`)}
        </blockquote>,
      );
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={key++} className="nx-ai-md-hr" />);
      i++;
      continue;
    }
    const listMatch = line.match(/^\s*([-*+]|\d+\.)\s+/);
    if (listMatch) {
      const ordered = /\d+\./.test(listMatch[1]);
      const items: string[] = [];
      while (i < lines.length) {
        const item = lines[i].match(/^\s*([-*+]|\d+\.)\s+(.*)$/);
        if (!item || /\d+\./.test(item[1]) !== ordered) break;
        items.push(item[2]);
        i++;
      }
      const children = items.map((item, idx) => {
        const task = item.match(/^\[([ xX])\]\s+(.*)$/);
        if (task) {
          const done = task[1].toLowerCase() === 'x';
          return (
            <li key={idx} className="nx-ai-md-list-task">
              <span className={`nx-ai-md-check${done ? ' is-done' : ''}`}>{done ? '☑' : '☐'}</span>
              <span>{renderInline(task[2], ctx, `li${key}-${idx}`)}</span>
            </li>
          );
        }
        return <li key={idx}>{renderInline(item, ctx, `li${key}-${idx}`)}</li>;
      });
      blocks.push(ordered
        ? <ol key={key++} className="nx-ai-md-list">{children}</ol>
        : <ul key={key++} className="nx-ai-md-list">{children}</ul>);
      continue;
    }
    const paragraph: string[] = [];
    while (
      i < lines.length && lines[i].trim()
      && !/^```/.test(lines[i].trim())
      && !/^(#{1,6})\s+/.test(lines[i])
      && !/^\s*>\s?/.test(lines[i])
      && !/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i])
      && !/^\s*([-*+]|\d+\.)\s+/.test(lines[i])
      && !(lines[i].includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1]))
    ) {
      paragraph.push(lines[i]);
      i++;
    }
    if (paragraph.length) {
      blocks.push(
        <p key={key++} className="nx-ai-md-p">
          {renderInline(paragraph.join('\n'), ctx, `p${key}`)}
        </p>,
      );
    } else {
      i++;
    }
  }

  return (
    <div className="nx-ai-md">
      {blocks.length ? blocks : <p className="nx-ai-md-p">{renderInline(text ?? '', ctx, 'empty')}</p>}
    </div>
  );
}
