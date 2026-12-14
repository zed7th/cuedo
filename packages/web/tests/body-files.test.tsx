/// <reference types="bun" />
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Attachment } from '@cuedo/shared';
import { bodyAttachments, removeBodyAttachment } from '@cuedo/shared/markdown';
import { bodyWithFiles, insertFileBlock } from '../src/components/ui/bodyFiles';
import { MarkdownView, safeUrl } from '../src/components/ui/MarkdownView';

const image: Attachment = {
  id: 'pic',
  url: '/api/v1/attachments/pic',
  filename: '示例[1].PNG',
  mime_type: 'application/octet-stream',
  caption: null,
  created_at: '2026-12-14T00:00:00.000Z',
  item_id: 'item',
  size_bytes: 120,
  space_id: 'space',
  storage_driver: 'local',
  storage_key: 'pic',
  uploader_id: 'actor',
};
const file = { ...image, id: 'file', url: '/api/v1/attachments/file', filename: '说明.pdf' };

test('旧附件直接显示在说明里，图片可放大，文档可打开，不重复显示已嵌入的文件', () => {
  const source = bodyWithFiles('原文', [image, file]);
  expect(bodyWithFiles(source, [image, file])).toBe(source);
  expect(bodyAttachments(source).map((ref) => ref.id)).toEqual(['pic', 'file']);
  const html = renderToStaticMarkup(
    <MarkdownView content={source} attachments={[image, file]} onPreview={() => {}} />,
  );
  expect(html.match(/<img /g)).toHaveLength(1);
  expect(html).toContain('aria-label="预览 示例[1].PNG"');
  expect(html).toContain('src="/api/v1/attachments/pic"');
  expect(html).toContain('说明.pdf');
  expect(html).not.toContain('添加任务说明');
  expect(safeUrl('blob:https://example.com/arbitrary', 'src')).toBe('');
});

test('光标处插入独立图片，移除只影响对应引用，代码和相似文件名不变', () => {
  const mark = '![测试](' + image.url + ')';
  expect(insertFileBlock('前后', mark, 1, 1)).toBe('\n\n' + mark + '\n\n');
  const unchanged = '`' + mark + '`\n\n[其他](' + image.url + '2)';
  const source = mark + '\n\n[重复](' + image.url + ')\n\n' + unchanged;
  expect(removeBodyAttachment(source, image.id)).toBe(unchanged);
});
