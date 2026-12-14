/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { EditorState } from '@codemirror/state';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { markdownDecorations } from '../src/components/ui/liveMarkdown';

function layout(doc: string, head = doc.length) {
  const state = EditorState.create({
    doc,
    extensions: [markdownLanguage],
    selection: { anchor: head },
  });
  const marks: Record<string, string[]> = {};
  const replaced: string[] = [];
  markdownDecorations(state).between(0, doc.length, (from, to, decoration) => {
    const name = decoration.spec.class;
    const raw = state.doc.sliceString(from, to);
    if (name) (marks[name] ??= []).push(raw);
    else replaced.push(raw);
  });
  expect(state.doc.toString()).toBe(doc);
  return { marks, replaced };
}

describe('Markdown 实时排版', () => {
  test('语法闭合后立即排版，光标移入标记可继续修改', () => {
    expect(layout('**内容*').marks['md-strong']).toBeUndefined();
    const { marks, replaced } = layout('**内容**');
    expect(marks['md-strong']).toEqual(['内容']);
    expect(replaced).toEqual(['**', '**']);
    expect(layout('**内容**', 1).replaced).toEqual(['**']);
    const rich = layout('## 标题\n*斜体* ~~作废~~ `代码`\n> 引用\n\n- [ ] 待办\n- [x] 完成');
    for (const cls of ['md-h2', 'md-em', 'md-del', 'md-code', 'md-quote'])
      expect(rich.marks[cls]).toBeDefined();
    expect(rich.replaced).toContain('[ ]');
    expect(rich.replaced).toContain('[x]');
  });

  test('代码不解析内部语法，提及与链接遵循正文规则', () => {
    const { marks } = layout(
      '@lin [设计](https://example.com) [无效](javascript:alert)\n\n```\n**原文** @other\n```',
    );
    expect(marks['md-mention']).toEqual(['@lin']);
    expect(marks['md-link']).toEqual(['设计']);
    expect(marks['md-strong']).toBeUndefined();
    expect(marks['md-pre']).toHaveLength(3);
  });

  test('光标离开表格和独立图片时渲染，回到内部后保留可编辑原文', () => {
    for (const source of [
      '|任务|状态|\n|---|---|\n|文档|完成|',
      '![示例](/api/v1/attachments/123)',
    ]) {
      expect(layout(source).replaced).toContain(source);
      expect(layout(source, 1).replaced).not.toContain(source);
    }
  });
});
