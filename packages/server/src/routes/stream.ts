import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  resolveSpaceOrThrow,
  type AppEnv,
} from '../middleware/auth.ts';

/** 格式化单帧标准 SSE 消息 */
function formatSseFrame(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
  );
}

/** 注册 SSE 实时事件流路由（GET /api/v1/stream，按有权空间过滤 + 25 秒心跳） */
export function createStreamRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  app.get('/stream', requireAuth, (c) => {
    const auth = getAuth(c);
    const requestedSpace = c.req.query('space_id');

    let subscribedSpaceIds: Set<string>;
    if (requestedSpace) {
      const { space } = resolveSpaceOrThrow(ctx.db, requestedSpace, auth);
      subscribedSpaceIds = new Set([space.id]);
    } else {
      subscribedSpaceIds = new Set(auth.effectiveSpaceIds);
    }

    const spaceIdList = Array.from(subscribedSpaceIds);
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
          space_ids: spaceIdList,
          server_time: new Date().toISOString(),
        });

        // 订阅进程内 EventBus 并严格按授权空间集合过滤
        unsubscribe = ctx.eventBus.subscribe((envelope) => {
          if (!subscribedSpaceIds.has(envelope.spaceId)) return;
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
