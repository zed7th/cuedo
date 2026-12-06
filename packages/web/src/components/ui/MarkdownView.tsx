import type { ReactNode } from 'react';

interface MarkdownViewProps {
  content: string;
  emptyText?: string;
}

/** 校验链接协议安全性，防止 javascript: 等 XSS */
function isSafeHref(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('/')
  );
}

/** 渲染单行内联 Markdown（加粗、斜体、删除线、行内代码、链接） */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern =
    /(`[^`]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*]+)\*\*)|(~~([^~]+)~~)|(\*([^*]+)\*)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-${tokenIdx++}`;
    if (match[1]) {
      nodes.push(<code key={key}>{match[1].slice(1, -1)}</code>);
    } else if (match[2] && match[3] && match[4]) {
      const label = match[3];
      const href = match[4];
      if (isSafeHref(href)) {
        nodes.push(
          <a key={key} href={href} target="_blank" rel="noreferrer noopener">
            {label}
          </a>,
        );
      } else {
        nodes.push(match[2]);
      }
    } else if (match[5] && match[6]) {
      nodes.push(<strong key={key}>{match[6]}</strong>);
    } else if (match[7] && match[8]) {
      nodes.push(<del key={key}>{match[8]}</del>);
    } else if (match[9] && match[10]) {
      nodes.push(<em key={key}>{match[10]}</em>);
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

/** 极简安全的纯 React Markdown 渲染组件（零 innerHTML 风险） */
export function MarkdownView({ content, emptyText = '暂无说明' }: MarkdownViewProps) {
  const trimmed = content.trim();
  if (!trimmed) {
    return (
      <p className="text-sm italic" style={{ color: 'var(--text-muted)' }}>
        {emptyText}
      </p>
    );
  }

  const lines = trimmed.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';

    // 跳过空行
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // 围栏代码块
    if (line.trimStart().startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trimStart().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre key={`code-${i}`}>
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // 标题
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch?.[1] && headingMatch[2]) {
      const level = headingMatch[1].length;
      const body = renderInline(headingMatch[2], `h-${i}`);
      if (level === 1) blocks.push(<h1 key={`h-${i}`}>{body}</h1>);
      else if (level === 2) blocks.push(<h2 key={`h-${i}`}>{body}</h2>);
      else blocks.push(<h3 key={`h-${i}`}>{body}</h3>);
      i += 1;
      continue;
    }

    // 引用块
    if (line.trimStart().startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trimStart().startsWith('> ')) {
        quoteLines.push((lines[i] ?? '').trimStart().slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote key={`q-${i}`}>
          {quoteLines.map((ql, qi) => (
            <p key={qi}>{renderInline(ql, `q-${i}-${qi}`)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // 无序列表 / 任务清单
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: ReactNode[] = [];
      const startIdx = i;
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i] ?? '')) {
        const rawItem = (lines[i] ?? '').replace(/^\s*[-*+]\s+/, '');
        const checkMatch = rawItem.match(/^\[( |x|X)\]\s+(.*)$/);
        if (checkMatch) {
          const checked = checkMatch[1]?.toLowerCase() === 'x';
          items.push(
            <li key={i} className="list-none -ml-4 flex items-start gap-2">
              <span
                className="mt-0.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded border text-[10px] shrink-0"
                style={{
                  borderColor: checked ? 'var(--done-color)' : 'var(--border-strong)',
                  backgroundColor: checked ? 'var(--done-color)' : 'transparent',
                  color: '#fff',
                }}
              >
                {checked ? '✓' : ''}
              </span>
              <span className={checked ? 'line-through opacity-70' : ''}>
                {renderInline(checkMatch[2] ?? '', `li-${i}`)}
              </span>
            </li>,
          );
        } else {
          items.push(<li key={i}>{renderInline(rawItem, `li-${i}`)}</li>);
        }
        i += 1;
      }
      blocks.push(<ul key={`ul-${startIdx}`}>{items}</ul>);
      continue;
    }

    // 有序列表
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: ReactNode[] = [];
      const startIdx = i;
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? '')) {
        const rawItem = (lines[i] ?? '').replace(/^\s*\d+\.\s+/, '');
        items.push(<li key={i}>{renderInline(rawItem, `oli-${i}`)}</li>);
        i += 1;
      }
      blocks.push(<ol key={`ol-${startIdx}`}>{items}</ol>);
      continue;
    }

    // 普通段落（合并相邻非特殊行）
    const paraLines: string[] = [];
    const startIdx = i;
    while (
      i < lines.length &&
      (lines[i] ?? '').trim() !== '' &&
      !(lines[i] ?? '').trimStart().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i] ?? '') &&
      !(lines[i] ?? '').trimStart().startsWith('> ') &&
      !/^\s*[-*+]\s+/.test(lines[i] ?? '') &&
      !/^\s*\d+\.\s+/.test(lines[i] ?? '')
    ) {
      paraLines.push(lines[i] ?? '');
      i += 1;
    }
    blocks.push(
      <p key={`p-${startIdx}`}>
        {paraLines.map((pl, pi) => (
          <span key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl, `p-${startIdx}-${pi}`)}
          </span>
        ))}
      </p>,
    );
  }

  return <div className="cuedo-markdown">{blocks}</div>;
}
