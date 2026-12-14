import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { CliLoginStartSchema, CliLoginOptionsSchema, CliPollResponseSchema } from '@cuedo/shared';
import { runCli } from '../../cli/src/program.ts';
import { loadStoredConfig, resolveConfig, saveStoredConfig } from '../../cli/src/config.ts';
import { createTestServer, reqJson, setupAdmin, type TestServerHandle } from './helpers.ts';

let server: TestServerHandle;
let admin: Awaited<ReturnType<typeof setupAdmin>>;

beforeEach(async () => {
  server = createTestServer();
  admin = await setupAdmin(server.app);
});
afterEach(() => {
  setSystemTime();
  server.cleanup();
});

const path = '/api/v1/auth/cli/';
function post(endpoint: string, body: unknown, cookie?: string) {
  return reqJson(server.app, path + endpoint, { method: 'POST', cookie, body });
}
async function start() {
  const res = await post('start', {});
  expect(res.headers.get('cache-control')).toBe('no-store');
  return CliLoginStartSchema.parse(await res.json());
}
async function poll(device_code: string) {
  return CliPollResponseSchema.parse(await (await post('poll', { device_code })).json());
}
async function createAgent() {
  const res = await reqJson(server.app, '/api/v1/actors/agents', {
    cookie: admin.cookie,
    method: 'POST',
    body: { name: '助手', handle: 'code' },
  });
  const { actor } = (await res.json()) as { actor: { id: string } };
  await reqJson(server.app, '/api/v1/spaces/inbox/members', {
    cookie: admin.cookie,
    method: 'POST',
    body: { actor_id: actor.id, role: 'member' },
  });
  return actor.id;
}

test('CLI 通过浏览器选择 Agent，保存登录，再次读取身份并吊销当前凭据', async () => {
  const agent = await createAgent();
  const config = join(server.dataDir, 'cli.json');
  const env = { CUEDO_CONFIG_PATH: config };
  let secret = '';
  async function execute(...args: string[]) {
    let stdout = '',
      stderr = '';
    const exit = await runCli(['bun', 'cuedo', ...args, '--json'], {
      env,
      stdout: (v) => {
        stdout += v;
      },
      stderr: (v) => {
        stderr += v;
      },
      fetchImpl: (async (url: string, init: RequestInit) => {
        if (url.endsWith('/poll')) {
          const { user_code, verification_uri } = JSON.parse(stderr);
          expect(verification_uri).toBe('https://demo.test/cli/authorize');
          secret = JSON.parse(String(init.body)).device_code;
          expect(new Headers(init.headers).has('authorization')).toBe(false);
          const verify = await post(
            'verify',
            { user_code: user_code.toLowerCase().replace('-', '') },
            admin.cookie,
          );
          const choices = CliLoginOptionsSchema.parse(await verify.json());
          expect(choices.identities.find((i) => i.actor.id === agent)?.spaces).toMatchObject([
            { slug: 'inbox' },
          ]);
          const decision = await post(
            'decision',
            { user_code, decision: 'approve', actor_id: agent, space_ids: [admin.space.id] },
            admin.cookie,
          );
          expect(await decision.json()).toEqual({ ok: true });
        }
        return server.app.request(url, init);
      }) as typeof fetch,
    });
    expect(exit).toBe(0);
    expect(stdout + stderr).not.toContain('cd_');
    if (secret) expect(stdout + stderr).not.toContain(secret);
    return JSON.parse(stdout);
  }
  const logged = await execute('login', 'https://demo.test/', '--no-browser');
  expect(logged).toMatchObject({ actor: { handle: 'code', kind: 'agent' }, space: 'inbox' });
  expect(statSync(config).mode & 0o777).toBe(0o600);
  const { token } = loadStoredConfig(config);
  expect(token).toStartWith('cd_');
  expect(resolveConfig({ url: 'https://other.test' }, env).token).toBeUndefined();
  expect(await execute('me')).toMatchObject({ actor: logged.actor, spaces: ['inbox'] });
  expect(await execute('logout')).toMatchObject({ revoked: true });
  expect(loadStoredConfig(config)).toEqual({ url: 'https://demo.test', space: 'inbox' });
  expect((await reqJson(server.app, '/api/v1/auth/me', { token })).status).toBe(401);
  expect((await reqJson(server.app, '/api/v1/auth/me', { cookie: admin.cookie })).status).toBe(200);
});

