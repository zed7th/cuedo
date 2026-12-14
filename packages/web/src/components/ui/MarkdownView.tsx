import { createContext, memo, useContext, useState } from 'react';
import Markdown, { type Components, defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { remarkMentions } from '@cuedo/shared/markdown';
import type { Attachment } from '@cuedo/shared';
import { isLocalPreview } from './bodyFiles';
import { Check, Square, Paperclip, ImageOff } from 'lucide-react';
import { Checkbox } from './checkbox';

type MarkdownProps = {
  content: string;
  disabled?: boolean;
  onChange?: (next: string) => void;
  attachments?: Attachment[];
  onPreview?: (id: string) => void;
};
const Editing = createContext<MarkdownProps | null>(null);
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

function InlineImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const view = useContext(Editing);
  const file = view?.attachments?.find((a) => a.url === src);
  const image = failed ? (
    <span className="body-file">
      <ImageOff size={14} />
      {alt || '图片'} · 加载失败
    </span>
  ) : (
    <img
      src={src}
      alt={alt}
      loading={file || isLocalPreview(src) ? 'eager' : 'lazy'}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
  if (!file || !view?.onPreview) return image;
  return (
    <button
      type="button"
      className="body-image"
      title={file.caption || file.filename}
      aria-label={'预览 ' + file.filename}
      onClick={() => view.onPreview?.(file.id)}
    >
      {image}
    </button>
  );
}

const plugins = [remarkGfm, remarkMentions];
const components: Components = {
  a({ href, children }) {
    const view = useContext(Editing);
    const file = view?.attachments?.find((a) => a.url === href);
    if (file && view?.onPreview)
      return (
        <button
          type="button"
          className="body-file"
          title={file.caption || file.filename}
          onClick={() => view.onPreview?.(file.id)}
        >
          <Paperclip size={14} />
          <span>{children}</span>
        </button>
      );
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
    return <InlineImage key={src} src={src} alt={alt ?? ''} />;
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

export function safeUrl(url: string, key: string) {
  if (key === 'src' && isLocalPreview(url)) return url;
  const clean = defaultUrlTransform(url);
  if (!clean || /[\\\u0000-\u001f]/.test(clean) || clean.startsWith('//')) return '';
  if (key === 'src') return /^(https?:\/\/|\/api\/v1\/attachments\/)/i.test(clean) ? clean : '';
  return /^(https?:\/\/|mailto:|\/|#)/i.test(clean) ? clean : '';
}

export const MarkdownView = memo(function MarkdownView({
  content,
  attachments,
  onPreview,
  emptyText,
  onChange,
  disabled,
}: MarkdownProps & { emptyText?: string }) {
  if (!content.trim())
    return emptyText ? <p className="text-[var(--text-muted)]">{emptyText}</p> : null;
  return (
    <Editing.Provider value={{ content, onChange, disabled, attachments, onPreview }}>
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
