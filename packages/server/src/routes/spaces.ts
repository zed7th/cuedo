import { and, desc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { ulid } from 'ulid';
import {
  AcceptInviteRequestSchema,
  AddSpaceMemberRequestSchema,
  CreateInviteRequestSchema,
  CreateSpaceRequestSchema,
  UpdateSpaceMemberRequestSchema,
  UpdateSpaceRequestSchema,
  slugifySpaceName,
  type InviteLink,
  type PublicInviteInfo,
  type SpaceDetailResponse,
} from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import { generateRandomBase64Url, hashPassword } from '../crypto.ts';
import {
  actors,
  attachments,
  inviteLinks,
  spaceMembers,
  spaces,
} from '../db/schema.ts';
import { Errors } from '../errors.ts';
import {
  assertCanCreateSpace,
  createOptionalAuthMiddleware,
  createRequireAuthMiddleware,
  getAuth,
  resolveSpaceOrThrow,
  toActorSummary,
  type AppEnv,
} from '../middleware/auth.ts';
import {
  buildSpaceSummaries,
  listSpaceMembers,
  toSpaceDto,
} from '../services/space-service.ts';
import {
  getRequestOrigin,
  parseJsonBody,
  writeSessionCookie,
} from './validation.ts';

/** 将 invite_links 行转换为带完整访问 URL 的 InviteLink DTO */
function toInviteDto(
  row: typeof inviteLinks.$inferSelect,
  publicUrl: string,
): InviteLink {
  const path = `/invite/${row.token}`;
  return {
    id: row.id,
    space_id: row.spaceId,
    token: row.token,
    role: row.role,
    created_by: row.createdBy,
    max_uses: row.maxUses ?? null,
    used_count: row.usedCount,
    expires_at: row.expiresAt ?? null,
    revoked_at: row.revokedAt ?? null,
    created_at: row.createdAt,
    invite_url: publicUrl ? `${publicUrl}${path}` : path,
  };
}

/** 校验邀请链接是否有效 */
export function evaluateInviteValidity(
  row: typeof inviteLinks.$inferSelect | undefined,
): { valid: boolean; reason?: string } {
  if (!row) return { valid: false, reason: '邀请链接不存在' };
  if (row.revokedAt) return { valid: false, reason: '邀请链接已被吊销' };
  if (row.expiresAt && row.expiresAt <= new Date().toISOString()) {
    return { valid: false, reason: '邀请链接已过期' };
  }
  if (row.maxUses !== null && row.usedCount >= row.maxUses) {
    return { valid: false, reason: '邀请链接使用次数已达上限' };
  }
  return { valid: true };
}

/** 生成不与现有空间冲突的合法 slug */
function generateUniqueSlug(ctx: AppContext, preferred: string): string {
  const existing = ctx.db
    .select({ id: spaces.id })
    .from(spaces)
    .where(eq(spaces.slug, preferred))
    .get();
  if (!existing) return preferred;

  for (let i = 0; i < 10; i++) {
    const suffix = Math.random().toString(36).slice(2, 6);
    const candidate = `${preferred.slice(0, 42)}-${suffix}`;
    const conflict = ctx.db
      .select({ id: spaces.id })
      .from(spaces)
      .where(eq(spaces.slug, candidate))
      .get();
    if (!conflict) return candidate;
  }
  return `${preferred.slice(0, 36)}-${Date.now().toString(36)}`;
}

/** 注册空间、成员与免 SMTP 邀请链接路由 */
export function createSpaceRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);
  const optionalAuth = createOptionalAuthMiddleware(ctx.db, ctx.settings);

  /** GET /api/v1/spaces：列出当前有权限的全部 Space */
  app.get('/spaces', requireAuth, (c) => {
    const auth = getAuth(c);
    const list = buildSpaceSummaries(
      ctx.db,
      auth.actor.id,
      Array.from(auth.effectiveSpaceIds),
    );
    return c.json({ spaces: list });
  });

  /** POST /api/v1/spaces：新建平等 Space，创建者自动成为 owner */
  app.post('/spaces', requireAuth, async (c) => {
    const auth = getAuth(c);
    assertCanCreateSpace(auth);

    const input = await parseJsonBody(c, CreateSpaceRequestSchema);
    const baseSlug = input.slug ?? slugifySpaceName(input.name);

    // 若用户显式指定了 slug 且已存在，则返回 409；若自动生成则自动避重
    if (input.slug) {
      const dup = ctx.db
        .select({ id: spaces.id })
        .from(spaces)
        .where(eq(spaces.slug, input.slug))
        .get();
      if (dup) {
        throw Errors.conflict(`空间标识 "${input.slug}" 已被占用`);
      }
    }

    const finalSlug = input.slug ?? generateUniqueSlug(ctx, baseSlug);
    const spaceId = ulid();
    const now = new Date().toISOString();

    ctx.db.transaction((tx) => {
      tx.insert(spaces)
        .values({
          id: spaceId,
          slug: finalSlug,
          name: input.name,
          description: input.description ?? null,
          nextSeq: 1,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      tx.insert(spaceMembers)
        .values({
          spaceId,
          actorId: auth.actor.id,
          role: 'owner',
          joinedAt: now,
        })
        .run();
    });

    const summary = buildSpaceSummaries(ctx.db, auth.actor.id, [spaceId])[0]!;
    return c.json({ space: summary }, 201);
  });

  /** GET /api/v1/spaces/:spaceId：获取 Space 详情与成员列表 */
  app.get('/spaces/:spaceId', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);

    const summary = buildSpaceSummaries(ctx.db, auth.actor.id, [space.id])[0]!;
    const members = listSpaceMembers(ctx.db, space.id);
    const resp: SpaceDetailResponse = { space: summary, members };
    return c.json(resp);
  });

  /** PATCH /api/v1/spaces/:spaceId：修改空间名称、简介或 slug（仅 owner） */
  app.patch('/spaces/:spaceId', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const input = await parseJsonBody(c, UpdateSpaceRequestSchema);

    if (input.slug && input.slug !== space.slug) {
      const dup = ctx.db
        .select({ id: spaces.id })
        .from(spaces)
        .where(eq(spaces.slug, input.slug))
        .get();
      if (dup) {
        throw Errors.conflict(`空间标识 "${input.slug}" 已被占用`);
      }
    }

    const now = new Date().toISOString();
    ctx.db
      .update(spaces)
      .set({
        name: input.name ?? space.name,
        slug: input.slug ?? space.slug,
        description:
          input.description !== undefined
            ? input.description
            : space.description,
        updatedAt: now,
      })
      .where(eq(spaces.id, space.id))
      .run();

    const updatedRow = ctx.db
      .select()
      .from(spaces)
      .where(eq(spaces.id, space.id))
      .get()!;

    ctx.eventBus.publish(space.id, {
      event: 'space.updated',
      data: { space: toSpaceDto(updatedRow) },
    });

    const summary = buildSpaceSummaries(ctx.db, auth.actor.id, [space.id])[0]!;
    return c.json({ space: summary });
  });

  /** DELETE /api/v1/spaces/:spaceId：删除空间并同步清理底层 Blob 文件（仅 owner） */
  app.delete('/spaces/:spaceId', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );

    // 删除前收集全部附件存储键，以便同步清理磁盘/对象存储文件
    const attRows = ctx.db
      .select({
        storageDriver: attachments.storageDriver,
        storageKey: attachments.storageKey,
      })
      .from(attachments)
      .where(eq(attachments.spaceId, space.id))
      .all();

    ctx.db.delete(spaces).where(eq(spaces.id, space.id)).run();

    for (const att of attRows) {
      try {
        const store = ctx.blobStore.getStoreByDriver(att.storageDriver);
        await store.delete(att.storageKey);
      } catch {
        // 忽略单个物理文件清理异常，不影响主删除成功
      }
    }

    return c.json({ ok: true });
  });

  /** POST /api/v1/spaces/:spaceId/members：拉入已有成员（人类或 Agent，仅 owner） */
  app.post('/spaces/:spaceId/members', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const input = await parseJsonBody(c, AddSpaceMemberRequestSchema);

    const targetActor = input.actor_id
      ? ctx.db
          .select()
          .from(actors)
          .where(eq(actors.id, input.actor_id))
          .get()
      : ctx.db
          .select()
          .from(actors)
          .where(eq(actors.handle, input.handle!))
          .get();

    if (!targetActor) {
      throw Errors.notFound('目标参与者不存在');
    }

    const existing = ctx.db
      .select()
      .from(spaceMembers)
      .where(
        and(
          eq(spaceMembers.spaceId, space.id),
          eq(spaceMembers.actorId, targetActor.id),
        ),
      )
      .get();
    if (existing) {
      throw Errors.conflict('该参与者已在当前空间中');
    }

    const now = new Date().toISOString();
    ctx.db
      .insert(spaceMembers)
      .values({
        spaceId: space.id,
        actorId: targetActor.id,
        role: input.role,
        joinedAt: now,
      })
      .run();

    ctx.eventBus.publish(space.id, {
      event: 'space.member_changed',
      data: { space_id: space.id },
    });

    return c.json(
      {
        member: {
          space_id: space.id,
          actor_id: targetActor.id,
          role: input.role,
          joined_at: now,
          actor: toActorSummary(targetActor),
        },
      },
      201,
    );
  });

  /** PATCH /api/v1/spaces/:spaceId/members/:actorId：变更成员角色（保护最后一名 owner） */
  app.patch('/spaces/:spaceId/members/:actorId', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const targetActorId = c.req.param('actorId');
    const input = await parseJsonBody(c, UpdateSpaceMemberRequestSchema);

    const memberRow = ctx.db
      .select()
      .from(spaceMembers)
      .where(
        and(
          eq(spaceMembers.spaceId, space.id),
          eq(spaceMembers.actorId, targetActorId),
        ),
      )
      .get();
    if (!memberRow) {
      throw Errors.notFound('该成员不在当前空间内');
    }

    if (memberRow.role === 'owner' && input.role !== 'owner') {
      const owners = ctx.db
        .select({ actorId: spaceMembers.actorId })
        .from(spaceMembers)
        .where(
          and(
            eq(spaceMembers.spaceId, space.id),
            eq(spaceMembers.role, 'owner'),
          ),
        )
        .all();
      if (owners.length <= 1) {
        throw Errors.conflict('空间至少需保留一名 owner，不可降级最后一位管理员');
      }
    }

    ctx.db
      .update(spaceMembers)
      .set({ role: input.role })
      .where(
        and(
          eq(spaceMembers.spaceId, space.id),
          eq(spaceMembers.actorId, targetActorId),
        ),
      )
      .run();

    const targetActor = ctx.db
      .select()
      .from(actors)
      .where(eq(actors.id, targetActorId))
      .get()!;

    ctx.eventBus.publish(space.id, {
      event: 'space.member_changed',
      data: { space_id: space.id },
    });

    return c.json({
      member: {
        space_id: space.id,
        actor_id: targetActorId,
        role: input.role,
        joined_at: memberRow.joinedAt,
        actor: toActorSummary(targetActor),
      },
    });
  });

  /** DELETE /api/v1/spaces/:spaceId/members/:actorId：移除成员或本人退出（保护最后一名 owner） */
  app.delete('/spaces/:spaceId/members/:actorId', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space, myRole } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
    );
    const targetActorId = c.req.param('actorId');

    if (myRole !== 'owner' && auth.actor.id !== targetActorId) {
      throw Errors.forbidden('只有空间 owner 可以移除其他成员');
    }

    const memberRow = ctx.db
      .select()
      .from(spaceMembers)
      .where(
        and(
          eq(spaceMembers.spaceId, space.id),
          eq(spaceMembers.actorId, targetActorId),
        ),
      )
      .get();
    if (!memberRow) {
      throw Errors.notFound('该成员不在当前空间内');
    }

    if (memberRow.role === 'owner') {
      const owners = ctx.db
        .select({ actorId: spaceMembers.actorId })
        .from(spaceMembers)
        .where(
          and(
            eq(spaceMembers.spaceId, space.id),
            eq(spaceMembers.role, 'owner'),
          ),
        )
        .all();
      if (owners.length <= 1) {
        throw Errors.conflict('空间至少需保留一名 owner，不可移除最后一位管理员');
      }
    }

    ctx.db
      .delete(spaceMembers)
      .where(
        and(
          eq(spaceMembers.spaceId, space.id),
          eq(spaceMembers.actorId, targetActorId),
        ),
      )
      .run();

    ctx.eventBus.publish(space.id, {
      event: 'space.member_changed',
      data: { space_id: space.id },
    });

    return c.json({ ok: true });
  });

  /** GET /api/v1/spaces/:spaceId/invites：列出空间邀请链接（仅 owner） */
  app.get('/spaces/:spaceId/invites', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const rows = ctx.db
      .select()
      .from(inviteLinks)
      .where(eq(inviteLinks.spaceId, space.id))
      .orderBy(desc(inviteLinks.createdAt))
      .all();

    const publicUrl = ctx.settings.getPublicUrl(getRequestOrigin(c));
    return c.json({ invites: rows.map((r) => toInviteDto(r, publicUrl)) });
  });

  /** POST /api/v1/spaces/:spaceId/invites：创建免 SMTP 邀请链接（仅 owner） */
  app.post('/spaces/:spaceId/invites', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const input = await parseJsonBody(c, CreateInviteRequestSchema);

    const id = ulid();
    const token = generateRandomBase64Url(24);
    const now = new Date();
    const expiresAt =
      input.expires_in_hours !== undefined && input.expires_in_hours !== null
        ? new Date(now.getTime() + input.expires_in_hours * 3600 * 1000).toISOString()
        : null;

    ctx.db
      .insert(inviteLinks)
      .values({
        id,
        spaceId: space.id,
        token,
        role: input.role,
        createdBy: auth.actor.id,
        maxUses: input.max_uses ?? null,
        usedCount: 0,
        expiresAt,
        revokedAt: null,
        createdAt: now.toISOString(),
      })
      .run();

    const row = ctx.db
      .select()
      .from(inviteLinks)
      .where(eq(inviteLinks.id, id))
      .get()!;
    const publicUrl = ctx.settings.getPublicUrl(getRequestOrigin(c));
    return c.json({ invite: toInviteDto(row, publicUrl) }, 201);
  });

  /** DELETE /api/v1/spaces/:spaceId/invites/:inviteId：吊销邀请链接（仅 owner） */
  app.delete('/spaces/:spaceId/invites/:inviteId', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(
      ctx.db,
      c.req.param('spaceId'),
      auth,
      true,
    );
    const inviteId = c.req.param('inviteId');
    const existing = ctx.db
      .select()
      .from(inviteLinks)
      .where(
        and(eq(inviteLinks.id, inviteId), eq(inviteLinks.spaceId, space.id)),
      )
      .get();
    if (!existing) {
      throw Errors.notFound('邀请链接不存在');
    }

    ctx.db
      .update(inviteLinks)
      .set({ revokedAt: new Date().toISOString() })
      .where(eq(inviteLinks.id, inviteId))
      .run();

    return c.json({ ok: true });
  });

  /** GET /api/v1/invites/:token：公开查询邀请链接状态与目标 Space 信息 */
  app.get('/invites/:token', optionalAuth, (c) => {
    const token = c.req.param('token');
    const auth = c.get('auth');
    const row = ctx.db
      .select()
      .from(inviteLinks)
      .where(eq(inviteLinks.token, token))
      .get();

    const check = evaluateInviteValidity(row);
    if (!check.valid || !row) {
      const info: PublicInviteInfo = {
        valid: false,
        reason: check.reason,
        already_authenticated: Boolean(auth),
      };
      return c.json(info);
    }

    const sp = ctx.db
      .select()
      .from(spaces)
      .where(eq(spaces.id, row.spaceId))
      .get();
    if (!sp) {
      const info: PublicInviteInfo = {
        valid: false,
        reason: '目标空间已不存在',
        already_authenticated: Boolean(auth),
      };
      return c.json(info);
    }

    const info: PublicInviteInfo = {
      valid: true,
      space: {
        id: sp.id,
        slug: sp.slug,
        name: sp.name,
        description: sp.description ?? null,
      },
      role: row.role,
      already_authenticated: Boolean(auth),
    };
    return c.json(info);
  });

  /** POST /api/v1/invites/:token/accept：接受邀请（已登录直接加入，未登录一键注册登录加入） */
  app.post('/invites/:token/accept', optionalAuth, async (c) => {
    const token = c.req.param('token');
    const auth = c.get('auth');

    const invite = ctx.db
      .select()
      .from(inviteLinks)
      .where(eq(inviteLinks.token, token))
      .get();
    const check = evaluateInviteValidity(invite);
    if (!check.valid || !invite) {
      throw Errors.validation(check.reason ?? '邀请链接无效');
    }

    const sp = ctx.db
      .select()
      .from(spaces)
      .where(eq(spaces.id, invite.spaceId))
      .get();
    if (!sp) {
      throw Errors.notFound('目标空间已不存在');
    }

    // 兼容空 Body 或 JSON Body
    let parsedInput: { handle?: string; name?: string; password?: string } = {};
    const rawBody = await c.req.text();
    if (rawBody.trim().length > 0) {
      let jsonVal: unknown;
      try {
        jsonVal = JSON.parse(rawBody);
      } catch {
        throw Errors.validation('请求体必须为合法的 JSON');
      }
      const res = AcceptInviteRequestSchema.safeParse(jsonVal);
      if (!res.success) {
        throw Errors.validation(
          res.error.issues[0]?.message ?? '参数校验失败',
          res.error.issues,
        );
      }
      parsedInput = res.data;
    }

    const now = new Date().toISOString();
    let actorId: string;
    let newlyRegistered = false;

    if (auth) {
      actorId = auth.actor.id;
    } else {
      if (!parsedInput.handle || !parsedInput.name || !parsedInput.password) {
        throw Errors.validation('未登录状态下接受邀请，必须提供 handle、name 和 password');
      }
      const dupActor = ctx.db
        .select({ id: actors.id })
        .from(actors)
        .where(eq(actors.handle, parsedInput.handle))
        .get();
      if (dupActor) {
        throw Errors.conflict(`账号 handle "${parsedInput.handle}" 已被注册`);
      }

      const passwordHash = await hashPassword(parsedInput.password);
      actorId = ulid();
      newlyRegistered = true;

      ctx.db.transaction((tx) => {
        tx.insert(actors)
          .values({
            id: actorId,
            handle: parsedInput.handle!,
            name: parsedInput.name!,
            kind: 'human',
            description: null,
            ownerId: null,
            passwordHash,
            createdAt: now,
          })
          .run();

        tx.insert(spaceMembers)
          .values({
            spaceId: sp.id,
            actorId,
            role: invite.role,
            joinedAt: now,
          })
          .run();

        tx.update(inviteLinks)
          .set({ usedCount: sql`${inviteLinks.usedCount} + 1` })
          .where(eq(inviteLinks.id, invite.id))
          .run();
      });

      writeSessionCookie(c, actorId, ctx.settings);
    }

    if (!newlyRegistered) {
      const existingMember = ctx.db
        .select()
        .from(spaceMembers)
        .where(
          and(
            eq(spaceMembers.spaceId, sp.id),
            eq(spaceMembers.actorId, actorId),
          ),
        )
        .get();

      if (!existingMember) {
        ctx.db.transaction((tx) => {
          tx.insert(spaceMembers)
            .values({
              spaceId: sp.id,
              actorId,
              role: invite.role,
              joinedAt: now,
            })
            .run();

          tx.update(inviteLinks)
            .set({ usedCount: sql`${inviteLinks.usedCount} + 1` })
            .where(eq(inviteLinks.id, invite.id))
            .run();
        });
      }
    }

    ctx.eventBus.publish(sp.id, {
      event: 'space.member_changed',
      data: { space_id: sp.id },
    });

    const actorRow = ctx.db
      .select()
      .from(actors)
      .where(eq(actors.id, actorId))
      .get()!;
    const memberRow = ctx.db
      .select()
      .from(spaceMembers)
      .where(
        and(eq(spaceMembers.spaceId, sp.id), eq(spaceMembers.actorId, actorId)),
      )
      .get()!;
    const spaceSummary = buildSpaceSummaries(ctx.db, actorId, [sp.id])[0]!;

    return c.json({
      actor: toActorSummary(actorRow),
      space: spaceSummary,
      member: {
        space_id: sp.id,
        actor_id: actorId,
        role: memberRow.role,
        joined_at: memberRow.joinedAt,
        actor: toActorSummary(actorRow),
      },
    });
  });

  return app;
}
