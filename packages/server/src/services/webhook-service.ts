import { and, desc, eq, isNull, lte, or } from 'drizzle-orm';
import { ulid } from 'ulid';
import {
  WEBHOOK_HEADERS,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_RETRY_DELAYS_SEC,
  type EventType,
  type TestWebhookResponse,
  type Webhook,
  type WebhookDelivery,
  type WebhookPayload,
} from '@cuedo/shared';
import { hmacSha256Hex } from '../crypto.ts';
import type { AppDb } from '../db/index.ts';
import {
  events,
  items,
  spaces,
  webhookDeliveries,
  webhooks,
} from '../db/schema.ts';
import {
  getActorSummaryById,
  type ItemMutationPayload,
  type ItemService,
} from './item-service.ts';

/** 计算 Outgoing Webhook 标准 HMAC-SHA256 签名头：sha256=<hmac(secret, "${timestamp}.${rawBody}")> */
export function signWebhookPayload(
  secret: string,
  timestampSec: number | string,
  rawBody: string,
): string {
  const sig = hmacSha256Hex(secret, `${timestampSec}.${rawBody}`);
  return `sha256=${sig}`;
}

/** 将 webhooks 数据库行转换为脱敏 DTO（仅创建时可选回传明文 secret） */
export function toWebhookDto(
  row: typeof webhooks.$inferSelect,
  includeSecret = false,
): Webhook {
  let parsedEvents: (EventType | '*')[] = ['*'];
  try {
    const arr = JSON.parse(row.events);
    if (Array.isArray(arr) && arr.length > 0) {
      parsedEvents = arr as (EventType | '*')[];
    }
  } catch {
    parsedEvents = ['*'];
  }

  return {
    id: row.id,
    space_id: row.spaceId,
    name: row.name,
    url: row.url,
    events: parsedEvents,
    enabled: row.enabled === 1,
    has_secret: row.secret.length > 0,
    ...(includeSecret ? { secret: row.secret } : {}),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

/** 将 webhook_deliveries 数据库行转换为 DTO */
export function toWebhookDeliveryDto(
  row: typeof webhookDeliveries.$inferSelect,
): WebhookDelivery {
  return {
    id: row.id,
    webhook_id: row.webhookId,
    event_id: row.eventId,
    status: row.status,
    attempt: row.attempt,
    next_retry_at: row.nextRetryAt ?? null,
    response_status: row.responseStatus ?? null,
    response_body: row.responseBody ?? null,
    error_message: row.errorMessage ?? null,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

/** Outgoing Webhook 支持订阅的写事件白名单 */
const OUTGOING_WEBHOOK_EVENTS = new Set<EventType>([
  'item.created',
  'item.updated',
  'item.status_changed',
  'item.cued',
  'item.assigned',
  'item.reverted',
]);

/**
 * Outgoing Webhook 投递与后台指数退避重试服务
 */
export class WebhookService {
  private readonly db: AppDb;
  private readonly itemService: ItemService;
  private readonly fetchFn: typeof fetch;
  private timer: ReturnType<typeof setInterval> | null = null;
  private processing = false;

  constructor(
    db: AppDb,
    itemService: ItemService,
    fetchFn: typeof fetch = fetch,
  ) {
    this.db = db;
    this.itemService = itemService;
    this.fetchFn = fetchFn;
  }

  /** 启动后台每 5 秒轮询一次的重试队列扫描器 */
  startWorker(intervalMs = 5000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.processPendingDeliveries();
    }, intervalMs);
    if (typeof this.timer === 'object' && 'unref' in this.timer) {
      this.timer.unref();
    }
  }

  /** 停止后台定时器 */
  stopWorker(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** 为刚产生的领域事件写入匹配的 Webhook 投递任务并异步触发一次立即投递 */
  enqueueForMutation(mutation: ItemMutationPayload): void {
    if (!OUTGOING_WEBHOOK_EVENTS.has(mutation.eventType)) return;

    const hooks = this.db
      .select()
      .from(webhooks)
      .where(
        and(eq(webhooks.spaceId, mutation.space.id), eq(webhooks.enabled, 1)),
      )
      .all();

    if (hooks.length === 0) return;

    const now = new Date().toISOString();
    const deliveryIds: string[] = [];

    for (const hook of hooks) {
      let subscribed: string[] = ['*'];
      try {
        const parsed = JSON.parse(hook.events);
        if (Array.isArray(parsed)) subscribed = parsed;
      } catch {
        subscribed = ['*'];
      }
      if (!subscribed.includes('*') && !subscribed.includes(mutation.eventType)) {
        continue;
      }

      const deliveryId = ulid();
      this.db
        .insert(webhookDeliveries)
        .values({
          id: deliveryId,
          webhookId: hook.id,
          eventId: mutation.eventId,
          status: 'pending',
          attempt: 0,
          nextRetryAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      deliveryIds.push(deliveryId);
    }

    if (deliveryIds.length > 0) {
      // 立即异步发起首轮投递，无需等待 5 秒轮询
      queueMicrotask(() => {
        void this.processPendingDeliveries();
      });
    }
  }

  /** 扫描并投递所有到期的 pending 任务 */
  async processPendingDeliveries(limit = 20): Promise<number> {
    if (this.processing) return 0;
    this.processing = true;
    let processed = 0;

    try {
      const now = new Date().toISOString();
      const pending = this.db
        .select()
        .from(webhookDeliveries)
        .where(
          and(
            eq(webhookDeliveries.status, 'pending'),
            or(
              isNull(webhookDeliveries.nextRetryAt),
              lte(webhookDeliveries.nextRetryAt, now),
            ),
          ),
        )
        .limit(limit)
        .all();

      for (const delivery of pending) {
        await this.deliverOne(delivery);
        processed++;
      }
    } finally {
      this.processing = false;
    }

    return processed;
  }

  /** 执行单条投递记录并在失败时按指数退避计算下次重试时间 */
  private async deliverOne(
    delivery: typeof webhookDeliveries.$inferSelect,
  ): Promise<void> {
    const hook = this.db
      .select()
      .from(webhooks)
      .where(eq(webhooks.id, delivery.webhookId))
      .get();
    const ev = this.db
      .select()
      .from(events)
      .where(eq(events.id, delivery.eventId))
      .get();

    const now = new Date().toISOString();
    if (!hook || !ev || hook.enabled !== 1) {
      this.db
        .update(webhookDeliveries)
        .set({
          status: 'failed',
          errorMessage: 'Webhook 已禁用或关联事件不存在',
          nextRetryAt: null,
          updatedAt: now,
        })
        .where(eq(webhookDeliveries.id, delivery.id))
        .run();
      return;
    }

    const sp = this.db
      .select()
      .from(spaces)
      .where(eq(spaces.id, ev.spaceId))
      .get();
    const actor = getActorSummaryById(this.db, ev.actorId);
    const itemRow = this.db
      .select()
      .from(items)
      .where(eq(items.id, ev.itemId))
      .get();

    if (!sp || !actor) {
      this.db
        .update(webhookDeliveries)
        .set({
          status: 'failed',
          errorMessage: '关联空间或触发者已删除',
          nextRetryAt: null,
          updatedAt: now,
        })
        .where(eq(webhookDeliveries.id, delivery.id))
        .run();
      return;
    }

    let diffObj: Record<string, { from: unknown; to: unknown }> = {};
    try {
      diffObj = JSON.parse(ev.diff);
    } catch {
      diffObj = {};
    }

    const hydratedItem = itemRow
      ? (this.itemService.hydrateItems([itemRow], {
          includeAttachments: true,
          includeExternalLinks: true,
        })[0] ?? null)
      : null;

    const payload: WebhookPayload = {
      delivery_id: delivery.id,
      event_id: ev.id,
      event_type: ev.type,
      timestamp: ev.createdAt,
      space: { id: sp.id, slug: sp.slug, name: sp.name },
      actor,
      item: hydratedItem,
      diff: diffObj,
    };

    const result = await this.sendHttpWebhook(hook, delivery.id, ev.type, payload);
    const nextAttempt = delivery.attempt + 1;
    const finishNow = new Date().toISOString();

    if (result.ok) {
      this.db
        .update(webhookDeliveries)
        .set({
          status: 'success',
          attempt: nextAttempt,
          nextRetryAt: null,
          responseStatus: result.response_status,
          responseBody: result.response_body,
          errorMessage: null,
          updatedAt: finishNow,
        })
        .where(eq(webhookDeliveries.id, delivery.id))
        .run();
      return;
    }

    // 投递失败：未达上限则按 10s -> 60s -> 300s -> 1800s 退避，否则置 failed
    if (nextAttempt >= WEBHOOK_MAX_ATTEMPTS) {
      this.db
        .update(webhookDeliveries)
        .set({
          status: 'failed',
          attempt: nextAttempt,
          nextRetryAt: null,
          responseStatus: result.response_status,
          responseBody: result.response_body,
          errorMessage: result.error_message,
          updatedAt: finishNow,
        })
        .where(eq(webhookDeliveries.id, delivery.id))
        .run();
    } else {
      const delaySec =
        WEBHOOK_RETRY_DELAYS_SEC[nextAttempt] ??
        WEBHOOK_RETRY_DELAYS_SEC[WEBHOOK_RETRY_DELAYS_SEC.length - 1] ??
        1800;
      const retryAt = new Date(Date.now() + delaySec * 1000).toISOString();
      this.db
        .update(webhookDeliveries)
        .set({
          status: 'pending',
          attempt: nextAttempt,
          nextRetryAt: retryAt,
          responseStatus: result.response_status,
          responseBody: result.response_body,
          errorMessage: result.error_message,
          updatedAt: finishNow,
        })
        .where(eq(webhookDeliveries.id, delivery.id))
        .run();
    }
  }

  /** 手动向指定 Webhook 立即投递一条 webhook.test 测试事件 */
  async sendTestEvent(
    hook: typeof webhooks.$inferSelect,
    space: typeof spaces.$inferSelect,
    actorId: string,
  ): Promise<TestWebhookResponse> {
    const actor = getActorSummaryById(this.db, actorId) ?? {
      id: actorId,
      handle: 'system',
      name: 'System',
      kind: 'human' as const,
      description: null,
      owner_id: null,
    };
    const deliveryId = ulid();
    const payload: WebhookPayload = {
      delivery_id: deliveryId,
      event_id: ulid(),
      event_type: 'webhook.test',
      timestamp: new Date().toISOString(),
      space: { id: space.id, slug: space.slug, name: space.name },
      actor,
      item: null,
      diff: {},
    };
    return this.sendHttpWebhook(hook, deliveryId, 'webhook.test', payload);
  }

  /** 执行单次带 HMAC-SHA256 签名与 10 秒超时的 HTTP POST 投递 */
  private async sendHttpWebhook(
    hook: typeof webhooks.$inferSelect,
    deliveryId: string,
    eventType: EventType | 'webhook.test',
    payload: WebhookPayload,
  ): Promise<TestWebhookResponse> {
    const rawBody = JSON.stringify(payload);
    const timestampSec = String(Math.floor(Date.now() / 1000));
    const signature = signWebhookPayload(hook.secret, timestampSec, rawBody);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const res = await this.fetchFn(hook.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [WEBHOOK_HEADERS.EVENT]: eventType,
          [WEBHOOK_HEADERS.DELIVERY]: deliveryId,
          [WEBHOOK_HEADERS.TIMESTAMP]: timestampSec,
          [WEBHOOK_HEADERS.SIGNATURE]: signature,
        },
        body: rawBody,
        signal: controller.signal,
      });

      const bodyText = (await res.text().catch(() => '')).slice(0, 1000);
      const ok = res.status >= 200 && res.status < 300;
      return {
        ok,
        response_status: res.status,
        response_body: bodyText,
        error_message: ok ? null : `目标服务返回 HTTP ${res.status}`,
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : '网络请求异常或连接超时';
      return {
        ok: false,
        response_status: null,
        response_body: null,
        error_message: msg.slice(0, 500),
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  /** 查询指定 Webhook 最近 50 条投递日志 */
  listDeliveries(webhookId: string, limit = 50): WebhookDelivery[] {
    const rows = this.db
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.webhookId, webhookId))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(limit)
      .all();
    return rows.map(toWebhookDeliveryDto);
  }
}
