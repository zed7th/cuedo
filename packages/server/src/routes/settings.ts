import { and, asc, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  ChangeInstanceRoleSchema,
  UpdateAppSettingsRequestSchema,
  type InstanceMembersResponse,
} from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import { actors } from '../db/schema.ts';
import { AppError, Errors } from '../errors.ts';
import { createRequireAuthMiddleware, getAuth, type AppEnv } from '../middleware/auth.ts';
import { parseJsonBody } from './validation.ts';

/** 实例管理独立于空间角色。管理员也必须使用本人登录会话。 */
export function createSettingsRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db, settings } = ctx;
  const requireAuth = createRequireAuthMiddleware(db, settings);
  app.use('/settings/*', requireAuth, async (c, next) => {
    const auth = getAuth(c);
    if (auth.authType !== 'session' || auth.actor.kind !== 'human' || auth.instanceRole !== 'admin') {
      throw Errors.forbidden('仅实例管理员可通过本人登录会话管理实例');
    }
    if (
      c.req.method !== 'GET' &&
      (c.req.header('sec-fetch-site') === 'cross-site' ||
        (c.req.method === 'PATCH' &&
          !/^application\/json(?:\s*;|$)/i.test(c.req.header('content-type') ?? '')))
    ) {
      throw Errors.forbidden('请从设置中心发起操作');
    }
    c.header('Cache-Control', 'no-store');
    await next();
  });

  // 请求体读取期间管理权限可能已交接，写入前重新核对。
  function checkWriter(id: string) {
    const writer = db.select({ role: actors.instanceRole }).from(actors).where(eq(actors.id, id)).get();
    if (writer?.role !== 'admin') throw Errors.forbidden('实例管理员权限已变更，请刷新页面');
  }
  function members(): InstanceMembersResponse {
    return {
      members: db
        .select({
          id: actors.id,
          handle: actors.handle,
          name: actors.name,
          instance_role: actors.instanceRole,
        })
        .from(actors)
        .where(eq(actors.kind, 'human'))
        .orderBy(asc(actors.createdAt), asc(actors.id))
        .all(),
    };
  }
  app.get('/settings/members', (c) => c.json(members()));
  app.patch('/settings/members/:id', async (c) => {
    const id = c.req.param('id');
    const { instance_role } = await parseJsonBody(c, ChangeInstanceRoleSchema);
    db.transaction(
      (tx) => {
        checkWriter(getAuth(c).actor.id);
        const admin = tx
          .select({ id: actors.id })
          .from(actors)
          .where(and(eq(actors.kind, 'human'), eq(actors.instanceRole, 'admin'), ne(actors.id, id)))
          .get();
        if (instance_role === 'member' && !admin) throw Errors.conflict('请先指定另一名实例管理员');
        const updated = tx
          .update(actors)
          .set({ instanceRole: instance_role })
          .where(and(eq(actors.id, id), eq(actors.kind, 'human')))
          .returning({ id: actors.id })
          .get();
        if (!updated) throw Errors.notFound('未找到该成员');
      },
      { behavior: 'immediate' },
    );
    return c.json(members());
  });
  app.get('/settings', (c) => c.json(settings.getView()));
  app.patch('/settings', async (c) => {
    const input = await parseJsonBody(c, UpdateAppSettingsRequestSchema);
    checkWriter(getAuth(c).actor.id);
    let updated;
    try {
      updated = settings.update(input);
    } catch (error) {
      if (error instanceof AppError) throw error;
      // 数据库异常可能带有参数，避免将写入的密钥放入响应。
      throw new Error('无法保存实例设置，请检查数据库是否可写');
    }
    if (input.feishu || input.instance?.public_url !== undefined)
      ctx.feishu.configure(settings.integrations().feishu);
    return c.json(updated);
  });
  app.post('/settings/test-feishu', async (c) => {
    const error = await ctx.feishu.checkCredentials();
    if (error) throw Errors.validation(error);
    return c.json({ ok: true });
  });
  app.post('/settings/test-llm', async (c) => c.json(await ctx.llmRouter.testConnection()));
  return app;
}
