import { randomInt } from 'node:crypto';
import { and, eq, inArray, or } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import {
  CLI_CODE_ALPHABET,
  CliDecisionSchema,
  CliPollRequestSchema,
  CliVerifyRequestSchema,
  type CliDecision,
  type CliLoginOptions,
  type CliLoginStart,
  type CliPollResponse,
} from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import { generateRandomHex, sha256Hex } from '../crypto.ts';
import { actors, apiTokens, spaceMembers, spaces } from '../db/schema.ts';
import { AppError, Errors } from '../errors.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  toActorSummary,
  type AppEnv,
} from '../middleware/auth.ts';
import { issueToken } from '../services/token-service.ts';
import { parseJsonBody } from './validation.ts';

const lifetime = 300;
type Approval = { ownerId: string; actorId: string; spaceIds: string[] };
type Flow = {
  code: string;
  expiresAt: number;
  decision?: Approval | 'denied';
};

function userCode() {
  const chars = Array.from(
    { length: 8 },
    () => CLI_CODE_ALPHABET[randomInt(CLI_CODE_ALPHABET.length)],
  ).join('');
  return chars.slice(0, 4) + '-' + chars.slice(4);
}

/** 浏览器只处理短码。设备密钥不进 URL，令牌在终端成功兑换时才签发。 */
export function createCliAuthRoutes({ db, settings, integrations }: AppContext) {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(db, settings);
  const flows = new Map<string, Flow>();
  const attempts = new Map<string, { until: number; count: number }>();

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });

  function browser(c: Context<AppEnv>) {
    const auth = getAuth(c);
    const site = c.req.header('sec-fetch-site');
    const origin = c.req.header('origin');
    if (
      auth.authType !== 'session' ||
      auth.actor.kind !== 'human' ||
      !/^application\/json(?:\s*;|$)/i.test(c.req.header('content-type') ?? '') ||
      (site
        ? site !== 'same-origin'
        : origin && origin !== (integrations.publicUrl ?? new URL(c.req.url).origin))
    ) {
      throw Errors.forbidden('请在 CueDo 浏览器登录页中完成授权');
    }
    return auth.actor.id;
  }

  function pending(ownerId: string, code: string) {
    const now = Date.now();
    for (const [id, entry] of attempts) if (entry.until <= now) attempts.delete(id);
    const entry = attempts.get(ownerId) ?? { until: now + 60_000, count: 0 };
    attempts.set(ownerId, entry);
    if (++entry.count > 20) throw new AppError(429, 'RATE_LIMITED', '尝试过于频繁，请稍后再试');
    const flow = [...flows.values()].find((f) => f.code === code && f.expiresAt > now);
    if (!flow || flow.decision) throw Errors.validation('验证码无效、已使用或已过期，请核对终端');
    return flow;
  }

  // Agent 只能选择本人和该 Agent 共同加入的空间。
  function options(ownerId: string): CliLoginOptions {
    const owned = db
      .select()
      .from(actors)
      .where(or(eq(actors.id, ownerId), and(eq(actors.kind, 'agent'), eq(actors.ownerId, ownerId))))
      .all();
    const memberships = db
      .select({
        actorId: spaceMembers.actorId,
        id: spaces.id,
        name: spaces.name,
        slug: spaces.slug,
      })
      .from(spaceMembers)
      .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
      .where(
        inArray(
          spaceMembers.actorId,
          owned.map((a) => a.id),
        ),
      )
      .orderBy(spaces.name)
      .all();
    const visible = new Set(memberships.filter((m) => m.actorId === ownerId).map((m) => m.id));
    return {
      identities: owned.map((actor) => ({
        actor: toActorSummary(actor),
        spaces: memberships
          .filter((m) => m.actorId === actor.id && visible.has(m.id))
          .map(({ id, name, slug }) => ({ id, name, slug })),
      })),
    };
  }

  function validate({ ownerId, actorId, spaceIds }: Approval) {
    const selected = options(ownerId).identities.find((i) => i.actor.id === actorId);
    if (!selected) throw Errors.forbidden('只能授权本人或名下 Agent');
    const available = new Map(selected.spaces.map((s) => [s.id, s.slug]));
    const space = available.get(spaceIds[0]!);
    if (!space || spaceIds.some((id) => !available.has(id)))
      throw Errors.forbiddenSpace('所选身份无权访问该空间');
    return { actor: selected.actor, space };
  }

  app.post('/start', (c) => {
    const now = Date.now();
    for (const [key, flow] of flows) if (flow.expiresAt <= now) flows.delete(key);
    if (flows.size >= 256)
      throw new AppError(429, 'RATE_LIMITED', '等待授权的终端过多，请稍后再试');
    const device_code = generateRandomHex();
    let code = userCode();
    while ([...flows.values()].some((f) => f.code === code)) code = userCode();
    flows.set(sha256Hex(device_code), { code, expiresAt: now + lifetime * 1000 });
    return c.json(
      { device_code, user_code: code, expires_in: lifetime, interval: 2 } satisfies CliLoginStart,
      201,
    );
  });

  app.post('/verify', requireAuth, async (c) => {
    const ownerId = browser(c);
    const { user_code } = await parseJsonBody(c, CliVerifyRequestSchema);
    pending(ownerId, user_code);
    return c.json(options(ownerId));
  });

  app.post('/decision', requireAuth, async (c) => {
    const ownerId = browser(c);
    const input: CliDecision = await parseJsonBody(c, CliDecisionSchema);
    const flow = pending(ownerId, input.user_code);
    if (input.decision === 'deny') {
      flow.decision = 'denied';
    } else {
      const grant = { ownerId, actorId: input.actor_id, spaceIds: [...new Set(input.space_ids)] };
      validate(grant);
      flow.decision = grant;
    }
    return c.json({ ok: true });
  });

  app.post('/poll', async (c) => {
    const { device_code } = await parseJsonBody(c, CliPollRequestSchema);
    const key = sha256Hex(device_code);
    const flow = flows.get(key);
    if (!flow || flow.expiresAt <= Date.now()) {
      flows.delete(key);
      return c.json({ status: 'expired' } satisfies CliPollResponse);
    }
    const grant = flow.decision;
    if (!grant) return c.json({ status: 'pending' } satisfies CliPollResponse);
    // 同步消费授权，避免重复轮询生成多枚令牌。兑换前再次校验身份和成员关系。
    flows.delete(key);
    if (grant === 'denied') return c.json({ status: 'denied' } satisfies CliPollResponse);
    const result = db.transaction((tx) => {
      const { actor, space } = validate(grant);
      const issued = issueToken(tx, grant.ownerId, {
        actor_id: grant.actorId,
        name: 'CueDo CLI · ' + flow.code.slice(-4),
        allowed_space_ids: grant.spaceIds,
      });
      return {
        status: 'approved',
        actor,
        space,
        token: issued.plain_token,
      } satisfies CliPollResponse;
    });
    return c.json(result);
  });

  app.post('/logout', requireAuth, (c) => {
    const { tokenId } = getAuth(c);
    if (!tokenId) throw Errors.forbidden('仅允许 CLI 吊销当前令牌');
    db.delete(apiTokens).where(eq(apiTokens.id, tokenId)).run();
    return c.json({ ok: true });
  });

  return app;
}
