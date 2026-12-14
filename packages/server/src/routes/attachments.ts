import { removeBodyAttachment } from '@cuedo/shared/markdown';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { ulid } from 'ulid';
import type { AppContext } from '../context.ts';
import { attachments, items } from '../db/schema.ts';
import { Errors } from '../errors.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  resolveSpaceOrThrow,
  type AppEnv,
} from '../middleware/auth.ts';
import {
  buildStorageKey,
  parseByteRange,
  sanitizeFilename,
} from '../services/blob-store.ts';
import {
  parseItemSnapshot,
  toAttachmentDto,
} from '../services/item-service.ts';

/** 注册附件上传、权限受控流式下载（支持 Range 206 / S3 302 预签名）与删除路由 */
export function createAttachmentRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  /** POST /api/v1/spaces/:spaceId/attachments：上传附件并可选直接绑定至任务 */
  app.post('/spaces/:spaceId/attachments', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);

    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch {
      throw Errors.validation('请求必须为 multipart/form-data');
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof Blob)) {
      throw Errors.validation('缺少上传文件字段 file');
    }

    const maxBytes = ctx.settings.getMaxUploadBytes();
    if (fileEntry.size > maxBytes) {
      throw Errors.payloadTooLarge(
        `单文件大小不能超过 ${Math.round(maxBytes / (1024 * 1024))}MB`,
      );
    }

    const rawFilename =
      fileEntry instanceof File && fileEntry.name ? fileEntry.name : 'upload.bin';
    const safeDisplayName = sanitizeFilename(rawFilename);
    const mimeType =
      fileEntry.type && fileEntry.type.trim().length > 0
        ? fileEntry.type.trim().slice(0, 128)
        : 'application/octet-stream';

    const captionEntry = formData.get('caption');
    const caption =
      typeof captionEntry === 'string' && captionEntry.trim().length > 0
        ? captionEntry.trim().slice(0, 1000)
        : null;

    // 可选直接关联到某条同空间任务
    const itemSeqEntry = formData.get('item_seq');
    let targetItem: typeof items.$inferSelect | null = null;
    if (typeof itemSeqEntry === 'string' && itemSeqEntry.trim().length > 0) {
      const parsedSeq = Number.parseInt(itemSeqEntry.trim(), 10);
      if (!Number.isInteger(parsedSeq) || parsedSeq <= 0) {
        throw Errors.validation('item_seq 必须为正整数');
      }
      targetItem = ctx.itemService.getRawItemBySeq(space.id, parsedSeq);
    }

    const id = ulid();
    const now = new Date();
    const store = ctx.blobStore.getActiveStore();
    const storageKey = buildStorageKey(space.id, id, safeDisplayName, now);

    // 落盘至 BlobStore（local 或 s3）
    await store.put(storageKey, fileEntry, mimeType);

    ctx.db
      .insert(attachments)
      .values({
        id,
        spaceId: space.id,
        itemId: targetItem?.id ?? null,
        uploaderId: auth.actor.id,
        filename: safeDisplayName,
        mimeType,
        sizeBytes: fileEntry.size,
        storageDriver: store.driver,
        storageKey,
        caption,
        createdAt: now.toISOString(),
      })
      .run();

    // 若指定了目标任务，同步把附件 ID 写入其活快照
    if (targetItem) {
      ctx.itemService.updateItem(
        space,
        targetItem.seq,
        auth.actor.id,
        {
          add_attachment_ids: [id],
          source: 'ui',
        },
        'ui',
      );
    }

    const row = ctx.db
      .select()
      .from(attachments)
      .where(eq(attachments.id, id))
      .get()!;
    return c.json({ attachment: toAttachmentDto(row) }, 201);
  });

  /** GET /api/v1/attachments/:id：严格校验空间权限，local 支持 Range 206 + ETag，s3 返回 302 预签名 */
  app.get('/attachments/:id', requireAuth, async (c) => {
    const auth = getAuth(c);
    const id = c.req.param('id');

    const row = ctx.db
      .select()
      .from(attachments)
      .where(eq(attachments.id, id))
      .get();
    if (!row) {
      throw Errors.notFound('附件不存在');
    }

    // 强制校验空间隔离白名单
    if (!auth.effectiveSpaceIds.has(row.spaceId)) {
      throw Errors.forbiddenSpace('无权访问该附件所属空间');
    }

    const store = ctx.blobStore.getStoreByDriver(row.storageDriver);

    // S3 驱动：鉴权通过后 302 重定向至 300 秒有效预签名地址
    if (row.storageDriver === 's3' && store.presignGet) {
      const presignedUrl = await store.presignGet(row.storageKey, 300);
      return new Response(null, {
        status: 302,
        headers: {
          Location: presignedUrl,
          'Cache-Control': 'private, no-store',
        },
      });
    }

    // Local 驱动：支持 HTTP Range 206 流式播放与 ETag 条件缓存
    const rangeHeader = c.req.header('range');
    const encodedFilename = encodeURIComponent(row.filename);
    const contentDisposition = `inline; filename*=UTF-8''${encodedFilename}`;

    if (rangeHeader) {
      // 先探测文件总大小与 ETag
      const probe = await store.get(row.storageKey, { start: 0, end: 0 });
      if (!probe) {
        throw Errors.notFound('附件底层文件已丢失');
      }
      void probe.stream.cancel().catch(() => {});

      const parsedRange = parseByteRange(rangeHeader, probe.size);
      if (parsedRange === 'invalid') {
        return new Response(null, {
          status: 416,
          headers: {
            'Content-Range': `bytes */${probe.size}`,
            'Accept-Ranges': 'bytes',
          },
        });
      }

      if (parsedRange) {
        const sliced = await store.get(row.storageKey, parsedRange);
        if (!sliced) {
          throw Errors.notFound('附件底层文件已丢失');
        }
        const chunkLen = sliced.end - sliced.start + 1;
        const headers = new Headers({
          'Content-Type': row.mimeType,
          'Content-Length': String(chunkLen),
          'Content-Range': `bytes ${sliced.start}-${sliced.end}/${sliced.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Disposition': contentDisposition,
          'Cache-Control': 'private, max-age=3600',
        });
        if (sliced.etag) headers.set('ETag', sliced.etag);
        return new Response(sliced.stream, { status: 206, headers });
      }
    }

    const full = await store.get(row.storageKey);
    if (!full) {
      throw Errors.notFound('附件底层文件已丢失');
    }

    const ifNoneMatch = c.req.header('if-none-match');
    if (full.etag && ifNoneMatch && ifNoneMatch.trim() === full.etag) {
      void full.stream.cancel().catch(() => {});
      return new Response(null, {
        status: 304,
        headers: {
          ETag: full.etag,
          'Cache-Control': 'private, max-age=3600',
        },
      });
    }

    const headers = new Headers({
      'Content-Type': row.mimeType,
      'Content-Length': String(full.size),
      'Accept-Ranges': 'bytes',
      'Content-Disposition': contentDisposition,
      'Cache-Control': 'private, max-age=3600',
    });
    if (full.etag) headers.set('ETag', full.etag);

    return new Response(full.stream, { status: 200, headers });
  });

  /** DELETE /api/v1/attachments/:id：删除附件记录、底层 Blob 并从任务快照移除引用 */
  app.delete('/attachments/:id', requireAuth, async (c) => {
    const auth = getAuth(c);
    const id = c.req.param('id');

    const row = ctx.db
      .select()
      .from(attachments)
      .where(eq(attachments.id, id))
      .get();
    if (!row) {
      throw Errors.notFound('附件不存在');
    }
    if (!auth.effectiveSpaceIds.has(row.spaceId)) {
      throw Errors.forbiddenSpace('无权删除该附件');
    }

    // 使用常规任务更新路径，让正文、附件关联、版本与实时通知一起变更。
    if (row.itemId) {
      const item = ctx.db.select().from(items).where(eq(items.id, row.itemId)).get();
      if (item && item.spaceId === row.spaceId) {
        const { space } = resolveSpaceOrThrow(ctx.db, row.spaceId, auth);
        const snapshot = parseItemSnapshot(item.snapshot);
        const body = removeBodyAttachment(snapshot.body, id);
        if (body !== snapshot.body || snapshot.attachment_ids.includes(id)) {
          ctx.itemService.updateItem(
            space,
            item.seq,
            auth.actor.id,
            {
              expected_version: item.version,
              body,
              remove_attachment_ids: [id],
            },
            'ui',
          );
        }
      }
    }

    ctx.db.delete(attachments).where(eq(attachments.id, id)).run();

    try {
      const store = ctx.blobStore.getStoreByDriver(row.storageDriver);
      await store.delete(row.storageKey);
    } catch {
      // 底层文件已不存在时静默忽略
    }

    return c.json({ ok: true });
  });

  return app;
}
