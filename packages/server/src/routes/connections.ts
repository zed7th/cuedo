import { and, desc, eq, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import * as oidc from 'openid-client';
import { ulid } from 'ulid';
import {
  CLI_AUTHORIZE_PATH,
  DisconnectRequestSchema,
  FeishuPreferencesSchema,
  StartAuthorizationSchema,
  type AuthProviders,
  type ConnectionProvider,
  type MyConnections,
  type StartAuthorization,
} from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import { constantTimeEqual, generateRandomBase64Url } from '../crypto.ts';
import {
  actors,
  identities,
  feishuDeliveries,
  inviteLinks,
  spaceMembers,
  spaces,
} from '../db/schema.ts';
import { Errors } from '../errors.ts';
import {
  createOptionalAuthMiddleware,
  createRequireAuthMiddleware,
  getAuth,
  type AppEnv,
} from '../middleware/auth.ts';
import { evaluateInviteValidity } from './spaces.ts';
import { parseJsonBody, writeSessionCookie } from './validation.ts';

const lifetime = 600;
const cookieName = 'cuedo_authorization';
const cookiePath = '/api/v1/auth';
interface Flow {
  feishu?: AppContext['integrations']['feishu'];
  request: StartAuthorization;
  proof: string;
  actorId?: string;
  nonce: string;
  verifier: string;
  expires: number;
}
interface Profile {
  tenantKey?: string | null;
  subject: string;
  name: string;
}

function sessionActor(c: Context<AppEnv>) {
  const auth = getAuth(c);
  if (auth.authType !== 'session' || auth.actor.kind !== 'human')
    throw Errors.forbidden('请使用本人浏览器会话管理绑定');
  return auth.actor.id;
}

function returnPath(candidate?: string) {
  if (candidate === CLI_AUTHORIZE_PATH) return candidate;
  if (candidate && /^\/invite\/[a-z0-9_-]+$/i.test(candidate)) return candidate;
  if (candidate && /^\/spaces\/[a-z0-9_-]+(?:\?item=[1-9]\d*)?$/i.test(candidate)) return candidate;
  return '/cue';
}

/** 外部登录只认发行方和稳定的 sub。未绑定的身份必须由本人绑定或持有效邀请加入。 */
export function createConnectionRoutes(ctx: AppContext) {
  const app = new Hono<AppEnv>();
  const { db, integrations: config } = ctx;
  const optional = createOptionalAuthMiddleware(db, ctx.settings);
  const required = createRequireAuthMiddleware(db, ctx.settings);
  const pending = new Map<string, Flow>();

  let discovery: Promise<oidc.Configuration> | undefined;
  let validUntil = 0;

  function requireJson(c: Context<AppEnv>) {
    const origin = c.req.header('origin');
    if (
      !/^application\/json(?:\s*;|$)/i.test(c.req.header('content-type') ?? '') ||
      (origin &&
        origin !== (config.publicUrl ?? config.feishu.publicUrl ?? new URL(c.req.url).origin)) ||
      c.req.header('sec-fetch-site') === 'cross-site'
    ) {
      throw Errors.forbidden('请从 CueDo 站点内发起此操作，检查 CUEDO_PUBLIC_URL');
    }
  }

  function discover() {
    if (!discovery || validUntil < Date.now()) {
      const { issuer, clientId, clientSecret, authMethod } = config.oidc;
      const auth =
        authMethod === 'none'
          ? oidc.None()
          : authMethod === 'client_secret_post'
            ? oidc.ClientSecretPost(clientSecret)
            : oidc.ClientSecretBasic(clientSecret);
      validUntil = Date.now() + 3600000;
      discovery = oidc
        .discovery(new URL(issuer), clientId, undefined, auth, {
          timeout: 10,
          [oidc.customFetch]: (url, init) => ctx.fetchFn(url, init),
          execute: [oidc.enableNonRepudiationChecks],
        })
        .then((client) => {
          const metadata = client.serverMetadata();
          if (
            metadata.issuer !== issuer ||
            !metadata.jwks_uri ||
            !metadata.token_endpoint ||
            !metadata.authorization_endpoint
          )
            throw Error('OIDC 元数据不完整');
          for (const endpoint of [
            metadata.authorization_endpoint,
            metadata.token_endpoint,
            metadata.jwks_uri,
          ]) {
            const target = new URL(endpoint);
            if (target.protocol !== 'https:' || target.username || target.password || target.hash)
              throw Error('OIDC 端点必须使用 HTTPS');
          }
          return client;
        })
        .catch(() => {
          discovery = undefined;
          throw Errors.validation('无法验证 OIDC 服务配置，请检查 Issuer 和网络连接');
        });
    }
    return discovery;
  }

  function binding(actorId: string, provider: ConnectionProvider) {
    return db
      .select()
      .from(identities)
      .where(and(eq(identities.provider, provider), eq(identities.actorId, actorId)))
      .get();
  }
  function passwordAvailable(actorId: string) {
    return !!db.select({ hash: actors.passwordHash }).from(actors).where(eq(actors.id, actorId)).get()
      ?.hash;
  }

  app.get('/auth/providers', (c) => {
    const result: AuthProviders = {
      oidc: !config.oidc.issue,
      oidc_name: config.oidc.name,
      feishu: !config.feishu.issue,
    };
    return c.json(result);
  });

  app.get('/me/connections', required, (c) => {
    const actorId = sessionActor(c);
    const account = binding(actorId, 'feishu');
    const last =
      account &&
      db
        .select()
        .from(feishuDeliveries)
        .where(eq(feishuDeliveries.identityId, account.id))
        .orderBy(desc(feishuDeliveries.updatedAt))
        .limit(1)
        .get();
    function info(provider: ConnectionProvider) {
      const identity = binding(actorId, provider);
      const settings = config[provider];
      const mismatch =
        identity &&
        (identity.issuer !== settings.issuer ||
          (provider === 'feishu' &&
            config.feishu.tenant &&
            identity.tenantKey !== config.feishu.tenant));
      return {
        linked: !!identity,
        name: identity?.name ?? null,
        callback_url: settings.callback,
        issue: settings.issue ?? (mismatch ? '服务已更换，请先解除原绑定。' : null),
      };
    }
    const result: MyConnections = {
      oidc: { ...info('oidc'), can_disconnect: passwordAvailable(actorId) },
      feishu: {
        ...info('feishu'),
        preferences: {
          mentions: account?.mentions ?? true,
          cue: account?.cue ?? true,
          assignments: account?.assignments ?? false,
        },
        last_delivery: last ? { status: last.status, at: last.updatedAt, error: last.error } : null,
      },
    };
    c.header('Cache-Control', 'no-store');
    return c.json(result);
  });

  app.post('/auth/start', optional, async (c) => {
    requireJson(c);
    const request = await parseJsonBody(c, StartAuthorizationSchema);
    const { provider } = request;
    const current = c.get('auth');
    const actorId = request.intent === 'link' ? sessionActor(c) : undefined;
    if (request.intent !== 'link' && current)
      throw Errors.conflict('当前账号已登录，请在设置中绑定身份');
    if (actorId && binding(actorId, provider)) throw Errors.conflict('请先解除当前绑定');
    const { callback, issue } = config[provider];
    if (issue || !callback) throw Errors.validation(issue ?? '尚未设置回调地址');
    if (request.intent === 'join') {
      const invite = db
        .select()
        .from(inviteLinks)
        .where(eq(inviteLinks.token, request.invite_token))
        .get();
      const check = evaluateInviteValidity(invite);
      if (!check.valid) throw Errors.validation(check.reason ?? '邀请已失效');
    }
    const now = Date.now();
    for (const [key, record] of pending) if (record.expires <= now) pending.delete(key);
    if (pending.size >= 512) throw Errors.validation('授权请求过多，请稍后再试');
    const state = oidc.randomState();
    const flow: Flow = {
      feishu: provider === 'feishu' ? config.feishu : undefined,
      request,
      actorId,
      proof: generateRandomBase64Url(32),
      verifier: oidc.randomPKCECodeVerifier(),
      nonce: oidc.randomNonce(),
      expires: now + lifetime * 1000,
    };
    const shared = {
      state,
      response_type: 'code',
      redirect_uri: callback,
      code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
      code_challenge_method: 'S256',
    };
    let url: URL;
    if (provider === 'oidc') {
      url = oidc.buildAuthorizationUrl(await discover(), {
        ...shared,
        scope: 'openid profile',
        nonce: flow.nonce,
      });
    } else {
      url = new URL('https://accounts.feishu.cn/open-apis/authen/v1/authorize');
      url.search = new URLSearchParams({
        ...shared,
        client_id: config.feishu.appId,
        scope: 'contact:user.base:readonly',
        prompt: 'consent',
      }).toString();
    }
    pending.set(state, flow);
    setCookie(c, cookieName, flow.proof, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: callback.startsWith('https:'),
      path: cookiePath,
      maxAge: lifetime,
    });
    c.header('Cache-Control', 'no-store');
    return c.json({ url: url.href });
  });

  async function oidcProfile(flow: Flow, state: string, params: URLSearchParams): Promise<Profile> {
    const url = new URL(config.oidc.callback!);
    url.search = params.toString();
    const tokens = await oidc.authorizationCodeGrant(await discover(), url, {
      expectedState: state,
      expectedNonce: flow.nonce,
      pkceCodeVerifier: flow.verifier,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims?.sub || claims.iss !== config.oidc.issuer) throw Errors.unauthorized();
    const name = claims.name ?? claims.preferred_username;
    return {
      subject: claims.sub,
      name: typeof name === 'string' ? name.slice(0, 80) : config.oidc.name,
    };
  }

  app.get('/auth/:provider/callback', optional, async (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    const params = new URL(c.req.url).searchParams;
    const state = params.get('state') ?? '';
    const flow = pending.get(state);
    if (
      !flow ||
      flow.request.provider !== c.req.param('provider') ||
      !constantTimeEqual(flow.proof, getCookie(c, cookieName) ?? '')
    ) {
      return c.redirect('/login?connection=expired');
    }
    pending.delete(state);
    deleteCookie(c, cookieName, {
      path: cookiePath,
      secure: config[flow.request.provider].callback?.startsWith('https:'),
    });
    const request = flow.request;
    const provider = request.provider;
    const fail = (code: string) =>
      c.redirect(
        (flow.actorId
          ? '/cue'
          : request.intent === 'join'
            ? '/invite/' + encodeURIComponent(request.invite_token)
            : '/login') +
          '?connection=' +
          code,
      );
    if (flow.feishu && flow.feishu !== config.feishu) return fail('expired');
    if (flow.expires <= Date.now()) return fail('expired');
    if (params.has('error')) return fail('denied');
    if (
      !params.get('code') ||
      params.getAll('code').length !== 1 ||
      params.getAll('state').length !== 1
    )
      return fail('invalid');
    const auth = c.get('auth');
    if (flow.actorId ? auth?.actor.id !== flow.actorId || auth.authType !== 'session' : !!auth)
      return fail('expired');
    try {
      const profile =
        provider === 'feishu'
          ? await ctx.feishu.profile(params.get('code')!, flow.verifier)
          : await oidcProfile(flow, state, params);
      if (flow.feishu && flow.feishu !== config.feishu) return fail('expired');
      const issuer = config[provider].issuer;
      const linked = db
        .select()
        .from(identities)
        .where(
          and(
            eq(identities.provider, provider),
            eq(identities.issuer, issuer),
            eq(identities.subject, profile.subject),
          ),
        )
        .get();
      const now = new Date().toISOString();
      const identity = {
        id: ulid(),
        provider,
        issuer,
        subject: profile.subject,
        tenantKey: profile.tenantKey,
        name: profile.name,
        createdAt: now,
      };
      if (request.intent === 'link' && flow.actorId) {
        if (linked || binding(flow.actorId, provider)) return fail('taken');
        db.insert(identities)
          .values({ ...identity, actorId: flow.actorId })
          .run();
        return c.redirect('/cue?connection=' + provider + '_linked');
      }
      if (request.intent === 'login') {
        if (!linked) return fail('unlinked');
        writeSessionCookie(c, linked.actorId, ctx.settings);
        return c.redirect(returnPath(request.return_to));
      }
      if (request.intent !== 'join') return fail('invalid');
      // 同一事务内重新核对邀请额度，防止跳转期间邀请失效或被他人用完。
      const result = db.transaction((tx) => {
        const invite = tx
          .select()
          .from(inviteLinks)
          .where(eq(inviteLinks.token, request.invite_token))
          .get();
        if (!invite || !evaluateInviteValidity(invite).valid) return null;
        const space = tx.select().from(spaces).where(eq(spaces.id, invite.spaceId)).get();
        if (!space) return null;
        const actorId = linked?.actorId ?? ulid();
        if (!linked) {
          if (tx.select({ id: actors.id }).from(actors).where(eq(actors.handle, request.handle)).get())
            return 'taken';
          tx.insert(actors)
            .values({
              id: actorId,
              kind: 'human',
              handle: request.handle,
              name: request.name,
              createdAt: now,
            })
            .run();
          tx.insert(identities)
            .values({ ...identity, actorId })
            .run();
        }
        const joined = tx
          .insert(spaceMembers)
          .values({ actorId, spaceId: space.id, role: invite.role, joinedAt: now })
          .onConflictDoNothing()
          .returning()
          .get();
        if (joined)
          tx.update(inviteLinks)
            .set({ usedCount: sql`${inviteLinks.usedCount} + 1` })
            .where(eq(inviteLinks.id, invite.id))
            .run();
        return { actorId, space };
      });
      if (!result) return fail('invite');
      if (result === 'taken') return fail('taken');
      ctx.eventBus.publish(result.space.id, {
        event: 'space.member_changed',
        data: { space_id: result.space.id },
      });
      writeSessionCookie(c, result.actorId, ctx.settings);
      return c.redirect('/spaces/' + encodeURIComponent(result.space.slug));
    } catch {
      return fail('invalid');
    }
  });

  app.post('/me/connections/disconnect', required, async (c) => {
    requireJson(c);
    const actorId = sessionActor(c);
    const { provider } = await parseJsonBody(c, DisconnectRequestSchema);
    if (provider === 'oidc' && !passwordAvailable(actorId))
      throw Errors.forbidden('这是唯一登录方式，无法解绑');
    db.delete(identities)
      .where(and(eq(identities.provider, provider), eq(identities.actorId, actorId)))
      .run();
    return c.json({ ok: true });
  });
  function feishuAccount(c: Context<AppEnv>) {
    const actorId = sessionActor(c);
    const account = binding(actorId, 'feishu');
    if (
      config.feishu.issue ||
      !account ||
      account.issuer !== config.feishu.appId ||
      (config.feishu.tenant && account.tenantKey !== config.feishu.tenant)
    )
      throw Errors.validation('请先连接飞书');
    return account;
  }
  app.patch('/me/feishu', required, async (c) => {
    requireJson(c);
    const account = feishuAccount(c);
    const preferences = await parseJsonBody(c, FeishuPreferencesSchema);
    db.update(identities).set(preferences).where(eq(identities.id, account.id)).run();
    return c.json({ ok: true });
  });
  app.post('/me/feishu/test', required, async (c) => {
    requireJson(c);
    const account = feishuAccount(c);
    const error = await ctx.feishu.test(account.subject);
    if (error) throw Errors.validation(error + '，请检查机器人权限和应用可用范围');
    return c.json({ ok: true });
  });
  return app;
}
