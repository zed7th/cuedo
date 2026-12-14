import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { Hono } from 'hono';
import {
  createAppContext,
  type AppContext,
  type CreateAppContextOptions,
} from './context.ts';
import { AppError, buildErrorPayload } from './errors.ts';
import { createMcpRoutes } from './mcp/server.ts';
import type { AppEnv } from './middleware/auth.ts';
import { createActorRoutes } from './routes/actors.ts';
import { createAttachmentRoutes } from './routes/attachments.ts';
import { createAuthRoutes } from './routes/auth.ts';
import { createCliAuthRoutes } from './routes/cli-auth.ts';
import { createCommentRoutes } from './routes/comments.ts';
import { createConnectionRoutes } from './routes/connections.ts';
import { createCommandRoutes } from './routes/command.ts';
import { createGitRoutes } from './routes/git.ts';
import { createItemRoutes } from './routes/items.ts';
import { createSettingsRoutes } from './routes/settings.ts';
import { createSpaceRoutes } from './routes/spaces.ts';
import { createStreamRoutes } from './routes/stream.ts';
import { createWebhookRoutes } from './routes/webhooks.ts';

/** 常见静态资源扩展名到 MIME 类型映射 */
const STATIC_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

/** 探测可用的前端静态产物目录（优先 CUEDO_STATIC_DIR，其次 Monorepo 相对路径 packages/web/dist） */
function resolveStaticDir(explicitDir?: string): string | null {
  const candidates = [
    explicitDir,
    import.meta.dir ? resolve(import.meta.dir, '../../web/dist') : undefined,
    resolve(process.cwd(), 'packages/web/dist'),
  ].filter((p): p is string => Boolean(p && p.trim().length > 0));

  for (const dir of candidates) {
    const abs = resolve(dir);
    if (existsSync(resolve(abs, 'index.html'))) {
      return abs;
    }
  }
  return null;
}

/** 构造完整 CueDo HTTP 应用（含 /api/v1/*、/mcp、统一错误处理与生产静态 SPA 托管） */
export function createApp(options: CreateAppContextOptions = {}): {
  app: Hono<AppEnv>;
  ctx: AppContext;
} {
  const ctx = createAppContext(options);
  const app = new Hono<AppEnv>();

  // 全局统一异常拦截，确保所有错误响应严格符合 ApiErrorResponseSchema
  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        buildErrorPayload(err.code, err.message, err.details),
        err.status,
      );
    }
    const message =
      err instanceof Error ? err.message : '服务器发生未预期错误';
    return c.json(buildErrorPayload('INTERNAL_ERROR', message), 500);
  });

  // 挂载全部 /api/v1 业务路由
  const api = new Hono<AppEnv>();
  api.route('/', createAuthRoutes(ctx));
  api.route('/auth/cli', createCliAuthRoutes(ctx));
  api.route('/', createConnectionRoutes(ctx));
  api.route('/', createSpaceRoutes(ctx));
  api.route('/', createActorRoutes(ctx));
  api.route('/', createItemRoutes(ctx));
  api.route('/', createCommentRoutes(ctx));
  api.route('/', createCommandRoutes(ctx));
  api.route('/', createAttachmentRoutes(ctx));
  api.route('/', createGitRoutes(ctx));
  api.route('/', createWebhookRoutes(ctx));
  api.route('/', createSettingsRoutes(ctx));
  api.route('/', createStreamRoutes(ctx));

  app.route('/api/v1', api);

  // 挂载 AI-Native Streamable HTTP MCP 服务端点（/mcp）
  app.route('/', createMcpRoutes(ctx));

  // 未匹配的 /api/* 与 /mcp 明确返回 404 JSON，不被 SPA fallback 吞掉
  app.all('/api/*', (c) =>
    c.json(buildErrorPayload('NOT_FOUND', '请求的 API 接口不存在'), 404),
  );
  app.all('/mcp/*', (c) =>
    c.json(buildErrorPayload('NOT_FOUND', '请求的 MCP 路径不存在'), 404),
  );

  // 生产模式自动托管静态资源与 SPA History Fallback
  const staticDir = resolveStaticDir(ctx.staticDir);
  if (staticDir) {
    const indexHtmlPath = resolve(staticDir, 'index.html');

    app.get('*', (c) => {
      const reqPath = c.req.path;
      const decodedPath = decodeURIComponent(reqPath).replace(/^\/+/, '');

      // 旧的安装命令不能把 SPA 页面交给命令行执行。
      if (decodedPath === 'install.sh' || decodedPath === 'install.ps1') return c.notFound();

      // 优先尝试直接命中静态构建产物（严防路径穿越）
      if (decodedPath && !decodedPath.includes('..')) {
        const candidate = resolve(staticDir, decodedPath);
        if (
          candidate.startsWith(`${staticDir}${sep}`) &&
          existsSync(candidate) &&
          statSync(candidate).isFile()
        ) {
          const ext = extname(candidate).toLowerCase();
          const mime =
            STATIC_MIME_TYPES[ext] ?? 'application/octet-stream';
          const isHashedAsset = decodedPath.startsWith('assets/');
          const body =
            typeof Bun !== 'undefined'
              ? Bun.file(candidate)
              : readFileSync(candidate);
          return new Response(body, {
            status: 200,
            headers: {
              'Content-Type': mime,
              'Cache-Control': isHashedAsset
                ? 'public, max-age=31536000, immutable'
                : 'public, max-age=300',
            },
          });
        }
      }

      // SPA History Fallback：非静态文件路由回落到 index.html
      const indexBody =
        typeof Bun !== 'undefined'
          ? Bun.file(indexHtmlPath)
          : readFileSync(indexHtmlPath);
      return new Response(indexBody, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        },
      });
    });
  } else {
    app.notFound((c) =>
      c.json(buildErrorPayload('NOT_FOUND', '请求的资源不存在'), 404),
    );
  }

  return { app, ctx };
}
