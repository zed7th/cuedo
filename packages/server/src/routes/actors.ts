import { desc, eq, inArray, or } from 'drizzle-orm';
import { Hono } from 'hono';
import { ulid } from 'ulid';
import {
  CreateAgentRequestSchema,
  CreateApiTokenRequestSchema,
  ListActorsQuerySchema,
  UpdateAgentRequestSchema,
  type Actor,
  type ApiToken,
  type CreateApiTokenResponse,
} from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import { generateApiToken } from '../crypto.ts';
import { actors, apiTokens } from '../db/schema.ts';
import { Errors } from '../errors.ts';
import {
  assertHumanAuth,
  createRequireAuthMiddleware,
  getAuth,
  toActorSummary,
  type AppEnv,
} from '../middleware/auth.ts';
import { loadActorSummaryMap } from '../services/space-service.ts';
import { parseJsonBody } from './validation.ts';

function toActorDto(row: typeof actors.$inferSelect): Actor {
  return {
    ...toActorSummary(row),
    created_at: row.createdAt,
  };
}

function parseAllowedSpaceIds(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

/** 注册参与者（Actor / Agent）与 Scoped API Token 管理路由 */
export function createActorRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  /** GET /api/v1/actors：列出系统内全部可见参与者（支持 ?kind=human|agent） */
  app.get('/actors', requireAuth, (c) => {
    const rawKind = c.req.query('kind');
    const parsed = ListActorsQuerySchema.safeParse({
      kind: rawKind || undefined,
    });
    if (!parsed.success) {
      throw Errors.validation('kind 参数仅支持 human 或 agent');
    }

    const rows = parsed.data.kind
      ? ctx.db
          .select()
          .from(actors)
          .where(eq(actors.kind, parsed.data.kind))
          .all()
      : ctx.db.select().from(actors).all();

    return c.json({
      actors: rows
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(toActorDto),
    });
  });

  /** POST /api/v1/actors/agents：创建归属当前人类的外部 Agent 身份 */
  app.post('/actors/agents', requireAuth, async (c) => {
    const auth = getAuth(c);
    assertHumanAuth(auth);

    const input = await parseJsonBody(c, CreateAgentRequestSchema);
    const dup = ctx.db
      .select({ id: actors.id })
      .from(actors)
      .where(eq(actors.handle, input.handle))
      .get();
    if (dup) {
      throw Errors.conflict(`handle "@${input.handle}" 已被占用`);
    }

    const id = ulid();
    const now = new Date().toISOString();
    ctx.db
      .insert(actors)
      .values({
        id,
        handle: input.handle,
        name: input.name,
        kind: 'agent',
        description: input.description ?? null,
        ownerId: auth.actor.id,
        passwordHash: null,
        createdAt: now,
      })
      .run();

    const row = ctx.db.select().from(actors).where(eq(actors.id, id)).get()!;
    return c.json({ actor: toActorDto(row) }, 201);
  });

  /** PATCH /api/v1/actors/agents/:actorId：更新归属自己的 Agent 元信息 */
  app.patch('/actors/agents/:actorId', requireAuth, async (c) => {
    const auth = getAuth(c);
    assertHumanAuth(auth);

    const actorId = c.req.param('actorId');
    const existing = ctx.db
      .select()
      .from(actors)
      .where(eq(actors.id, actorId))
      .get();
    if (!existing || existing.kind !== 'agent') {
      throw Errors.notFound('目标 Agent 不存在');
    }
    if (existing.ownerId !== auth.actor.id) {
      throw Errors.forbidden('只有该 Agent 的归属主人可以修改');
    }

    const input = await parseJsonBody(c, UpdateAgentRequestSchema);
    ctx.db
      .update(actors)
      .set({
        name: input.name ?? existing.name,
        description:
          input.description !== undefined
            ? input.description
            : existing.description,
      })
      .where(eq(actors.id, actorId))
      .run();

    const updated = ctx.db
      .select()
      .from(actors)
      .where(eq(actors.id, actorId))
      .get()!;
    return c.json({ actor: toActorDto(updated) });
  });

  /** DELETE /api/v1/actors/agents/:actorId：删除归属自己的 Agent 及其全部 Token */
  app.delete('/actors/agents/:actorId', requireAuth, (c) => {
    const auth = getAuth(c);
    assertHumanAuth(auth);

    const actorId = c.req.param('actorId');
    const existing = ctx.db
      .select()
      .from(actors)
      .where(eq(actors.id, actorId))
      .get();
    if (!existing || existing.kind !== 'agent') {
      throw Errors.notFound('目标 Agent 不存在');
    }
    if (existing.ownerId !== auth.actor.id) {
      throw Errors.forbidden('只有该 Agent 的归属主人可以删除');
    }

    // 级联清理 api_tokens 与 space_members
    ctx.db.delete(actors).where(eq(actors.id, actorId)).run();
    return c.json({ ok: true });
  });

  /** GET /api/v1/tokens：列出当前人类自己及名下全部 Agent 的脱敏 API Token */
  app.get('/tokens', requireAuth, (c) => {
    const auth = getAuth(c);
    assertHumanAuth(auth);

    const ownedActors = ctx.db
      .select({ id: actors.id })
      .from(actors)
      .where(
        or(eq(actors.id, auth.actor.id), eq(actors.ownerId, auth.actor.id)),
      )
      .all();

    const actorIds = ownedActors.map((a) => a.id);
    if (actorIds.length === 0) {
      return c.json({ tokens: [] });
    }

    const tokenRows = ctx.db
      .select()
      .from(apiTokens)
      .where(inArray(apiTokens.actorId, actorIds))
      .orderBy(desc(apiTokens.createdAt))
      .all();

    const actorMap = loadActorSummaryMap(ctx.db, actorIds);
    const list: ApiToken[] = tokenRows.map((t) => ({
      id: t.id,
      actor_id: t.actorId,
      actor: actorMap.get(t.actorId),
      name: t.name,
      token_prefix: t.tokenPrefix,
      allowed_space_ids: parseAllowedSpaceIds(t.allowedSpaceIds),
      last_used_at: t.lastUsedAt ?? null,
      created_at: t.createdAt,
    }));

    return c.json({ tokens: list });
  });

  /** POST /api/v1/tokens：签发全新 Scoped API Token（仅本次响应返回明文 plain_token） */
  app.post('/tokens', requireAuth, async (c) => {
    const auth = getAuth(c);
    assertHumanAuth(auth);

    const input = await parseJsonBody(c, CreateApiTokenRequestSchema);
    const targetActor = ctx.db
      .select()
      .from(actors)
      .where(eq(actors.id, input.actor_id))
      .get();
    if (!targetActor) {
      throw Errors.notFound('目标 Actor 不存在');
    }

    const isSelf = targetActor.id === auth.actor.id;
    const isOwnedAgent =
      targetActor.kind === 'agent' && targetActor.ownerId === auth.actor.id;
    if (!isSelf && !isOwnedAgent) {
      throw Errors.forbidden('只能为自己或名下 Agent 签发 API Token');
    }

    const allowedSpaceIds =
      input.allowed_space_ids === null
        ? null
        : Array.from(new Set(input.allowed_space_ids));

    const { plainToken, tokenHash, tokenPrefix } = generateApiToken();
    const id = ulid();
    const now = new Date().toISOString();

    ctx.db
      .insert(apiTokens)
      .values({
        id,
        actorId: targetActor.id,
        name: input.name,
        tokenHash,
        tokenPrefix,
        allowedSpaceIds:
          allowedSpaceIds === null ? null : JSON.stringify(allowedSpaceIds),
        lastUsedAt: null,
        createdAt: now,
      })
      .run();

    const resp: CreateApiTokenResponse = {
      token_info: {
        id,
        actor_id: targetActor.id,
        actor: toActorSummary(targetActor),
        name: input.name,
        token_prefix: tokenPrefix,
        allowed_space_ids: allowedSpaceIds,
        last_used_at: null,
        created_at: now,
      },
      plain_token: plainToken,
    };
    return c.json(resp, 201);
  });

  /** DELETE /api/v1/tokens/:tokenId：立即吊销 API Token */
  app.delete('/tokens/:tokenId', requireAuth, (c) => {
    const auth = getAuth(c);
    assertHumanAuth(auth);

    const tokenId = c.req.param('tokenId');
    const tokenRow = ctx.db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.id, tokenId))
      .get();
    if (!tokenRow) {
      throw Errors.notFound('目标 Token 不存在');
    }

    const ownerActor = ctx.db
      .select()
      .from(actors)
      .where(eq(actors.id, tokenRow.actorId))
      .get();

    const canRevoke =
      tokenRow.actorId === auth.actor.id ||
      (ownerActor?.kind === 'agent' && ownerActor.ownerId === auth.actor.id);
    if (!canRevoke) {
      throw Errors.forbidden('无权吊销该 API Token');
    }

    ctx.db.delete(apiTokens).where(eq(apiTokens.id, tokenId)).run();
    return c.json({ ok: true });
  });

  return app;
}
