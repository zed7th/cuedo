import { createContext, memo, useContext } from 'react';
import Markdown, { type Components, defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { remarkMentions } from '@cuedo/shared/markdown';
import { Check, Square } from 'lucide-react';
import { Checkbox } from './checkbox';

type Checklist = { content: string; disabled?: boolean; onChange?: (next: string) => void };
const Editing = createContext<Checklist | null>(null);
const ListOffset = createContext<number | undefined>(undefined);

/** 只改语法树中这一项开头的标记。重复文案、代码块与原文换行均保持不变。 */
export function toggleMarkdownTask(text: string, offset: number) {
  const match = /^((?:[-+*]|\d+[.)])[ \t]+\[)([ xX])\]/.exec(text.slice(offset));
  if (!match) return text;
  const mark = offset + match[1]!.length;
  return text.slice(0, mark) + (match[2] === ' ' ? 'x' : ' ') + text.slice(mark + 1);
}

function TaskMark({ checked }: { checked?: boolean }) {
  const editor = useContext(Editing);
  const offset = useContext(ListOffset);
  if (editor?.onChange && offset !== undefined) {
    return (
      <Checkbox
        className="md-check size-3.5"
        checked={!!checked}
        disabled={editor.disabled}
        aria-label={checked ? '取消勾选清单项' : '勾选清单项'}
        onClick={(e) => e.stopPropagation()}
        onCheckedChange={() => editor.onChange?.(toggleMarkdownTask(editor.content, offset))}
      />
    );
  }
  return (
    <span role="img" aria-label={checked ? '已勾选' : '未勾选'} className="md-check">
      {checked ? <Check size={14} /> : <Square size={13} />}
    </span>
  );
}

const plugins = [remarkGfm, remarkMentions];
const components: Components = {
  a({ href, children }) {
    return href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
        {children}
      </a>
    ) : (
      <>{children}</>
    );
  },
  img({ src, alt }) {
    if (!src || typeof src !== 'string') return <span>{alt}</span>;
    return <img src={src} alt={alt ?? ''} loading="lazy" referrerPolicy="no-referrer" />;
  },
  li({ node, children, className }) {
    return (
      <li className={className}>
        <ListOffset.Provider value={node?.position?.start.offset}>{children}</ListOffset.Provider>
      </li>
    );
  },
  input({ checked }) {
    return <TaskMark checked={checked} />;
  },
  table({ children }) {
    return (
      <div className="md-table">
        <table>{children}</table>
      </div>
    );
  },
};

function safeUrl(url: string, key: string) {
  const clean = defaultUrlTransform(url);
  if (!clean || /[\\\u0000-\u001f]/.test(clean) || clean.startsWith('//')) return '';
  if (key === 'src') return /^(https?:\/\/|\/api\/v1\/attachments\/)/i.test(clean) ? clean : '';
  return /^(https?:\/\/|mailto:|\/|#)/i.test(clean) ? clean : '';
}

export const MarkdownView = memo(function MarkdownView({
  content,
  emptyText,
  onChange,
  disabled,
}: Checklist & { emptyText?: string }) {
  if (!content.trim())
    return emptyText ? <p className="text-[var(--text-muted)]">{emptyText}</p> : null;
  return (
    <Editing.Provider value={{ content, onChange, disabled }}>
      <div className="cuedo-markdown">
        <Markdown remarkPlugins={plugins} components={components} urlTransform={safeUrl} skipHtml>
          {content}
        </Markdown>
      </div>
    </Editing.Provider>
  );
});

/** 列表和卡片只显示内联格式，避免在按钮内嵌入链接或块级元素。 */
export const MarkdownInline = memo(function MarkdownInline({ content }: { content: string }) {
  if (!/[*_@~`[\]#>]/.test(content)) return <>{content}</>;
  return (
    <Markdown
      remarkPlugins={plugins}
      skipHtml
      allowedElements={['span', 'em', 'strong', 'del', 'code']}
      unwrapDisallowed
    >
      {content}
    </Markdown>
  );
});
