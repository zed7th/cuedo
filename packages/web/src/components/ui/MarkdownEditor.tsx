import { useEffect, useId, useRef, useState, type ComponentProps } from 'react';
import { AtSign, Bold, Code, Eye, Italic, Link2, ListChecks, Pencil } from 'lucide-react';
import type { SpaceMember } from '@cuedo/shared';
import { Button } from './button';
import { Textarea } from './textarea';
import { MarkdownView } from './MarkdownView';
import { cn } from '@/lib/utils';

type Props = Omit<ComponentProps<'textarea'>, 'value' | 'onChange' | 'children'> & {
  value: string;
  onChange: (value: string) => void;
  members: SpaceMember[];
  compact?: boolean;
  onSave?: () => void;
};

const actions = [
  [Bold, '加粗', '**', '**'],
  [Italic, '斜体', '*', '*'],
  [Code, '行内代码', '`', '`'],
  [ListChecks, '任务清单', '- [ ] ', ''],
  [Link2, '插入链接', '[', '](https://)'],
  [AtSign, '提及成员', '@', ''],
] as const;

export function mentionAt(text: string, at: number) {
  const match = /(?:^|[^a-zA-Z0-9_@.+/\\-])@([a-zA-Z0-9_\u3400-\u9fff-]{0,32})$/.exec(
    text.slice(0, at),
  );
  if (!match) return null;
  const query = match[1]!;
  return { query: query.toLowerCase(), from: at - query.length - 1, to: at };
}

/** 原文始终是 Markdown，预览和详情走同一渲染器。 */
export function MarkdownEditor({
  value,
  onChange,
  members,
  compact,
  onSave,
  onKeyDown,
  className,
  disabled,
  ...props
}: Props) {
  const [preview, setPreview] = useState(false);
  const [mention, setMention] = useState<ReturnType<typeof mentionAt>>(null);
  const [index, setIndex] = useState(0);
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const candidates = mention
    ? members
        .map((m) => m.actor)
        .filter(
          (actor) =>
            actor.kind === 'human' &&
            (actor.name.toLowerCase().includes(mention.query) ||
              actor.handle.toLowerCase().includes(mention.query)),
        )
        .slice(0, 9)
    : [];
  useEffect(() => {
    if (candidates.length)
      document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' });
  }, [index, candidates.length, id]);
  function track(raw: string, pos: number) {
    setMention(mentionAt(raw, pos));
    setIndex(0);
  }
  function change(raw: string, start: number, end = start) {
    if (props.maxLength && raw.length > props.maxLength) return;
    onChange(raw);
    requestAnimationFrame(() => {
      const field = ref.current;
      if (!field) return;
      field.focus();
      field.setSelectionRange(start, end);
    });
  }
  function apply(handle: string) {
    if (!mention) return;
    const insert = '@' + handle + ' ';
    change(
      value.slice(0, mention.from) + insert + value.slice(mention.to),
      mention.from + insert.length,
    );
    setMention(null);
  }
  function wrap(left: string, right: string) {
    const field = ref.current;
    if (!field || disabled) return;
    const { selectionStart: a, selectionEnd: b } = field;
    if (left === '@' && a && /[\w.+/@-]/.test(value[a - 1]!)) left = ' @';
    if (left === '- [ ] ' && a && value[a - 1] !== '\n') left = '\n' + left;
    const next = value.slice(0, a) + left + value.slice(a, b) + right + value.slice(b);
    change(next, a + left.length, b + left.length);
    if (left.endsWith('@')) track(next, a + left.length);
  }
  return (
    <div className={cn('md-editor', compact && 'md-compact')}>
      {preview ? (
        <div className="md-preview">
          <MarkdownView content={value} emptyText="还没有内容" />
        </div>
      ) : (
        <Textarea
          {...props}
          disabled={disabled}
          ref={ref}
          value={value}
          className={cn('md-input', className)}
          aria-autocomplete="list"
          aria-controls={candidates.length ? id : undefined}
          aria-activedescendant={candidates[index] ? id + '-' + index : undefined}
          onChange={(e) => {
            onChange(e.currentTarget.value);
            track(e.currentTarget.value, e.currentTarget.selectionStart);
          }}
          onClick={(e) => track(value, e.currentTarget.selectionStart)}
          onBlur={(e) => {
            setMention(null);
            props.onBlur?.(e);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (candidates.length) {
              if (
                e.key === 'Escape' ||
                e.key === 'ArrowDown' ||
                e.key === 'ArrowUp' ||
                e.key === 'Enter' ||
                e.key === 'Tab'
              ) {
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Escape') setMention(null);
                else if (e.key === 'Enter' || e.key === 'Tab')
                  apply(candidates[index]?.handle ?? candidates[0]!.handle);
                else
                  setIndex(
                    (i) =>
                      (i + (e.key === 'ArrowDown' ? 1 : -1) + candidates.length) % candidates.length,
                  );
                return;
              }
              if (['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(e.key)) setMention(null);
            }
            if (e.ctrlKey || e.metaKey) {
              if (e.key === 'Enter' && onSave) {
                e.preventDefault();
                onSave();
                return;
              }
              const shortcuts = { b: '**', i: '*', k: '[' };
              const action = shortcuts[e.key.toLowerCase() as keyof typeof shortcuts];
              if (action) {
                e.preventDefault();
                wrap(action, action === '[' ? '](https://)' : action);
                return;
              }
            }
            onKeyDown?.(e);
          }}
        />
      )}
      {candidates.length > 0 && (
        <div role="listbox" id={id} aria-label="提及空间成员" className="mention-menu">
          {candidates.map((actor, i) => (
            <button
              type="button"
              tabIndex={-1}
              role="option"
              id={id + '-' + i}
              key={actor.id}
              aria-selected={i === index}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(actor.handle)}
              onPointerMove={() => setIndex(i)}
            >
              {actor.name}
              <span>@{actor.handle}</span>
            </button>
          ))}
        </div>
      )}
      <div className="md-tools" role="group" aria-label="Markdown 编辑工具">
        {!preview &&
          actions.map(([Icon, label, left, right]) => (
            <Button
              key={label}
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={label}
              title={label}
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => wrap(left, right)}
            >
              <Icon size={14} />
            </Button>
          ))}
        <Button
          size="xs"
          variant="ghost"
          className="ml-auto"
          aria-pressed={preview}
          onClick={() => {
            setPreview(!preview);
            setMention(null);
            if (preview) requestAnimationFrame(() => ref.current?.focus());
          }}
        >
          {preview ? <Pencil size={13} /> : <Eye size={13} />}
          {preview ? '继续编辑' : '预览'}
        </Button>
      </div>
    </div>
  );
}
