import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { apiTokens, spaceMembers } from '../db/schema.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  resolveSpaceOrThrow,
  type AppEnv,
  type AuthIdentity,
} from '../middleware/auth.ts';

/** 格式化单帧标准 SSE 消息 */
function formatSseFrame(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
  );
}

/**
 * 实时校验当前 SSE 连接是否仍对目标空间有访问权限：
 * 1. 若连接限定了单个 space_id，仅放行该空间
 * 2. 若凭证带有 Token 空间白名单，严格执行白名单硬隔离，并确认 Token 未被吊销
 * 3. 实时点查 space_members 主键，确保新建/加入空间即刻生效、被移出空间即刻断流
 */
function canReceiveSpaceEvent(
  ctx: AppContext,
  auth: AuthIdentity,
  pinnedSpaceId: string | null,
  tokenAllowedSet: Set<string> | null,
  targetSpaceId: string,
): boolean {
  if (pinnedSpaceId !== null && targetSpaceId !== pinnedSpaceId) {
    return false;
  }

  if (tokenAllowedSet !== null && !tokenAllowedSet.has(targetSpaceId)) {
    return false;
  }

  if (auth.authType === 'bearer' && auth.tokenId) {
    const tokenExists = ctx.db
      .select({ id: apiTokens.id })
      .from(apiTokens)
      .where(eq(apiTokens.id, auth.tokenId))
      .get();
    if (!tokenExists) {
      return false;
    }
  }

  const membership = ctx.db
    .select({ spaceId: spaceMembers.spaceId })
    .from(spaceMembers)
    .where(
      and(
        eq(spaceMembers.spaceId, targetSpaceId),
        eq(spaceMembers.actorId, auth.actor.id),
      ),
    )
    .get();

  return Boolean(membership);
}

/** 注册 SSE 实时事件流路由（GET /api/v1/stream，动态空间权鉴过滤 + 25 秒心跳） */
export function createStreamRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  app.get('/stream', requireAuth, (c) => {
    const auth = getAuth(c);
    const requestedSpace = c.req.query('space_id');

    let pinnedSpaceId: string | null = null;
    let initialSpaceIds: string[];
    if (requestedSpace) {
      const { space } = resolveSpaceOrThrow(ctx.db, requestedSpace, auth);
      pinnedSpaceId = space.id;
      initialSpaceIds = [space.id];
    } else {
      initialSpaceIds = Array.from(auth.effectiveSpaceIds);
    }

    const tokenAllowedSet =
      auth.tokenAllowedSpaceIds !== null
        ? new Set(auth.tokenAllowedSpaceIds)
        : null;

    let unsubscribe: (() => void) | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    };

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const safeEnqueue = (event: string, data: unknown) => {
          if (closed) return;
          try {
            controller.enqueue(formatSseFrame(event, data));
          } catch {
            cleanup();
          }
        };

        // 首帧发送 connected 确认事件
        safeEnqueue('connected', {
          actor_id: auth.actor.id,
          space_ids: initialSpaceIds,
          server_time: new Date().toISOString(),
        });

        // 订阅进程内 EventBus 并对每条事件执行实时动态权鉴过滤
        unsubscribe = ctx.eventBus.subscribe((envelope) => {
          if (
            !canReceiveSpaceEvent(
              ctx,
              auth,
              pinnedSpaceId,
              tokenAllowedSet,
              envelope.spaceId,
            )
          ) {
            return;
          }
          safeEnqueue(envelope.payload.event, envelope.payload.data);
        });

        // 每 25 秒发送心跳保活帧
        heartbeatTimer = setInterval(() => {
          safeEnqueue('heartbeat', {
            server_time: new Date().toISOString(),
          });
        }, 25_000);
        if (typeof heartbeatTimer === 'object' && 'unref' in heartbeatTimer) {
          heartbeatTimer.unref();
        }

        // 监听客户端连接中断及时释放句柄
        c.req.raw.signal.addEventListener('abort', () => {
          cleanup();
          try {
            controller.close();
          } catch {
            // 忽略已关闭流
          }
        });
      },
      cancel() {
        cleanup();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  });

  return app;
}
