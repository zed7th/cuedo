import { history, historyKeymap, standardKeymap } from '@codemirror/commands';
import {
  deleteMarkupBackward,
  insertNewlineContinueMarkupCommand,
  markdownLanguage,
} from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { Compartment, EditorState, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder, WidgetType } from '@codemirror/view';
import { mentionTokens } from '@cuedo/shared/markdown';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { isLocalPreview } from './bodyFiles';
import { MarkdownView, safeUrl } from './MarkdownView';

class Marker extends WidgetType {
  constructor(readonly kind: 'bullet' | 'rule' | 'checked' | 'unchecked') {
    super();
  }
  eq(other: Marker) {
    return this.kind === other.kind;
  }
  toDOM(view: EditorView) {
    if (this.kind === 'bullet' || this.kind === 'rule') {
      const span = document.createElement('span');
      span.className = 'md-' + this.kind;
      span.textContent = this.kind === 'bullet' ? '•' : '';
      return span;
    }
    const button = document.createElement('button');
    const checked = this.kind === 'checked';
    button.type = 'button';
    button.className = 'md-task-mark';
    button.setAttribute('aria-pressed', String(checked));
    button.setAttribute('aria-label', checked ? '取消勾选清单项' : '勾选清单项');
    button.textContent = checked ? '✓' : '';
    button.onmousedown = (event) => event.preventDefault();
    button.onclick = () => {
      if (view.state.readOnly) return;
      const from = view.posAtDOM(button) + 1;
      view.dispatch({ changes: { from, to: from + 1, insert: checked ? ' ' : 'x' } });
      view.focus();
    };
    return button;
  }
}

/** 表格与图片沿用详情的安全渲染器，点击即可修改对应的 Markdown。 */
class RenderedBlock extends WidgetType {
  private static roots = new WeakMap<HTMLElement, Root>();
  constructor(readonly source: string) {
    super();
  }
  eq(other: RenderedBlock) {
    return this.source === other.source;
  }
  toDOM(view: EditorView) {
    const host = document.createElement('div');
    host.className = 'md-rendered';
    host.title = '点击修改 Markdown';
    const root = createRoot(host);
    RenderedBlock.roots.set(host, root);
    root.render(createElement(MarkdownView, { content: this.source }));
    host.onclick = (event) => {
      if (view.state.readOnly || (event.target instanceof Element && event.target.closest('a')))
        return;
      const anchor = view.posAtDOM(host) + 1;
      view.dispatch({ selection: { anchor } });
      view.focus();
    };
    return host;
  }
  destroy(dom: HTMLElement) {
    const root = RenderedBlock.roots.get(dom);
    queueMicrotask(() => root?.unmount());
  }
}

const inline = {
  StrongEmphasis: 'strong',
  Emphasis: 'em',
  Strikethrough: 'del',
  InlineCode: 'code',
} as const;

function canMention(state: EditorState, position: number) {
  let node = syntaxTree(state).resolveInner(position, 1);
  while (node.parent) {
    if (
      ['InlineCode', 'FencedCode', 'CodeBlock', 'Link', 'Image', 'Table', 'URL'].includes(node.name)
    )
      return false;
    node = node.parent;
  }
  return true;
}

/** 排版只作用于视图，光标进入标记内部时露出原文，便于修改语法。 */
export function markdownDecorations(state: EditorState) {
  const { doc } = state;
  const { head } = state.selection.main;
  const ranges: Range<Decoration>[] = [];
  const mark = (from: number, to: number, cls: string, title?: string) => {
    if (from < to)
      ranges.push(
        Decoration.mark({
          class: 'md-' + cls,
          attributes: title ? { title } : undefined,
        }).range(from, to),
      );
  };
  const replace = (from: number, to: number, widget?: WidgetType) => {
    if (from >= to || (from < head && head < to)) return;
    ranges.push(Decoration.replace({ widget }).range(from, to));
  };
  const line = (pos: number, cls: string) => {
    ranges.push(Decoration.line({ class: 'md-' + cls }).range(doc.lineAt(pos).from));
  };
  const tree = syntaxTree(state);
  tree.iterate({
    enter(ref) {
      const { name, from, to, node } = ref;
      const standaloneImage =
        name === 'Image' && doc.lineAt(from).from === from && doc.lineAt(to).to === to;
      if ((standaloneImage || name === 'Table') && (head <= from || head >= to)) {
        const widget = new RenderedBlock(doc.sliceString(from, to));
        ranges.push(Decoration.replace({ widget, block: true }).range(from, to));
        return false;
      }
      if (name.startsWith('ATXHeading') || name.startsWith('SetextHeading')) {
        line(from, 'h' + name.at(-1));
      } else if (name === 'HeaderMark' || name === 'QuoteMark') {
        if (name === 'QuoteMark') line(from, 'quote');
        const space = doc.sliceString(to, to + 1) === ' ';
        if (space || to < doc.lineAt(to).to || node.prevSibling) replace(from, to + Number(space));
      } else if (name === 'ListMark') {
        if (node.nextSibling?.name === 'Task') replace(from, node.nextSibling.from);
        else if (node.parent?.parent?.name === 'BulletList')
          replace(from, to, new Marker('bullet'));
      } else if (name === 'TaskMarker') {
        replace(
          from,
          to,
          new Marker(doc.sliceString(from + 1, from + 2) === ' ' ? 'unchecked' : 'checked'),
        );
      } else if (name === 'HorizontalRule') {
        replace(from, to, new Marker('rule'));
      } else if (name in inline) {
        const start = node.firstChild,
          end = node.lastChild;
        if (!start || !end || start.to >= end.from) return;
        replace(from, start.to);
        mark(start.to, end.from, inline[name as keyof typeof inline]);
        replace(end.from, to);
      } else if (name === 'Link') {
        const url = node.getChild('URL');
        const [open, close] = node.getChildren('LinkMark');
        if (!url || !open || !close || close.from <= open.to) return;
        const target = doc.sliceString(url.from, url.to);
        const local = isLocalPreview(target);
        const href = safeUrl(target, 'href');
        if ((!local && !href) || href === 'https://' || (head > close.from && head < to)) return;
        replace(from, open.to);
        mark(open.to, close.from, 'link', href);
        replace(close.from, to);
      } else if (name === 'FencedCode' || name === 'CodeBlock') {
        const last = doc.lineAt(to).number;
        for (let i = doc.lineAt(from).number; i <= last; i++) line(doc.line(i).from, 'pre');
        for (const fence of node.getChildren('CodeMark')) replace(fence.from, fence.to);
        return false;
      } else if (name === 'TableHeader') {
        line(from, 'table-head');
      } else if (name === 'TableDelimiter') {
        mark(from, to, 'delimiter');
      }
    },
  });
  for (const token of mentionTokens(doc.toString())) {
    if (canMention(state, token.start)) mark(token.start, token.end, 'mention');
  }
  return Decoration.set(ranges, true);
}

