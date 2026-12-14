import { useImperativeHandle, type Ref, useEffect, useId, useRef, useState } from 'react';
import { AtSign, Bold, Code, Italic, Link2, ListChecks } from 'lucide-react';
import type { SpaceMember } from '@cuedo/shared';
import { Button } from './button';
import { Textarea } from './textarea';
import type { mountMarkdown } from './liveMarkdown';
import { cn } from '@/lib/utils';
import { insertFileBlock } from './bodyFiles';

export type MarkdownEditorHandle = { insertBlock: (block: string) => boolean };

type Props = {
  ref?: Ref<MarkdownEditorHandle>;
  'aria-label'?: string;
  autoFocus?: boolean;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
  required?: boolean;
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

/** 输入、格式化、提及和保存共用同一份 Markdown 文本。 */
export function MarkdownEditor(props: Props) {
  const { members, disabled, value, compact, onSave } = props;
  const [mention, setMention] = useState<ReturnType<typeof mentionAt>>(null);
  const [index, setIndex] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<ReturnType<typeof mountMarkdown> | null>(null);
  useImperativeHandle(
    props.ref,
    () => ({
      insertBlock(block) {
        const field = editor.current;
        if (!field || field.view.state.readOnly) return false;
        const { from, to } = field.view.state.selection.main;
        const text = insertFileBlock(field.view.state.doc.toString(), block, from, to);
        field.insert(from, to, text, from + text.length);
        return true;
      },
    }),
    [],
  );
  const current = useRef(props);
  current.current = props;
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
  function apply(handle: string) {
    if (!mention) return;
    const insert = '@' + handle + ' ';
    editor.current?.insert(mention.from, mention.to, insert, mention.from + insert.length);
    setMention(null);
  }

  function wrap(left: string, right: string) {
    const field = editor.current;
    if (!field || disabled) return;
    const { from, to } = field.view.state.selection.main;
    if (left === '@' && from && /[\w.+/@-]/.test(value[from - 1]!)) left = ' @';
    if (left === '- [ ] ' && from && value[from - 1] !== '\n') left = '\n' + left;
    const selected = value.slice(from, to);
    const start = from + left.length;
    if (left === '[' && selected) {
      const url = start + selected.length + 2;
      field.insert(from, to, left + selected + right, url, url + 8);
    } else {
      field.insert(from, to, left + selected + right, start, to + left.length);
    }
  }

  function handleKey(e: KeyboardEvent) {
    if (candidates.length) {
      if (e.key === 'Escape') setMention(null);
      else if (e.key === 'Enter' || e.key === 'Tab')
        apply(candidates[index]?.handle ?? candidates[0]!.handle);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
        setIndex(
          (i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + candidates.length) % candidates.length,
        );
      else return false;
      return true;
    }
    if (!e.ctrlKey && !e.metaKey) return false;
    if (e.key === 'Enter' && onSave) {
      onSave();
      return true;
    }
    const action = { b: '**', i: '*', k: '[' }[e.key.toLowerCase()];
    if (!action) return false;
    wrap(action, action === '[' ? '](https://)' : action);
    return true;
  }

  useEffect(() => {
    let active = true;
    void import('./liveMarkdown')
      .then(({ mountMarkdown }) => {
        if (!active || !host.current) return;
        const initial = current.current;
        const field = mountMarkdown(host.current, {
          ...initial,
          label: initial['aria-label'] ?? 'Markdown 内容',
          onChange: (text) => current.current.onChange(text),
          onCursor: (text, pos) => {
            setMention(mentionAt(text, pos));
            setIndex(0);
          },
          onBlur: () => setMention(null),
        });
        editor.current = field;
        if (initial.autoFocus) {
          field.view.dispatch({ selection: { anchor: field.view.state.doc.length } });
          field.view.focus();
        }
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
      editor.current?.view.destroy();
      editor.current = null;
    };
  }, []);
  useEffect(() => {
    editor.current?.sync(value, disabled);
  }, [value, disabled]);
  useEffect(() => {
    const input = editor.current?.view.contentDOM;
    if (!input) return;
    if (candidates[index]) {
      input.setAttribute('aria-controls', id);
      input.setAttribute('aria-activedescendant', id + '-' + index);
      document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-controls');
      input.removeAttribute('aria-activedescendant');
    }
  }, [index, candidates.length, id]);

  if (loadFailed) {
    return (
      <div className="flex-1">
        <p role="alert" className="text-xs text-[var(--text-muted)]">
          实时排版加载失败，仍可编辑 Markdown 原文。
        </p>
        <Textarea
          value={value}
          aria-label={props['aria-label']}
          disabled={disabled}
          required={props.required}
          autoFocus={props.autoFocus}
          placeholder={props.placeholder}
          maxLength={props.maxLength}
          onChange={(event) => props.onChange(event.target.value)}
          onKeyDown={(event) => {
            if (
              (event.ctrlKey || event.metaKey) &&
              event.key === 'Enter' &&
              !event.nativeEvent.isComposing
            )
              onSave?.();
          }}
        />
      </div>
    );
  }

  return (
    <div className={cn('md-editor', compact && 'md-compact')}>
      <div
        className="md-input"
        ref={host}
        onKeyDownCapture={(event) => {
          if (disabled || event.nativeEvent.isComposing || editor.current?.view.composing) return;
          if (handleKey(event.nativeEvent)) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      />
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
        {actions.map(([Icon, label, left, right]) => (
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
      </div>
    </div>
  );
}
