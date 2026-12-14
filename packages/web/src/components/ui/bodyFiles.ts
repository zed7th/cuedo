import { useCallback, useEffect, useRef } from 'react';
import type { Attachment } from '@cuedo/shared';
import { bodyAttachments } from '@cuedo/shared/markdown';
import { ApiClientError, type api } from '@/lib/api';
import type { MarkdownEditorHandle } from './MarkdownEditor';

export function imageFile(name: string, mime: string) {
  return (
    /^image\//i.test(mime) ||
    ((!mime || mime === 'application/octet-stream') &&
      /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(name))
  );
}

function fileMarkdown(name: string, type: string, url: string) {
  const label = name.replace(/[\r\n]/g, ' ').replace(/[\\[\]*_`<>]/g, '\\$&');
  return (imageFile(name, type) ? '!' : '') + '[' + label + '](' + url + ')';
}

/** 旧任务及外部客户端可能只关联了附件 ID。显示时补到说明末尾，读取本身不写库。 */
export function bodyWithFiles(body: string, files: Attachment[]) {
  if (!files.length) return body;
  const linked = new Set(bodyAttachments(body).map((ref) => ref.id));
  const extra = files.filter((file) => !linked.has(file.id));
  return [body, ...extra.map((file) => fileMarkdown(file.filename, file.mime_type, file.url))]
    .filter(Boolean)
    .join('\n\n');
}

export function insertFileBlock(body: string, block: string, from: number, to: number) {
  const before = body.slice(0, from);
  const after = body.slice(to);
  const prefix = before && !before.endsWith('\n') ? '\n\n' : '';
  const suffix = after.startsWith('\n') ? '\n' : '\n\n';
  return prefix + block + suffix;
}

// 仅允许编辑器本次为本地文件分配的地址，其他 blob 地址仍由 Markdown 过滤。
const previews = new Set<string>();
export const isLocalPreview = (url: string) => previews.has(url);

type FileClient = Pick<typeof api, 'uploadAttachment' | 'deleteAttachment'>;

/** 编辑期间使用本地预览，提交时只上传仍在正文里的文件。 */
export function useBodyFiles() {
  const editor = useRef<MarkdownEditorHandle>(null);
  const drafts = useRef(new Map<string, File>());
  const clear = useCallback(() => {
    for (const url of drafts.current.keys()) {
      URL.revokeObjectURL(url);
      previews.delete(url);
    }
    drafts.current.clear();
  }, []);
  useEffect(() => clear, [clear]);

  function insert(files: FileList, body: string, setBody: (text: string) => void) {
    if (!files.length) return;
    const block = Array.from(files, (file) => {
      const url = URL.createObjectURL(file);
      drafts.current.set(url, file);
      previews.add(url);
      return fileMarkdown(file.name, file.type, url);
    }).join('\n\n');
    if (!editor.current?.insertBlock(block))
      setBody(body + insertFileBlock(body, block, body.length, body.length));
  }

  async function submit<T>(
    client: FileClient,
    space: string,
    text: string,
    save: (body: string, ids: string[]) => Promise<T>,
  ) {
    let body = text;
    const ids: string[] = [];
    let submitted = false;
    try {
      for (const [url, file] of [...drafts.current]) {
        if (!body.includes(url)) continue;
        const uploaded = await client.uploadAttachment(space, file);
        ids.push(uploaded.id);
        body = body.replaceAll(url, uploaded.url);
      }
      submitted = true;
      const result = await save(body, ids);
      clear();
      return result;
    } catch (error) {
      // 提交后网络中断时结果未知，避免误删已关联的文件。
      if (
        !submitted ||
        (error instanceof ApiClientError && error.status >= 400 && error.status < 500)
      ) {
        await Promise.allSettled(ids.map((id) => client.deleteAttachment(id)));
      }
      throw error;
    }
  }
  return { editor, clear, insert, submit };
}