const liveFormatting = StateField.define({
  create: markdownDecorations,
  update(value, tr) {
    if (
      !tr.docChanged &&
      tr.startState.selection.main.head === tr.state.selection.main.head &&
      syntaxTree(tr.startState) === syntaxTree(tr.state)
    )
      return value;
    return markdownDecorations(tr.state);
  },
  provide: (field) => EditorView.decorations.from(field),
});

interface Options {
  value: string;
  label: string;
  placeholder?: string;
  maxLength?: number;
  required?: boolean;
  disabled?: boolean;
  onChange: (text: string) => void;
  onCursor: (text: string, pos: number) => void;
  onBlur: () => void;
}

const access = new Compartment();
function editable(disabled: boolean) {
  return [EditorState.readOnly.of(disabled), EditorView.editable.of(!disabled)];
}

/** 外部清空、切换任务时重新建状态，避免撤销恢复上一条任务的内容。 */
export function mountMarkdown(parent: HTMLElement, options: Options) {
  function makeState(doc: string, disabled = false) {
    return EditorState.create({
      doc,
      extensions: [
        markdownLanguage,
        liveFormatting,
        history(),
        access.of(editable(disabled)),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          'aria-label': options.label,
          'aria-multiline': 'true',
          'aria-required': String(!!options.required),
          'aria-autocomplete': 'list',
          spellcheck: 'false',
        }),
        options.placeholder ? placeholder(options.placeholder) : [],
        EditorState.transactionFilter.of((tr) =>
          options.maxLength &&
          tr.newDoc.length > options.maxLength &&
          tr.newDoc.length > tr.startState.doc.length
            ? []
            : tr,
        ),
        EditorView.domEventHandlers({
          // 文件继续交给上层附件组件处理，避免编辑器把文件内容当作文本插入。
          drop: (event) => Boolean(event.dataTransfer?.files.length),
          paste: (event) => Boolean(event.clipboardData?.files.length),
          click: (event) => {
            if (!(event.metaKey || event.ctrlKey) || !(event.target instanceof Element))
              return false;
            const link = event.target.closest<HTMLElement>('.md-link');
            if (!link?.title || !safeUrl(link.title, 'href')) return false;
            window.open(link.title, '_blank', 'noopener,noreferrer');
            return true;
          },
          blur: () => options.onBlur(),
        }),
        keymap.of([
          {
            key: 'Enter',
            run(view) {
              const { main } = view.state.selection;
              const current = view.state.doc.lineAt(main.head);
              if (
                !main.empty ||
                !/^>\s*$/.test(current.text) ||
                !syntaxTree(view.state).resolveInner(current.from, 1).type.is('QuoteMark')
              )
                return false;
              view.dispatch({
                changes: { from: current.from, to: current.to, insert: '\n' },
                userEvent: 'input',
              });
              return true;
            },
          },
          { key: 'Enter', run: insertNewlineContinueMarkupCommand({ nonTightLists: false }) },
          { key: 'Backspace', run: deleteMarkupBackward },
          ...standardKeymap,
          ...historyKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged && !update.selectionSet) return;
          const text = update.state.doc.toString();
          if (update.docChanged) options.onChange(text);
          const range = update.state.selection.main;
          if (
            range.empty &&
            update.view.hasFocus &&
            canMention(update.state, Math.max(0, range.head - 1))
          )
            options.onCursor(text, range.head);
          else options.onBlur();
        }),
        EditorView.theme({
          '&': { fontSize: 'inherit', color: 'inherit' },
          '&.cm-focused': { outline: 'none' },
          '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.6', maxHeight: '42vh' },
          '.cm-content': {
            minHeight: 'var(--md-height)',
            padding: '0',
            caretColor: 'var(--text-primary)',
          },
          '.cm-line': { padding: '0' },
          '.cm-placeholder': { color: 'var(--text-muted)' },
        }),
      ],
    });
  }
  const view = new EditorView({ state: makeState(options.value, options.disabled), parent });
  return {
    view,
    sync(value: string, disabled = false) {
      if (value !== view.state.doc.toString()) view.setState(makeState(value, disabled));
      else if (view.state.readOnly !== disabled)
        view.dispatch({ effects: access.reconfigure(editable(disabled)) });
    },
    insert(from: number, to: number, insert: string, anchor: number, head = anchor) {
      if (view.state.readOnly) return;
      view.focus();
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor, head },
        scrollIntoView: true,
      });
    },
  };
}
