import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { HANDLE_REGEX } from './constants.ts';

const parser = unified().use(remarkParse).use(remarkGfm);
type Tree = ReturnType<typeof parser.parse>;
type MarkdownNode = Tree | Tree['children'][number];

/** 只处理正文里的成员名，跳过代码、链接、邮箱、转义符和 HTML。 */
export function mentionTokens(text: string) {
  const tokens: { handle: string; start: number; end: number }[] = [];
  for (const match of text.matchAll(/(?<![a-zA-Z0-9_@.+/\\-])@([a-zA-Z0-9_-]+)/g)) {
    const handle = match[1]!.toLowerCase();
    if (!HANDLE_REGEX.test(handle)) continue;
    const start = match.index;
    tokens.push({ handle, start, end: start + match[0].length });
  }
  return tokens;
}

export function extractMentions(markdown: string): string[] {
  if (!markdown.includes('@')) return [];
  const handles = new Set<string>();
  function visit(node: MarkdownNode) {
    if (node.type === 'link' || node.type === 'linkReference' || node.type === 'definition') return;
    if (node.type === 'text') {
      const raw = markdown.slice(node.position?.start.offset, node.position?.end.offset);
      for (const token of mentionTokens(raw)) handles.add(token.handle);
    } else if ('children' in node) {
      for (const child of node.children) visit(child);
    }
  }
  visit(parser.parse(markdown));
  return [...handles];
}

/** 在渲染树中只给普通文本的提及添加样式，不改变 Markdown 原文。 */
export function remarkMentions() {
  return (root: Tree, file: { value: unknown }) => {
    const source = String(file.value);
    function visit(node: MarkdownNode) {
      if (!('children' in node) || node.type === 'link' || node.type === 'linkReference') return;
      const nodes: MarkdownNode[] = node.children;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const child = nodes[i]!;
        if (child.type !== 'text') {
          visit(child);
          continue;
        }
        if (!child.value.includes('@')) continue;
        const raw = source.slice(child.position?.start.offset, child.position?.end.offset);
        const eligible = new Set(mentionTokens(raw).map((t) => t.handle));
        const parts: MarkdownNode[] = [];
        let offset = 0;
        for (const token of mentionTokens(child.value)) {
          if (!eligible.has(token.handle)) continue;
          if (offset < token.start)
            parts.push({ type: 'text', value: child.value.slice(offset, token.start) });
          parts.push({
            type: 'emphasis',
            data: { hName: 'span', hProperties: { className: ['md-mention'] } },
            children: [{ type: 'text', value: child.value.slice(token.start, token.end) }],
          });
          offset = token.end;
        }
        if (offset) {
          if (offset < child.value.length)
            parts.push({ type: 'text', value: child.value.slice(offset) });
          nodes.splice(i, 1, ...parts);
        }
      }
    }
    visit(root);
  };
}

/** 只识别正文里的附件图片与链接，代码示例和纯文本中的路径保持原样。 */
export function bodyAttachments(body: string) {
  const refs: { id: string; from: number; to: number }[] = [];
  if (!body.includes('/api/v1/attachments/')) return refs;
  function visit(node: MarkdownNode) {
    if (node.type === 'image' || node.type === 'link') {
      const id = /^\/api\/v1\/attachments\/([\w-]+)$/.exec(node.url)?.[1];
      const from = node.position?.start.offset;
      const to = node.position?.end.offset;
      if (id && from !== undefined && to !== undefined) {
        refs.push({ id, from, to });
        return;
      }
    }
    if ('children' in node) for (const child of node.children) visit(child);
  }
  visit(parser.parse(body));
  return refs;
}

export function removeBodyAttachment(body: string, id: string) {
  for (const ref of bodyAttachments(body).reverse()) {
    if (ref.id === id) {
      // 独占一段时只移除这个段落的间距，行内引用不合并前后段落。
      const before = body.slice(0, ref.from);
      const after = body.slice(ref.to);
      if ((!before || before.endsWith('\n\n')) && after.startsWith('\n\n')) {
        body = before + after.slice(2);
      } else if (before.endsWith('\n\n') && !after) {
        body = before.slice(0, -2);
      } else {
        body = before + after;
      }
    }
  }
  return body;
}
