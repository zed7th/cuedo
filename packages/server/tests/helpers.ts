import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.ts';
import type { CreateAppContextOptions } from '../src/context.ts';

export interface TestServerHandle {
  app: ReturnType<typeof createApp>['app'];
  ctx: ReturnType<typeof createApp>['ctx'];
  dataDir: string;
  cleanup: () => void;
}

/** 创建带独立内存 SQLite 与临时 Blob 目录的隔离测试应用 */
export function createTestServer(
  overrides: Partial<CreateAppContextOptions> = {},
): TestServerHandle {
  const dataDir = mkdtempSync(join(tmpdir(), 'cuedo-server-test-'));
  const { app, ctx } = createApp({
    dbPath: ':memory:',
    dataDir,
    enableBackgroundWorkers: false,
    env: {},
    ...overrides,
  });

  return {
    app,
    ctx,
    dataDir,
    cleanup: () => {
      ctx.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** 从 Set-Cookie 响应头提取 Cookie 键值对（用于后续请求模拟浏览器会话） */
export function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return '';
  return setCookie.split(';')[0] ?? '';
}

/** 快捷发送 JSON 请求 */
export async function reqJson(
  app: TestServerHandle['app'],
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    token?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  return app.request(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

/** 快捷完成首次初始化并返回管理员 Cookie、Actor 与默认空间 */
export async function setupAdmin(
  app: TestServerHandle['app'],
  overrides: {
    handle?: string;
    name?: string;
    password?: string;
    initial_space_name?: string;
    initial_space_slug?: string;
  } = {},
) {
  const res = await reqJson(app, '/api/v1/auth/setup', {
    method: 'POST',
    body: {
      handle: overrides.handle ?? 'zed',
      name: overrides.name ?? 'Zed',
      password: overrides.password ?? 'password123',
      initial_space_name: overrides.initial_space_name ?? 'Inbox',
      initial_space_slug: overrides.initial_space_slug ?? 'inbox',
    },
  });
  const cookie = extractSessionCookie(res);
  const data = (await res.json()) as {
    actor: { id: string; handle: string; name: string };
    space: { id: string; slug: string; name: string };
  };
  return { res, cookie, actor: data.actor, space: data.space };
}
