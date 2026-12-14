import { afterEach, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AppSettingsViewSchema,
  AuthMeResponseSchema,
  InstanceMembersResponseSchema,
} from '@cuedo/shared';
import { actors } from '../src/db/schema.ts';
import { createDatabase } from '../src/db/index.ts';
import {
  createTestServer,
  reqJson,
  extractSessionCookie,
  setupAdmin,
  type TestServerHandle,
} from './helpers.ts';

let server: TestServerHandle;
afterEach(() => server?.cleanup());
const prefix = '/api/v1';
const root = prefix + '/settings';

test('实例管理仅接受管理员会话，空间 Owner 与管理员的个人令牌均无权修改', async () => {
  server = createTestServer();
  const { app } = server;
  const admin = await setupAdmin(app);
  const post = (path: string, body: unknown, cookie = admin.cookie) =>
    reqJson(app, prefix + path, { method: 'POST', cookie, body });
  const invite = await post('/spaces/inbox/invites', { role: 'owner' });
  const { token } = ((await invite.json()) as { invite: { token: string } }).invite;
  const joined = await post(
    '/invites/' + token + '/accept',
    { name: '李明', handle: 'ming', password: 'local-password' },
    '',
  );
  expect(joined.status).toBeLessThan(300);
  const cookie = extractSessionCookie(joined);
  const me = async (c: string) =>
    AuthMeResponseSchema.parse(await (await reqJson(app, prefix + '/auth/me', { cookie: c })).json());
  const member = await me(cookie);
  expect(member.instance_role).toBe('member');
  expect(member.spaces[0]?.my_role).toBe('owner');
  expect((await me(admin.cookie)).instance_role).toBe('admin');
  const issued = await post('/tokens', {
    name: '本地终端',
    actor_id: admin.actor.id,
    allowed_space_ids: null,
  });
  expect(issued.status).toBe(201);
  const personal = ((await issued.json()) as { plain_token: string }).plain_token;
  for (const credentials of [{ cookie }, { token: personal }]) {
    for (const [path, method] of [
      ['', 'GET'],
      ['/members', 'GET'],
      ['/test-feishu', 'POST'],
      ['/test-llm', 'POST'],
      ['', 'PATCH'],
      ['/members/' + member.actor.id, 'PATCH'],
    ] as const) {
      const result = await reqJson(app, root + path, {
        method,
        ...credentials,
        body: method === 'GET' ? undefined : {},
      });
      expect(result.status).toBe(403);
    }
  }
  expect((await reqJson(app, prefix + '/me/connections', { cookie })).status).toBe(200);
  const role = (id: string, instance_role: string, c = admin.cookie) =>
    reqJson(app, root + '/members/' + id, { method: 'PATCH', cookie: c, body: { instance_role } });
  expect((await role(admin.actor.id, 'member')).status).toBe(409);
  expect((await role(member.actor.id, 'owner')).status).toBe(400);
  expect((await role('missing', 'admin')).status).toBe(404);
  const agent = await post('/actors/agents', { handle: 'testbot', name: '示例' });
  expect(agent.status).toBe(201);
  const { actor } = (await agent.json()) as { actor: { id: string } };
  expect((await role(actor.id, 'admin')).status).toBe(404);
  const promoted = await role(member.actor.id, 'admin');
  expect(promoted.status).toBe(200);
  const list = InstanceMembersResponseSchema.parse(await promoted.json());
  expect(list.members).toHaveLength(2);
  expect((await reqJson(app, root, { cookie })).status).toBe(200);
  expect((await role(admin.actor.id, 'member', cookie)).status).toBe(200);
  expect((await reqJson(app, root, { cookie: admin.cookie })).status).toBe(403);
  expect((await me(admin.cookie)).spaces[0]?.my_role).toBe('owner');
  expect((await role(member.actor.id, 'member', cookie)).status).toBe(409);
});

