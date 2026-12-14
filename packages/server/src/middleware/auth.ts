import { and, eq } from 'drizzle-orm';
import type { ActorSummary, SpaceRole, InstanceRole } from '@cuedo/shared';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { SESSION_COOKIE_NAME, sha256Hex, verifySessionToken } from '../crypto.ts';
import type { AppDb } from '../db/index.ts';
import { actors, apiTokens, spaceMembers, spaces } from '../db/schema.ts';
import { Errors } from '../errors.ts';
import type { SettingsService } from '../services/settings.ts';

/** 鉴权通过后挂载在请求上下文中的主体与空间隔离信息 */
export interface AuthIdentity {
  actor: ActorSummary;
  authType: 'bearer' | 'session';
  instanceRole: InstanceRole;
  /** Bearer 方式时关联的 api_tokens.id；Session 时为 null */
  tokenId: string | null;
  /** Token 配置的白名单（null 代表继承 Actor 全部空间，数组代表强白名单） */
  tokenAllowedSpaceIds: string[] | null;
  /** 最终生效的可访问空间 ID 集合（Actor 所属空间与 Token 白名单的交集） */
  effectiveSpaceIds: Set<string>;
}

/** 空间上下文解析结果 */
export interface ResolvedSpaceContext {
  space: typeof spaces.$inferSelect;
  myRole: SpaceRole;
}

/** Hono 路由上下文扩展类型 */
export interface AppEnv {
  Variables: {
    auth?: AuthIdentity;
    resolvedSpace?: ResolvedSpaceContext;
  };
}

/** 将数据库 actors 记录转换为脱敏 ActorSummary */
export function toActorSummary(row: typeof actors.$inferSelect): ActorSummary {
  return {
    id: row.id,
    handle: row.handle,
    name: row.name,
    kind: row.kind,
    description: row.description ?? null,
    owner_id: row.ownerId ?? null,
  };
}

/**
 * 解析当前请求的身份与空间白名单交集（不抛 401，未登录返回 null）
 * 鉴权优先级：1. Authorization: Bearer cd_... -> 2. Cookie: cuedo_session=...
 */
export function resolveAuthFromRequest(
  req: Request,
  cookieToken: string | undefined,
  db: AppDb,
  settings: SettingsService,
): AuthIdentity | null {
  const authHeader = req.headers.get('authorization');

  // 1. 优先解析 Authorization: Bearer Token
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const plain = authHeader.slice(7).trim();
    if (!plain) return null;
    const tokenHash = sha256Hex(plain);
    const tokenRow = db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, tokenHash))
      .get();
    if (!tokenRow) return null;

    const actorRow = db
      .select()
      .from(actors)
      .where(eq(actors.id, tokenRow.actorId))
      .get();
    if (!actorRow) return null;

    // 异步刷新 last_used_at，不阻塞主链路
    const now = new Date().toISOString();
    try {
      db.update(apiTokens)
        .set({ lastUsedAt: now })
        .where(eq(apiTokens.id, tokenRow.id))
        .run();
    } catch {
      // 忽略偶发写锁冲突，不影响鉴权通过
    }

    // 计算空间隔离交集：Actor 所属空间 ∩ Token 白名单
    const memberships = db
      .select({ spaceId: spaceMembers.spaceId })
      .from(spaceMembers)
      .where(eq(spaceMembers.actorId, actorRow.id))
      .all();
    const memberSpaceIds = memberships.map((m) => m.spaceId);

    let allowedSpaceIds: string[] | null = null;
    if (tokenRow.allowedSpaceIds !== null) {
      try {
        const parsed = JSON.parse(tokenRow.allowedSpaceIds);
        if (Array.isArray(parsed)) {
          allowedSpaceIds = parsed.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        allowedSpaceIds = [];
      }
    }

    const effectiveSpaceIds =
      allowedSpaceIds === null
        ? new Set(memberSpaceIds)
        : new Set(memberSpaceIds.filter((id) => allowedSpaceIds.includes(id)));

    return {
      actor: toActorSummary(actorRow),
      authType: 'bearer',
      instanceRole: 'member',
      tokenId: tokenRow.id,
      tokenAllowedSpaceIds: allowedSpaceIds,
      effectiveSpaceIds,
    };
  }

  // 2. 回退解析人类 Web 登录态 Session Cookie
  if (cookieToken) {
    const secret = settings.ensureSessionSecret();
    const actorId = verifySessionToken(cookieToken, secret);
    if (!actorId) return null;

    const actorRow = db
      .select()
      .from(actors)
      .where(eq(actors.id, actorId))
      .get();
    if (!actorRow || actorRow.kind !== 'human') return null;

    const memberships = db
      .select({ spaceId: spaceMembers.spaceId })
      .from(spaceMembers)
      .where(eq(spaceMembers.actorId, actorRow.id))
      .all();

    return {
      actor: toActorSummary(actorRow),
      authType: 'session',
      instanceRole: actorRow.instanceRole,
      tokenId: null,
      tokenAllowedSpaceIds: null,
      effectiveSpaceIds: new Set(memberships.map((m) => m.spaceId)),
    };
  }

  return null;
}

