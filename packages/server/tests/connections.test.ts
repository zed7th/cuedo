import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { eq } from 'drizzle-orm';
import {
  MyConnectionsSchema,
  type StartAuthorization,
  type AuthorizationResponse,
} from '@cuedo/shared';
import { identities, inviteLinks } from '../src/db/schema.ts';
import {
  createTestServer,
  extractSessionCookie,
  reqJson,
  setupAdmin,
  type TestServerHandle,
} from './helpers.ts';

const origin = 'https://tasks.example.test';
const issuer = 'https://account.example.test/team';
const env = {
  CUEDO_PUBLIC_URL: origin,
  CUEDO_OIDC_ISSUER: issuer,
  CUEDO_OIDC_CLIENT_ID: 'testclient',
  CUEDO_OIDC_CLIENT_SECRET: 'testsecret',
};
let server: TestServerHandle;
afterEach(() => server?.cleanup());

/** 使用真实签名与公开密钥走完协议库的签名校验，全程不出网。 */
async function provider(method = 'client_secret_basic') {
  const key = await generateKeyPair('RS256');
  const other = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(key.publicKey)), kid: 'key', alg: 'RS256', use: 'sig' };
  let nonce = '',
    challenge = '',
    sub = 'user-one',
    failure = '',
    exchanges = 0;
  const mock = async (url: string | Request | URL, init?: RequestInit) => {
    const address = String(url);
    if (address === issuer + '/.well-known/openid-configuration')
      return Response.json({
        issuer,
        authorization_endpoint: issuer + '/authorize',
        token_endpoint: issuer + '/token',
        jwks_uri: issuer + '/jwks',
        response_types_supported: ['code'],
        id_token_signing_alg_values_supported: ['RS256'],
        subject_types_supported: ['public'],
        code_challenge_methods_supported: ['S256'],
      });
    if (address === issuer + '/jwks') return Response.json({ keys: [jwk] });
    if (address !== issuer + '/token') throw Error('请求地址不符合预期');
    const body = new URLSearchParams(String(init?.body));
    expect(body.get('redirect_uri')).toBe(origin + '/api/v1/auth/oidc/callback');
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('ok');
    expect(createHash('sha256').update(body.get('code_verifier')!).digest('base64url')).toBe(challenge);
    if (method === 'client_secret_basic') {
      expect(new Headers(init?.headers).get('Authorization')).toBe(
        'Basic ' + btoa('testclient:testsecret'),
      );
    } else {
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      expect(body.get('client_id')).toBe('testclient');
      expect(body.get('client_secret')).toBe(method === 'none' ? null : 'testsecret');
    }
    exchanges++;
    const signed = await new SignJWT({
      nonce: failure === 'nonce' ? 'incorrect' : nonce,
      name: '登录用户',
      email: 'same@example.test',
    })
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime(failure === 'expiry' ? 1 : '5m')
      .setIssuer(failure === 'issuer' ? 'https://other.example.test' : issuer)
      .setAudience(failure === 'audience' ? 'other' : env.CUEDO_OIDC_CLIENT_ID)
      .setProtectedHeader({ alg: 'RS256', kid: 'key' })
      .sign(failure === 'signature' ? other.privateKey : key.privateKey);
    return Response.json({
      access_token: 'unused',
      token_type: 'Bearer',
      id_token: signed,
      expires_in: 300,
    });
  };
  server = createTestServer({
    env: {
      ...env,
      CUEDO_OIDC_CLIENT_AUTH: method,
      CUEDO_OIDC_CLIENT_SECRET: method === 'none' ? '' : env.CUEDO_OIDC_CLIENT_SECRET,
    },
    fetchFn: mock as typeof fetch,
  });
  const { app } = server;
  const admin = await setupAdmin(app);
  async function start(input: StartAuthorization, cookie?: string) {
    const begin = await reqJson(app, '/api/v1/auth/start', { method: 'POST', body: input, cookie });
    expect(begin.status).toBe(200);
    const url = new URL(((await begin.json()) as AuthorizationResponse).url);
    expect(url.origin + url.pathname).toBe(issuer + '/authorize');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('client_id')).toBe(env.CUEDO_OIDC_CLIENT_ID);
    expect(url.href).not.toContain(env.CUEDO_OIDC_CLIENT_SECRET);
    nonce = url.searchParams.get('nonce')!;
    challenge = url.searchParams.get('code_challenge')!;
    const proof = extractSessionCookie(begin);
    expect(begin.headers.get('set-cookie')).toContain('HttpOnly');
    const state = url.searchParams.get('state')!;
    return (options: { state?: string; proof?: string; session?: string; code?: string } = {}) =>
      reqJson(
        app,
        '/api/v1/auth/oidc/callback?state=' +
          (options.state ?? state) +
          '&code=' +
          (options.code ?? 'ok'),
        { cookie: [options.session ?? cookie, options.proof ?? proof].filter(Boolean).join('; ') },
      );
  }
  return {
    app,
    admin,
    start,
    as: (v: string) => (sub = v),
    fail: (v: string) => (failure = v),
    exchanges: () => exchanges,
  };
}
function session(res: Response) {
  return res.headers
    .getSetCookie()
    .find((v) => v.startsWith('cuedo_session='))
    ?.split(';')[0];
}
const login = { intent: 'login', provider: 'oidc' } as const;
const link = { intent: 'link', provider: 'oidc' } as const;