test('旧库首次迁移只提升最早的人类，重启后保留角色交接', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cuedo-role-'));
  const file = join(dir, 'test.db');
  try {
    const old = new Database(file);
    old.exec(`CREATE TABLE actors(id TEXT PRIMARY KEY,handle TEXT UNIQUE,name TEXT,kind TEXT,description TEXT,owner_id TEXT,password_hash TEXT,created_at TEXT);
      INSERT INTO actors(id,handle,name,kind,created_at) VALUES
      ('a','bot','机器人','agent','2020-01-01'),
      ('c','later','小李','human','2024-01-01'),
      ('b','first','小林','human','2021-01-01');`);
    old.close();
    const first = createDatabase(file);
    try {
      expect(
        first.db
          .select({ id: actors.id, role: actors.instanceRole })
          .from(actors)
          .orderBy(actors.id)
          .all(),
      ).toEqual([
        { id: 'a', role: 'member' },
        { id: 'b', role: 'admin' },
        { id: 'c', role: 'member' },
      ]);
      first.sqlite.exec(
        "UPDATE actors SET instance_role=CASE WHEN id='c' THEN 'admin' ELSE 'member' END",
      );
    } finally {
      first.sqlite.close();
    }
    const reopened = createDatabase(file);
    try {
      expect(reopened.sqlite.query("SELECT id FROM actors WHERE instance_role='admin'").all()).toEqual([
        { id: 'c' },
      ]);
    } finally {
      reopened.sqlite.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OIDC 只读，外部身份配置不暴露密钥，飞书环境变量锁定覆盖表单', async () => {
  const env = {
    CUEDO_PUBLIC_URL: 'https://team.example.test',
    CUEDO_OIDC_ISSUER: 'https://account.example.test/team',
    CUEDO_OIDC_CLIENT_ID: 'web',
    CUEDO_OIDC_CLIENT_SECRET: 'oidc-test-value',
    CUEDO_FEISHU_APP_ID: 'cli_local',
    CUEDO_FEISHU_APP_SECRET: 'local-test-value',
    CUEDO_FEISHU_ENABLED: 'true',
  };
  server = createTestServer({ env });
  const { app } = server;
  const { cookie } = await setupAdmin(app);
  const patch = (body: unknown) => reqJson(app, root, { method: 'PATCH', cookie, body });
  expect((await patch({ oidc: { issuer: 'https://ignored.example.test' } })).status).toBe(400);
  const res = await patch({
    feishu: { enabled: false, app_id: 'ignored', app_secret: 'new-value', tenant_key: 'team' },
  });
  expect(res.status).toBe(200);
  const raw = await res.text();
  for (const key of [env.CUEDO_OIDC_CLIENT_SECRET, env.CUEDO_FEISHU_APP_SECRET, 'new-value'])
    expect(raw).not.toContain(key);
  const view = AppSettingsViewSchema.parse(JSON.parse(raw));
  expect(view.feishu).toMatchObject({
    enabled: true,
    app_id: 'cli_local',
    has_app_secret: true,
    tenant_key: 'team',
  });
  expect(view.env_overridden['feishu.app_secret']).toBe(true);
  expect(view.oidc).toMatchObject({
    issuer: env.CUEDO_OIDC_ISSUER,
    issue: null,
    callback_url: env.CUEDO_PUBLIC_URL + '/api/v1/auth/oidc/callback',
  });
});

test('未配置环境变量时，飞书配置事务回滚、凭据校验与重启生效，OIDC 仍须显式配置站点源', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cuedo-integrations-'));
  try {
    const dbPath = join(dir, 'test.db');
    const seen: string[] = [];
    const fetchFn = async (input: Request | string | URL, init?: RequestInit) => {
      expect(String(input)).toBe(
        'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
      );
      const { app_secret } = JSON.parse(String(init?.body));
      seen.push(app_secret);
      return Response.json({ code: 0, tenant_access_token: 'test-token', expire: 3600 });
    };
    const options = {
      dbPath,
      env: {
        CUEDO_OIDC_ISSUER: 'https://sign.example.test',
        CUEDO_OIDC_CLIENT_ID: 'web',
        CUEDO_OIDC_CLIENT_SECRET: 'test-value',
      },
      fetchFn: fetchFn as typeof fetch,
    };
    server = createTestServer(options);
    const { cookie } = await setupAdmin(server.app);
    const patch = (body: unknown) => reqJson(server.app, root, { method: 'PATCH', cookie, body });
    const config = { enabled: true, app_id: 'cli_team', app_secret: 'test-secret' };
    expect((await patch({ feishu: config })).status).toBe(400);
    expect(server.ctx.settings.get('feishu.app_id')).toBe('');
    const res = await patch({ instance: { public_url: 'https://team.example.test' }, feishu: config });
    expect(res.status).toBe(200);
    const data = AppSettingsViewSchema.parse(await res.json());
    expect(data.oidc.callback_url).toBeNull();
    expect(data.feishu.callback_url).toBe('https://team.example.test/api/v1/auth/feishu/callback');
    expect((await patch({ feishu: { app_id: 'cli_other' } })).status).toBe(400);
    const check = () =>
      reqJson(server.app, root + '/test-feishu', { cookie, method: 'POST', body: {} });
    expect((await check()).status).toBe(200);
    expect((await patch({ feishu: { app_secret: 'changed' } })).status).toBe(200);
    server.cleanup();
    server = createTestServer(options);
    expect((await check()).status).toBe(200);
    expect(seen).toEqual(['test-secret', 'changed']);
    expect((await patch({ feishu: { enabled: false, app_secret: null } })).status).toBe(200);
    expect((await check()).status).toBe(400);
    expect(server.ctx.settings.get('feishu.app_secret')).toBe('');
  } finally {
    server?.ctx.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
