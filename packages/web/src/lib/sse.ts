import { SSE_EVENT_TYPES, type SseEvent, type SseEventType } from '@cuedo/shared';

export type SseConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface SseClientOptions {
  onEvent: (event: SseEvent) => void;
  onStateChange?: (state: SseConnectionState) => void;
}

/**
 * CueDo SSE 实时事件流客户端
 * - 自动连接 /api/v1/stream（同源携带 Session Cookie）
 * - 断线指数退避自动重连，收到任意 item.* / space.* 事件后派发给上层刷新 UI
 */
export function connectSseStream(options: SseClientOptions): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let retryTimer: number | null = null;
  let retryDelayMs = 1500;

  const setState = (state: SseConnectionState) => {
    options.onStateChange?.(state);
  };

  const cleanup = () => {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (es) {
      es.close();
      es = null;
    }
  };

  const connect = () => {
    if (closed) return;
    cleanup();
    setState('connecting');

    const source = new EventSource('/api/v1/stream', { withCredentials: true });
    es = source;

    source.onopen = () => {
      retryDelayMs = 1500;
      setState('connected');
    };

    const handleNamedEvent = (eventName: SseEventType) => (rawEvent: MessageEvent) => {
      if (closed) return;
      try {
        const data = JSON.parse(String(rawEvent.data));
        options.onEvent({ event: eventName, data } as SseEvent);
      } catch {
        // 忽略非法 JSON 帧
      }
    };

    for (const eventType of SSE_EVENT_TYPES) {
      source.addEventListener(eventType, handleNamedEvent(eventType));
    }

    source.onerror = () => {
      if (closed) return;
      source.close();
      es = null;
      setState('reconnecting');
      const delay = retryDelayMs;
      retryDelayMs = Math.min(retryDelayMs * 1.7, 15_000);
      retryTimer = window.setTimeout(() => {
        connect();
      }, delay);
    };
  };

  connect();

  return () => {
    closed = true;
    cleanup();
    setState('disconnected');
  };
}