/** 可选鉴权中间件：有合法凭证则注入 auth，无凭证继续放行 */
export function createOptionalAuthMiddleware(
  db: AppDb,
  settings: SettingsService,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
    const identity = resolveAuthFromRequest(c.req.raw, cookieToken, db, settings);
    if (identity) {
      c.set('auth', identity);
    }
    await next();
  };
}

/** 强制鉴权中间件：未通过返回 401 UNAUTHORIZED */
export function createRequireAuthMiddleware(
  db: AppDb,
  settings: SettingsService,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
    const identity = resolveAuthFromRequest(c.req.raw, cookieToken, db, settings);
    if (!identity) {
      throw Errors.unauthorized();
    }
    c.set('auth', identity);
    await next();
  };
}

/** 从 Hono 上下文读取已鉴权身份 */
export function getAuth(c: Context<AppEnv>): AuthIdentity {
  const auth = c.get('auth');
  if (!auth) throw Errors.unauthorized();
  return auth;
}

/** 校验当前身份必须为人类账号（用于 Agent 管理、Token 签发、系统设置等） */
export function assertHumanAuth(auth: AuthIdentity): void {
  if (auth.tokenAllowedSpaceIds !== null) {
    throw Errors.forbidden('受限空间令牌不能管理身份或签发其他令牌');
  }
  if (auth.actor.kind !== 'human') {
    throw Errors.forbidden('该操作仅限人类账号执行');
  }
}

/** 校验当前身份可创建新 Space（仅限人类或全权未限制空间的 Token） */
export function assertCanCreateSpace(auth: AuthIdentity): void {
  if (auth.actor.kind === 'human' && auth.tokenAllowedSpaceIds === null) {
    return;
  }
  if (auth.tokenAllowedSpaceIds === null) {
    return;
  }
  throw Errors.forbidden('受限空间白名单的 Token 不允许创建新空间');
}

/**
 * 解析目标空间（同时兼容 ULID id 与 slug）并强制校验空间隔离边界与角色要求
 */
export function resolveSpaceOrThrow(
  db: AppDb,
  spaceIdOrSlug: string,
  auth: AuthIdentity,
  requireOwner = false,
): ResolvedSpaceContext {
  const normalized = spaceIdOrSlug.trim();
  if (!normalized) {
    throw Errors.notFound('空间不存在');
  }

  let spaceRow = db.select().from(spaces).where(eq(spaces.id, normalized)).get();
  if (!spaceRow) {
    spaceRow = db
      .select()
      .from(spaces)
      .where(eq(spaces.slug, normalized.toLowerCase()))
      .get();
  }
  if (!spaceRow) {
    throw Errors.notFound('目标空间不存在');
  }

  // 强制空间白名单隔离
  if (!auth.effectiveSpaceIds.has(spaceRow.id)) {
    throw Errors.forbiddenSpace('无权访问该空间');
  }

  const membership = db
    .select()
    .from(spaceMembers)
    .where(
      and(
        eq(spaceMembers.spaceId, spaceRow.id),
        eq(spaceMembers.actorId, auth.actor.id),
      ),
    )
    .get();
  if (!membership) {
    throw Errors.forbiddenSpace('你不是该空间的成员');
  }

  if (requireOwner && membership.role !== 'owner') {
    throw Errors.forbidden('该操作需要空间 owner 权限');
  }

  return {
    space: spaceRow,
    myRole: membership.role,
  };
}
