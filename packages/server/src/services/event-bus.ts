import type { SseEvent } from '@cuedo/shared';

export interface BusEnvelope {
  /** 事件归属的 Space ID（用于按权限精准过滤 SSE 订阅者） */
  spaceId: string;
  payload: SseEvent;
}

export type BusListener = (envelope: BusEnvelope) => void;

/**
 * 进程内轻量事件总线：将领域变更实时分发到所有拥有对应 Space 权限的 SSE 连接
 */
export class EventBus {
  private readonly listeners = new Set<BusListener>();

  subscribe(listener: BusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(spaceId: string, payload: SseEvent): void {
    const envelope: BusEnvelope = { spaceId, payload };
    for (const listener of this.listeners) {
      try {
        listener(envelope);
      } catch {
        // 单个客户端断连或回调异常不得影响其他订阅者
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
