import { Hono } from 'hono';
import { CommandRequestSchema } from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  resolveSpaceOrThrow,
  type AppEnv,
} from '../middleware/auth.ts';
import { parseJsonBody } from './validation.ts';

/** 注册无状态自然语言命令路由（POST /api/v1/spaces/:spaceId/command） */
export function createCommandRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  app.post('/spaces/:spaceId/command', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);
    const input = await parseJsonBody(c, CommandRequestSchema);

    const response = await ctx.llmRouter.executeCommand(
      space,
      auth.actor.id,
      auth.actor.handle,
      input,
    );
    return c.json(response);
  });

  return app;
}