test('登录短码仅限同站会话确认，授权不可重放，个人令牌不能扩大空间权限', async () => {
  const { cookie, actor, space } = admin;
  await reqJson(server.app, '/api/v1/spaces', {
    method: 'POST',
    cookie,
    body: { slug: 'other', name: '另一个空间' },
  });
  const { user_code, device_code } = await start();
  const grant = { user_code, decision: 'approve', actor_id: actor.id, space_ids: [space.id] };
  expect((await post('verify', { user_code })).status).toBe(401);
  expect(
    (
      await reqJson(server.app, path + 'decision', {
        method: 'POST',
        cookie,
        body: grant,
        headers: { origin: 'https://other.test' },
      })
    ).status,
  ).toBe(403);
  expect((await post('decision', { ...grant, space_ids: [] }, cookie)).status).toBe(400);
  expect((await post('decision', { ...grant, space_ids: ['other'] }, cookie)).status).toBe(403);
  expect((await post('decision', { ...grant, actor_id: 'someone-else' }, cookie)).status).toBe(403);
  expect(await poll(device_code)).toEqual({ status: 'pending' });
  expect((await post('decision', grant, cookie)).status).toBe(200);
  expect((await post('decision', grant, cookie)).status).toBe(400);
  expect(await (await reqJson(server.app, '/api/v1/tokens', { cookie })).json()).toEqual({
    tokens: [],
  });
  const approved = await poll(device_code);
  expect(approved.status).toBe('approved');
  if (approved.status !== 'approved') throw Error('未签发令牌');
  expect(await poll(device_code)).toEqual({ status: 'expired' });
  const { token } = approved;
  expect((await reqJson(server.app, '/api/v1/spaces/other', { token })).status).toBe(403);
  expect(
    (
      await reqJson(server.app, '/api/v1/tokens', {
        method: 'POST',
        token,
        body: { actor_id: actor.id, allowed_space_ids: null, name: '其他' },
      })
    ).status,
  ).toBe(403);
  expect(
    (await reqJson(server.app, path + 'verify', { method: 'POST', token, body: { user_code } }))
      .status,
  ).toBe(403);
  expect((await post('logout', {}, cookie)).status).toBe(403);
});

test('拒绝、过期和领取前移出空间均不会签发登录凭据', async () => {
  const { cookie, space } = admin;
  const a = await start();
  expect(
    (await post('decision', { user_code: a.user_code, decision: 'deny' }, cookie)).status,
  ).toBe(200);
  expect(await poll(a.device_code)).toEqual({ status: 'denied' });
  const agent = await createAgent();
  const b = await start();
  await post(
    'decision',
    { user_code: b.user_code, decision: 'approve', actor_id: agent, space_ids: [space.id] },
    cookie,
  );
  await reqJson(server.app, '/api/v1/spaces/inbox/members/' + agent, { method: 'DELETE', cookie });
  expect((await post('poll', { device_code: b.device_code })).status).toBe(403);
  const c = await start();
  setSystemTime(Date.now() + (c.expires_in + 1) * 1000);
  expect((await post('verify', { user_code: c.user_code }, cookie)).status).toBe(400);
  expect(await poll(c.device_code)).toEqual({ status: 'expired' });
  expect(await (await reqJson(server.app, '/api/v1/tokens', { cookie })).json()).toEqual({
    tokens: [],
  });
});

test('退出时网络不可用保留本地登录，显式本地退出不触碰环境变量令牌', async () => {
  const config = join(server.dataDir, 'config.json');
  const env = { CUEDO_CONFIG_PATH: config, CUEDO_TOKEN: 'independent' };
  saveStoredConfig({ url: 'https://cli.test', token: 'saved', browserLogin: true }, config);
  const requests: string[] = [];
  const execute = (...args: string[]) =>
    runCli(['bun', 'cuedo', ...args], {
      env,
      stdout: () => {},
      stderr: () => {},
      fetchImpl: (async (_url: string, init: RequestInit): Promise<Response> => {
        requests.push(new Headers(init.headers).get('authorization') ?? '');
        throw new Error('测试离线');
      }) as typeof fetch,
    });
  expect(await execute('logout')).toBe(1);
  expect(loadStoredConfig(config).token).toBe('saved');
  expect(await execute('logout', '--local')).toBe(0);
  expect(requests).toEqual(['Bearer saved']);
  expect(loadStoredConfig(config).token).toBeUndefined();
  expect(resolveConfig({}, env).token).toBe('independent');
});

test('浏览器短码校验限制单个账号的尝试频率', async () => {
  const { user_code } = await start();
  for (let i = 0; i < 20; i++) {
    expect((await post('verify', { user_code }, admin.cookie)).status).toBe(200);
  }
  expect((await post('verify', { user_code }, admin.cookie)).status).toBe(429);
  setSystemTime(Date.now() + 61000);
  expect((await post('verify', { user_code }, admin.cookie)).status).toBe(200);
});