test('OIDC 绑定校验浏览器、账号、state 与一次性回调，登录只按发行方和 sub 匹配', async () => {
  const p = await provider();
  const bind = await p.start(link, p.admin.cookie);
  expect((await bind({ state: 'wrong' })).headers.get('location')).toContain('expired');
  expect((await bind({ proof: 'cuedo_authorization=unrelated' })).headers.get('location')).toContain(
    'expired',
  );
  expect(p.exchanges()).toBe(0);
  const bound = await bind();
  expect(bound.headers.get('location')).toBe('/cue?connection=oidc_linked');
  expect(session(bound)).toBeUndefined();
  expect((await bind()).headers.get('location')).toContain('expired');
  const info = await reqJson(p.app, '/api/v1/me/connections', { cookie: p.admin.cookie });
  expect(MyConnectionsSchema.parse(await info.json()).oidc.linked).toBe(true);
  const auth = await (await p.start({ ...login, return_to: '/spaces/inbox?item=42' }))();
  expect(auth.headers.get('location')).toBe('/spaces/inbox?item=42');
  expect(session(auth)).toBeTruthy();
  const me = await reqJson(p.app, '/api/v1/auth/me', { cookie: session(auth) });
  expect(await me.json()).toMatchObject({ actor: { id: p.admin.actor.id } });
  const redirected = await (await p.start({ ...login, return_to: '//other.example.test' }))();
  expect(redirected.headers.get('location')).toBe('/cue');
  p.as('same-email-other-id');
  const denied = await (await p.start(login))();
  expect(denied.headers.get('location')).toContain('unlinked');
  expect(session(denied)).toBeUndefined();
  expect(
    (
      await reqJson(p.app, '/api/v1/me/connections/disconnect', {
        cookie: p.admin.cookie,
        method: 'POST',
        body: { provider: 'oidc' },
      })
    ).status,
  ).toBe(200);
  expect(server.ctx.db.select().from(identities).all()).toHaveLength(0);
});

test('OIDC 非法签名、错误 nonce、发行方、受众和过期令牌均不能建立绑定', async () => {
  const p = await provider();
  for (const failure of ['signature', 'nonce', 'issuer', 'audience', 'expiry']) {
    p.fail(failure);
    const res = await (await p.start(link, p.admin.cookie))();
    expect(res.headers.get('location')).toBe('/cue?connection=invalid');
    expect(session(res)).toBeUndefined();
  }
  expect(p.exchanges()).toBe(5);
  expect(server.ctx.db.select().from(identities).all()).toHaveLength(0);
  expect(
    (await (await p.start(link, p.admin.cookie))({ session: '' })).headers.get('location'),
  ).toContain('expired');
});

test('OIDC 邀请加入限制空间与次数，禁止覆盖同名用户和移除唯一登录方式', async () => {
  const p = await provider();
  const invite = async () => {
    const res = await reqJson(p.app, '/api/v1/spaces/inbox/invites', {
      cookie: p.admin.cookie,
      method: 'POST',
      body: { max_uses: 1 },
    });
    return ((await res.json()) as { invite: { token: string } }).invite.token;
  };
  const join = {
    intent: 'join' as const,
    provider: 'oidc' as const,
    invite_token: await invite(),
    handle: 'zed',
    name: '周一',
  };
  const taken = await (await p.start(join))();
  expect(taken.headers.get('location')).toContain('taken');
  join.handle = 'zhou';
  const result = await (await p.start(join))();
  expect(result.headers.get('location')).toBe('/spaces/inbox');
  const cookie = session(result);
  expect(cookie).toBeTruthy();
  expect(await (await reqJson(p.app, '/api/v1/auth/me', { cookie })).json()).toMatchObject({
    actor: { handle: 'zhou' },
    instance_role: 'member',
    spaces: [{ slug: 'inbox', my_role: 'member' }],
  });
  expect(
    (
      await reqJson(p.app, '/api/v1/me/connections/disconnect', {
        cookie,
        method: 'POST',
        body: { provider: 'oidc' },
      })
    ).status,
  ).toBe(403);
  expect((await reqJson(p.app, '/api/v1/auth/start', { method: 'POST', body: join })).status).toBe(400);
  expect(session(await (await p.start(login))())).toBeTruthy();
  p.as('second');
  join.handle = 'second';
  join.invite_token = await invite();
  const finish = await p.start(join);
  server.ctx.db
    .update(inviteLinks)
    .set({ revokedAt: new Date().toISOString() })
    .where(eq(inviteLinks.token, join.invite_token))
    .run();
  expect((await finish()).headers.get('location')).toContain('connection=invite');
  expect(server.ctx.db.select().from(identities).all()).toHaveLength(1);
});

test('未配置第三方应用时保留密码登录，跨站请求和缺失会话无法开启绑定', async () => {
  server = createTestServer();
  const { app } = server;
  const { cookie } = await setupAdmin(app);
  expect(await (await reqJson(app, '/api/v1/auth/providers')).json()).toMatchObject({
    oidc: false,
    feishu: false,
  });
  expect((await reqJson(app, '/api/v1/auth/start', { method: 'POST', body: login })).status).toBe(400);
  expect((await reqJson(app, '/api/v1/auth/start', { method: 'POST', body: link })).status).toBe(401);
  expect(
    (
      await reqJson(app, '/api/v1/auth/start', {
        method: 'POST',
        body: link,
        cookie,
        headers: { Origin: 'https://other.example.test' },
      })
    ).status,
  ).toBe(403);
});

for (const method of ['client_secret_post', 'none']) {
  test('OIDC ' + method + ' 客户端按约定交换授权码并返回邀请页', async () => {
    const p = await provider(method);
    expect((await (await p.start(link, p.admin.cookie))()).headers.get('location')).toBe(
      '/cue?connection=oidc_linked',
    );
    const result = await (await p.start({ ...login, return_to: '/invite/invitation-123' }))();
    expect(result.headers.get('location')).toBe('/invite/invitation-123');
    expect(session(result)).toBeTruthy();
  });
}
