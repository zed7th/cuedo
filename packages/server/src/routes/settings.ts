import { Hono } from 'hono';
import { UpdateAppSettingsRequestSchema } from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import {
  assertHumanAuth,
  createRequireAuthMiddleware,
  getAuth,
  type AppEnv,
} from '../middleware/auth.ts';
import { parseJsonBody } from './validation.ts';

/** 注册实例运行配置（环境变量优先覆盖 + 密钥脱敏）与 LLM 连通性测试路由 */
export function createSettingsRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  /** GET /api/v1/settings：获取运行配置脱敏视图与 env_overridden 标记 */
  app.get('/settings', requireAuth, (c) => {
    const auth = getAuth(c);
    assertHumanAuth(auth);
    return c.json(ctx.settings.getView());
  });

  /** PATCH /api/v1/settings：更新未被环境变量锁定的运行配置项 */
  app.patch('/settings', requireAuth, async (c) => {
    const auth = getAuth(c);
    assertHumanAuth(auth);
    const input = await parseJsonBody(c, UpdateAppSettingsRequestSchema);
    const updated = ctx.settings.update(input);
    return c.json(updated);
  });

  /** POST /api/v1/settings/test-llm：探测当前 LLM 配置连通性 */
  app.post('/settings/test-llm', requireAuth, async (c) => {
    const auth = getAuth(c);
    assertHumanAuth(auth);
    const result = await ctx.llmRouter.testConnection();
    return c.json(result);
  });

  return app;
}
