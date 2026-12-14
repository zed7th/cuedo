import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { ulid } from 'ulid';
import { CreateCommentRequestSchema, type ItemComment } from '@cuedo/shared';
import { actors, feishuDeliveries, itemComments } from '../db/schema.ts';
import type { AppContext } from '../context.ts';
import { Errors } from '../errors.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  resolveSpaceOrThrow,
  toActorSummary,
  type AppEnv,
} from '../middleware/auth.ts';
import { parseJsonBody, parseSeqParam } from './validation.ts';

export function createCommentRoutes(ctx: AppContext) {
  const app = new Hono<AppEnv>();
  const auth = createRequireAuthMiddleware(ctx.db, ctx.settings);
  const path = '/spaces/:spaceId/items/:seq/comments';
  function publish(spaceId: string, slug: string, seq: number) {
    ctx.eventBus.publish(spaceId, {
      event: 'item.comment_changed',
      data: { space_id: spaceId, space_slug: slug, item_seq: seq },
    });
  }

  app.get(path, auth, (c) => {
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), getAuth(c));
    const item = ctx.itemService.getItemBySeq(space.id, parseSeqParam(c.req.param('seq')));
    const rows = ctx.db
      .select({ comment: itemComments, actor: actors })
      .from(itemComments)
      .innerJoin(actors, eq(actors.id, itemComments.actorId))
      .where(eq(itemComments.itemId, item.id))
      .orderBy(asc(itemComments.createdAt), asc(itemComments.id))
      .all();
    const comments: ItemComment[] = rows.map(({ comment, actor }) => ({
      id: comment.id,
      actor: toActorSummary(actor),
      item_id: item.id,
      body: comment.body,
      created_at: comment.createdAt,
    }));
    return c.json({ comments });
  });

  app.post(path, auth, async (c) => {
    const { body } = await parseJsonBody(c, CreateCommentRequestSchema);
    const actor = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), actor);
    const item = ctx.itemService.getItemBySeq(space.id, parseSeqParam(c.req.param('seq')));
    const comment: ItemComment = {
      id: ulid(),
      item_id: item.id,
      actor: actor.actor,
      body,
      created_at: new Date().toISOString(),
    };
    ctx.db
      .insert(itemComments)
      .values({
        id: comment.id,
        itemId: item.id,
        actorId: actor.actor.id,
        body,
        createdAt: comment.created_at,
      })
      .run();
    publish(space.id, space.slug, item.seq);
    try {
      ctx.feishu.onComment(space.id, item.id, actor.actor.id, comment.id, body);
    } catch {
      console.error('评论已保存，飞书提醒入队失败');
    }
    return c.json({ comment }, 201);
  });

  app.delete('/spaces/:spaceId/items/:seq/comments/:commentId', auth, (c) => {
    const actor = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), actor);
    const item = ctx.itemService.getItemBySeq(space.id, parseSeqParam(c.req.param('seq')));
    const id = c.req.param('commentId');
    ctx.db.transaction((tx) => {
      const removed = tx
        .delete(itemComments)
        .where(
          and(
            eq(itemComments.id, id),
            eq(itemComments.itemId, item.id),
            eq(itemComments.actorId, actor.actor.id),
          ),
        )
        .returning({ id: itemComments.id })
        .get();
      if (!removed) throw Errors.notFound('评论不存在或不属于当前账号');
      tx.delete(feishuDeliveries)
        .where(and(eq(feishuDeliveries.eventId, id), eq(feishuDeliveries.status, 'pending')))
        .run();
    });
    publish(space.id, space.slug, item.seq);
    return c.json({ ok: true });
  });
  return app;
}
