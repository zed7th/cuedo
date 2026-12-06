import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { ulid } from 'ulid';
import {
  CreateWebhookRequestSchema,
  DEFAULT_WEBHOOK_EVENTS,
  UpdateWebhookRequestSchema,
} from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import { generateRandomHex } from '../crypto.ts';
import { webhooks } from '../db/schema.ts';
import { Errors } from '../errors.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  resolveSpaceOrThrow,
  type AppEnv,
} from '../middleware/auth.ts';
import { toWebhookDto } from '../services/webhook-service.ts';
import { parseJsonBody } from './validation.ts';

/** 注册 Space 级 Outgoing Webhook CRUD、测试投递与投递日志路由 */
export function createWebhookRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  /** GET /api/v1/spaces/:spaceId/webhooks：列出空间 Outgoing Webhook（仅 owner） */
  app.get('/spaces/:spaceId/webhooks', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );

    const rows = ctx.db
      .select()
      .from(webhooks)
      .where(eq(webhooks.spaceId, space.id))
      .orderBy(desc(webhooks.createdAt))
      .all();

    return c.json({ webhooks: rows.map((r) => toWebhookDto(r, false)) });
  });

  /** POST /api/v1/spaces/:spaceId/webhooks：创建 Outgoing Webhook（首次响应返回明文 secret） */
  app.post('/spaces/:spaceId/webhooks', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const input = await parseJsonBody(c, CreateWebhookRequestSchema);

    const id = ulid();
    const secret = input.secret ?? generateRandomHex(24);
    const subscribedEvents = input.events ?? [...DEFAULT_WEBHOOK_EVENTS];
    const now = new Date().toISOString();

    ctx.db
      .insert(webhooks)
      .values({
        id,
        spaceId: space.id,
        name: input.name,
        url: input.url,
        secret,
        events: JSON.stringify(subscribedEvents),
        enabled: input.enabled ? 1 : 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const row = ctx.db
      .select()
      .from(webhooks)
      .where(eq(webhooks.id, id))
      .get()!;
    return c.json({ webhook: toWebhookDto(row, true) }, 201);
  });

  /** PATCH /api/v1/spaces/:spaceId/webhooks/:id：更新 Outgoing Webhook 配置（仅 owner） */
  app.patch('/spaces/:spaceId/webhooks/:id', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const id = c.req.param('id');

    const existing = ctx.db
      .select()
      .from(webhooks)
      .where(and(eq(webhooks.id, id), eq(webhooks.spaceId, space.id)))
      .get();
    if (!existing) {
      throw Errors.notFound('Webhook 不存在');
    }

    const input = await parseJsonBody(c, UpdateWebhookRequestSchema);
    const now = new Date().toISOString();

    ctx.db
      .update(webhooks)
      .set({
        name: input.name ?? existing.name,
        url: input.url ?? existing.url,
        secret: input.secret ?? existing.secret,
        events:
          input.events !== undefined
            ? JSON.stringify(input.events)
            : existing.events,
        enabled:
          input.enabled !== undefined
            ? input.enabled
              ? 1
              : 0
            : existing.enabled,
        updatedAt: now,
      })
      .where(eq(webhooks.id, id))
      .run();

    const updated = ctx.db
      .select()
      .from(webhooks)
      .where(eq(webhooks.id, id))
      .get()!;
    return c.json({
      webhook: toWebhookDto(updated, input.secret !== undefined),
    });
  });

  /** DELETE /api/v1/spaces/:spaceId/webhooks/:id：删除 Outgoing Webhook（仅 owner） */
  app.delete('/spaces/:spaceId/webhooks/:id', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const id = c.req.param('id');

    const existing = ctx.db
      .select()
      .from(webhooks)
      .where(and(eq(webhooks.id, id), eq(webhooks.spaceId, space.id)))
      .get();
    if (!existing) {
      throw Errors.notFound('Webhook 不存在');
    }

    ctx.db.delete(webhooks).where(eq(webhooks.id, id)).run();
    return c.json({ ok: true });
  });

  /** POST /api/v1/spaces/:spaceId/webhooks/:id/test：立即发送一条测试事件并返回结果 */
  app.post('/spaces/:spaceId/webhooks/:id/test', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const id = c.req.param('id');

    const existing = ctx.db
      .select()
      .from(webhooks)
      .where(and(eq(webhooks.id, id), eq(webhooks.spaceId, space.id)))
      .get();
    if (!existing) {
      throw Errors.notFound('Webhook 不存在');
    }

    const res = await ctx.webhookService.sendTestEvent(
      existing,
      space,
      auth.actor.id,
    );
    return c.json(res);
  });

  /** GET /api/v1/spaces/:spaceId/webhooks/:id/deliveries：查看最近 50 条投递与重试日志 */
  app.get('/spaces/:spaceId/webhooks/:id/deliveries', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const id = c.req.param('id');

    const existing = ctx.db
      .select()
      .from(webhooks)
      .where(and(eq(webhooks.id, id), eq(webhooks.spaceId, space.id)))
      .get();
    if (!existing) {
      throw Errors.notFound('Webhook 不存在');
    }

    const deliveries = ctx.webhookService.listDeliveries(id, 50);
    return c.json({ deliveries });
  });

  return app;
}
