import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { ulid } from 'ulid';
import {
  LoginRequestSchema,
  SetupRequestSchema,
  type AuthMeResponse,
  type HealthResponse,
} from '@cuedo/shared';
import { SERVER_VERSION, type AppContext } from '../context.ts';
import { hashPassword, verifyPassword } from '../crypto.ts';
import { actors, spaceMembers, spaces } from '../db/schema.ts';
import { Errors } from '../errors.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  toActorSummary,
  type AppEnv,
} from '../middleware/auth.ts';
import { buildSpaceSummaries } from '../services/space-service.ts';
import {
  clearSessionCookie,
  parseJsonBody,
  writeSessionCookie,
} from './validation.ts';

/** 注册健康检查、初始化、登录登出、当前用户与全局 Cue 聚合路由 */
export function createAuthRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  /** GET /api/v1/health：实例健康状态与初始化检测 */
  app.get('/health', (c) => {
    const firstHuman = ctx.db
      .select({ id: actors.id })
      .from(actors)
      .where(eq(actors.kind, 'human'))
      .limit(1)
      .get();

    const body: HealthResponse = {
      status: 'ok',
      version: SERVER_VERSION,
      needs_setup: !firstHuman,
      llm_configured: ctx.settings.isLlmConfigured(),
      storage_driver: ctx.settings.getStorageDriver(),
    };
    return c.json(body);
  });

  /** POST /api/v1/auth/setup：首次初始化创建管理员账号 + 默认首个 Space */
  app.post('/auth/setup', async (c) => {
    const existingHuman = ctx.db
      .select({ id: actors.id })
      .from(actors)
      .where(eq(actors.kind, 'human'))
      .limit(1)
      .get();
    if (existingHuman) {
      throw Errors.alreadyInitialized();
    }

    const input = await parseJsonBody(c, SetupRequestSchema);
    const passwordHash = await hashPassword(input.password);
    const now = new Date().toISOString();
    const actorId = ulid();
    const spaceId = ulid();
    const spaceSlug = input.initial_space_slug ?? 'inbox';
    const spaceName = input.initial_space_name ?? 'Inbox';

    // 确保随机 session_secret 自动生成并持久化
    ctx.settings.ensureSessionSecret();

    ctx.db.transaction((tx) => {
      // 二次事务内并发防重检查
      const again = tx
        .select({ id: actors.id })
        .from(actors)
        .where(eq(actors.kind, 'human'))
        .limit(1)
        .get();
      if (again) {
        throw Errors.alreadyInitialized();
      }

      tx.insert(actors)
        .values({
          id: actorId,
          handle: input.handle,
          name: input.name,
          kind: 'human',
          instanceRole:'admin',
          description: null,
          ownerId: null,
          passwordHash,
          createdAt: now,
        })
        .run();

      tx.insert(spaces)
        .values({
          id: spaceId,
          slug: spaceSlug,
          name: spaceName,
          description: '默认个人与协作空间',
          nextSeq: 1,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      tx.insert(spaceMembers)
        .values({
          spaceId,
          actorId,
          role: 'owner',
          joinedAt: now,
        })
        .run();
    });

    writeSessionCookie(c, actorId, ctx.settings);

    const actorRow = ctx.db
      .select()
      .from(actors)
      .where(eq(actors.id, actorId))
      .get()!;
    const summary = buildSpaceSummaries(ctx.db, actorId, [spaceId])[0]!;

    return c.json(
      {
        actor: toActorSummary(actorRow),
        space: summary,
      },
      201,
    );
  });

  /** POST /api/v1/auth/login：人类账号密码登录并写入 Session Cookie */
  app.post('/auth/login', async (c) => {
    const input = await parseJsonBody(c, LoginRequestSchema);
    const actorRow = ctx.db
      .select()
      .from(actors)
      .where(eq(actors.handle, input.handle))
      .get();

    if (!actorRow || actorRow.kind !== 'human' || !actorRow.passwordHash) {
      throw Errors.unauthorized('账号或密码错误');
    }

    const ok = await verifyPassword(input.password, actorRow.passwordHash);
    if (!ok) {
      throw Errors.unauthorized('账号或密码错误');
    }

    writeSessionCookie(c, actorRow.id, ctx.settings);
    return c.json({ actor: toActorSummary(actorRow) });
  });

  /** POST /api/v1/auth/logout：清除当前浏览器 Session Cookie */
  app.post('/auth/logout', (c) => {
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  /** GET /api/v1/auth/me：获取当前身份、可见空间列表与全局 Cue 计数 */
  app.get('/auth/me', requireAuth, (c) => {
    const auth = getAuth(c);
    const spaceIds = Array.from(auth.effectiveSpaceIds);
    const spaceList = buildSpaceSummaries(ctx.db, auth.actor.id, spaceIds);
    const cueSummary = ctx.itemService.getCueSummary(auth.actor.id, spaceIds);

    const resp: AuthMeResponse = {
      actor: auth.actor,
      instance_role:auth.instanceRole,
      spaces: spaceList,
      cue_summary: cueSummary,
    };
    return c.json(resp);
  });

  /** GET /api/v1/me/cue：顶部唯一全局收口（⚡ Cue 我的 + Doing 聚合） */
  app.get('/me/cue', requireAuth, (c) => {
    const auth = getAuth(c);
    const spaceIds = Array.from(auth.effectiveSpaceIds);
    const resp = ctx.itemService.getGlobalCue(auth.actor.id, spaceIds);
    return c.json(resp);
  });

  return app;
}
