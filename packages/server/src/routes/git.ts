import { and, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { ulid } from 'ulid';
import {
  CreateExternalLinkRequestSchema,
  CreateGitIntegrationRequestSchema,
  UpdateGitIntegrationRequestSchema,
} from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import { generateRandomHex } from '../crypto.ts';
import { externalLinks, gitIntegrations } from '../db/schema.ts';
import { Errors } from '../errors.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  resolveSpaceOrThrow,
  type AppEnv,
} from '../middleware/auth.ts';
import {
  getRequestOrigin,
  parseJsonBody,
  parseSeqParam,
} from './validation.ts';

/** 注册 Git Integrations CRUD、External Links 同步绑定与入站 Git Webhook 路由 */
export function createGitRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  /** GET /api/v1/spaces/:spaceId/git-integrations：列出空间绑定的 Git 仓库配置（Token 脱敏） */
  app.get('/spaces/:spaceId/git-integrations', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);
    const origin = getRequestOrigin(c);

    const rows = ctx.db
      .select()
      .from(gitIntegrations)
      .where(eq(gitIntegrations.spaceId, space.id))
      .orderBy(desc(gitIntegrations.createdAt))
      .all();

    return c.json({
      integrations: rows.map((r) =>
        ctx.gitSyncService.formatIntegration(r, origin, false),
      ),
    });
  });

  /** POST /api/v1/spaces/:spaceId/git-integrations：新增 Git 仓库集成并生成入站 Webhook Secret */
  app.post('/spaces/:spaceId/git-integrations', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const input = await parseJsonBody(c, CreateGitIntegrationRequestSchema);

    const id = ulid();
    const now = new Date().toISOString();
    const webhookSecret = generateRandomHex(24);

    ctx.db
      .insert(gitIntegrations)
      .values({
        id,
        spaceId: space.id,
        provider: input.provider,
        baseUrl: input.base_url ?? null,
        repo: input.repo,
        accessToken: input.access_token,
        webhookSecret,
        syncDirection: input.sync_direction,
        cueLabel: input.cue_label,
        autoSyncNewItems: input.auto_sync_new_items ? 1 : 0,
        enabled: input.enabled ? 1 : 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const row = ctx.db
      .select()
      .from(gitIntegrations)
      .where(eq(gitIntegrations.id, id))
      .get()!;
    const origin = getRequestOrigin(c);

    return c.json(
      {
        integration: ctx.gitSyncService.formatIntegration(row, origin, true),
      },
      201,
    );
  });

  /** PATCH /api/v1/spaces/:spaceId/git-integrations/:id：修改 Git 仓库集成配置（仅 owner） */
  app.patch('/spaces/:spaceId/git-integrations/:id', requireAuth, async (c) => {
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
      .from(gitIntegrations)
      .where(
        and(eq(gitIntegrations.id, id), eq(gitIntegrations.spaceId, space.id)),
      )
      .get();
    if (!existing) {
      throw Errors.notFound('Git 集成配置不存在');
    }

    const input = await parseJsonBody(c, UpdateGitIntegrationRequestSchema);
    const rotated = Boolean(input.rotate_webhook_secret);
    const nextSecret = rotated ? generateRandomHex(24) : existing.webhookSecret;
    const now = new Date().toISOString();

    ctx.db
      .update(gitIntegrations)
      .set({
        baseUrl:
          input.base_url !== undefined ? input.base_url : existing.baseUrl,
        accessToken: input.access_token ?? existing.accessToken,
        syncDirection: input.sync_direction ?? existing.syncDirection,
        cueLabel: input.cue_label ?? existing.cueLabel,
        autoSyncNewItems:
          input.auto_sync_new_items !== undefined
            ? input.auto_sync_new_items
              ? 1
              : 0
            : existing.autoSyncNewItems,
        enabled:
          input.enabled !== undefined
            ? input.enabled
              ? 1
              : 0
            : existing.enabled,
        webhookSecret: nextSecret,
        updatedAt: now,
      })
      .where(eq(gitIntegrations.id, id))
      .run();

    const updated = ctx.db
      .select()
      .from(gitIntegrations)
      .where(eq(gitIntegrations.id, id))
      .get()!;
    const origin = getRequestOrigin(c);

    return c.json({
      integration: ctx.gitSyncService.formatIntegration(
        updated,
        origin,
        rotated,
      ),
    });
  });

  /** DELETE /api/v1/spaces/:spaceId/git-integrations/:id：删除 Git 仓库集成配置（仅 owner） */
  app.delete('/spaces/:spaceId/git-integrations/:id', requireAuth, (c) => {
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
      .from(gitIntegrations)
      .where(
        and(eq(gitIntegrations.id, id), eq(gitIntegrations.spaceId, space.id)),
      )
      .get();
    if (!existing) {
      throw Errors.notFound('Git 集成配置不存在');
    }

    ctx.db.delete(gitIntegrations).where(eq(gitIntegrations.id, id)).run();
    return c.json({ ok: true });
  });

  /** POST /api/v1/spaces/:spaceId/items/:seq/external-links：绑定已有 Issue 或一键推送新建 */
  app.post(
    '/spaces/:spaceId/items/:seq/external-links',
    requireAuth,
    async (c) => {
      const auth = getAuth(c);
      const { space } = resolveSpaceOrThrow(
        ctx.db,
        c.req.param('spaceId'),
        auth,
      );
      const seq = parseSeqParam(c.req.param('seq'));
      const input = await parseJsonBody(c, CreateExternalLinkRequestSchema);

      const link = await ctx.gitSyncService.createExternalLink(
        space,
        seq,
        input,
      );
      return c.json({ external_link: link }, 201);
    },
  );

  /** POST /api/v1/spaces/:spaceId/items/:seq/external-links/:linkId/sync：手动立即触发同步 */
  app.post(
    '/spaces/:spaceId/items/:seq/external-links/:linkId/sync',
    requireAuth,
    async (c) => {
      const auth = getAuth(c);
      const { space } = resolveSpaceOrThrow(
        ctx.db,
        c.req.param('spaceId'),
        auth,
      );
      const seq = parseSeqParam(c.req.param('seq'));
      const linkId = c.req.param('linkId');

      const result = await ctx.gitSyncService.syncExternalLink(
        space,
        seq,
        linkId,
        auth.actor.id,
      );
      return c.json(result);
    },
  );

  /** DELETE /api/v1/spaces/:spaceId/items/:seq/external-links/:linkId：解除外部 Issue 绑定 */
  app.delete(
    '/spaces/:spaceId/items/:seq/external-links/:linkId',
    requireAuth,
    (c) => {
      const auth = getAuth(c);
      const { space } = resolveSpaceOrThrow(
        ctx.db,
        c.req.param('spaceId'),
        auth,
      );
      const seq = parseSeqParam(c.req.param('seq'));
      const linkId = c.req.param('linkId');
      const itemRow = ctx.itemService.getRawItemBySeq(space.id, seq);

      const existing = ctx.db
        .select()
        .from(externalLinks)
        .where(
          and(
            eq(externalLinks.id, linkId),
            eq(externalLinks.itemId, itemRow.id),
            eq(externalLinks.spaceId, space.id),
          ),
        )
        .get();
      if (!existing) {
        throw Errors.notFound('外部 Issue 绑定不存在');
      }

      ctx.db.delete(externalLinks).where(eq(externalLinks.id, linkId)).run();
      return c.json({ ok: true });
    },
  );

  /** POST /api/v1/webhooks/git/:integrationId：公开入站 Git Webhook（通过平台专属签名验签） */
  app.post('/webhooks/git/:integrationId', async (c) => {
    const integrationId = c.req.param('integrationId');
    const rawBody = await c.req.text();
    const result = ctx.gitSyncService.handleIncomingWebhook(
      integrationId,
      rawBody,
      c.req.raw.headers,
    );
    return c.json({ ok: true, ...result });
  });

  return app;
}
