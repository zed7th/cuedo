import type { Database } from 'bun:sqlite';
import { resolve } from 'node:path';
import { createDatabase, type AppDb } from './db/index.ts';
import { BlobStoreManager, type BlobStore } from './services/blob-store.ts';
import { FeishuService } from './services/feishu.ts';
import { integrationConfig, type IntegrationConfig } from './services/integration-config.ts';
import { EventBus } from './services/event-bus.ts';
import { GitSyncService } from './services/git-sync-service.ts';
import { ItemService, type ItemMutationPayload } from './services/item-service.ts';
import { LlmRouterService } from './services/llm-router.ts';
import { SettingsService } from './services/settings.ts';
import { WebhookService } from './services/webhook-service.ts';

/** CueDo Server 版本号 */
export const SERVER_VERSION = '0.1.0';

/** 创建应用上下文的可选参数（便于生产配置与测试注入） */
export interface CreateAppContextOptions {
  /** SQLite 文件路径或 ":memory:"，默认 `${dataDir}/cuedo.db` */
  dbPath?: string;
  /** 持久化数据根目录（存放 cuedo.db 与 blobs/），默认 CUEDO_DATA_DIR 或 ./data */
  dataDir?: string;
  /** 环境变量字典（测试可注入隔离配置，默认 process.env） */
  env?: Record<string, string | undefined>;
  /** 自定义 fetch 实现（测试可 mock LLM / Webhook / Git API） */
  fetchFn?: typeof fetch;
  /** 是否启动后台定时任务（Webhook 重试扫描器），默认 true */
  enableBackgroundWorkers?: boolean;
  /** 测试可选注入自定义 S3 BlobStore */
  s3StoreOverride?: BlobStore;
  /** 生产静态资源目录（默认探测 CUEDO_STATIC_DIR 或 packages/web/dist） */
  staticDir?: string;
}

/** 全局服务端运行上下文 */
export interface AppContext {
  sqlite: Database;
  db: AppDb;
  dataDir: string;
  staticDir?: string;
  env: Record<string, string | undefined>;
  settings: SettingsService;
  integrations: IntegrationConfig;
  feishu: FeishuService;
  fetchFn: typeof fetch;
  blobStore: BlobStoreManager;
  eventBus: EventBus;
  itemService: ItemService;
  webhookService: WebhookService;
  gitSyncService: GitSyncService;
  llmRouter: LlmRouterService;
  /** 优雅关闭后台定时器与 SQLite 连接 */
  close: () => void;
}

/** 将 ItemService 的写操作事件桥接到 SSE EventBus、Webhook 队列与 Git 推送同步 */
function wireMutationSideEffects(
  itemService: ItemService,
  eventBus: EventBus,
  webhookService: WebhookService,
  gitSyncService: GitSyncService,
): () => void {
  return itemService.onMutation((mutation: ItemMutationPayload) => {
    const spaceId = mutation.space.id;
    const spaceSlug = mutation.space.slug;

    // 1. 推送 SSE 实时事件（严格对齐 packages/shared/src/schemas/sse.ts）
    if (mutation.eventType === 'item.created') {
      eventBus.publish(spaceId, {
        event: 'item.created',
        data: {
          space_id: spaceId,
          space_slug: spaceSlug,
          item: mutation.item,
          event_id: mutation.eventId,
        },
      });
    } else if (mutation.eventType === 'item.cued') {
      eventBus.publish(spaceId, {
        event: 'item.cued',
        data: {
          space_id: spaceId,
          space_slug: spaceSlug,
          item: mutation.item,
          event_id: mutation.eventId,
          cue_to_id: mutation.item.cue_to_id,
        },
      });
    } else if (mutation.eventType === 'item.status_changed') {
      eventBus.publish(spaceId, {
        event: 'item.status_changed',
        data: {
          space_id: spaceId,
          space_slug: spaceSlug,
          item: mutation.item,
          event_id: mutation.eventId,
          from_status: mutation.fromStatus ?? mutation.item.status,
          to_status: mutation.toStatus ?? mutation.item.status,
        },
      });
    } else if (mutation.eventType === 'item.reverted') {
      eventBus.publish(spaceId, {
        event: 'item.reverted',
        data: {
          space_id: spaceId,
          space_slug: spaceSlug,
          item: mutation.item,
          event_id: mutation.eventId,
          reverted_event_id: mutation.revertedEventId ?? '',
        },
      });
    } else {
      eventBus.publish(spaceId, {
        event: 'item.updated',
        data: {
          space_id: spaceId,
          space_slug: spaceSlug,
          item: mutation.item,
          event_id: mutation.eventId,
          diff: mutation.diff,
        },
      });
    }

    // 2. 入队 Outgoing Webhook 并触发首轮异步投递
    webhookService.enqueueForMutation(mutation);

    // 3. 触发关联 Git Issue 的外推同步（git_sync 来源内部自动跳过防回环）
    gitSyncService.handleLocalMutation(mutation);
  });
}

/** 初始化 CueDo Server 完整依赖容器 */
export function createAppContext(
  options: CreateAppContextOptions = {},
): AppContext {
  const env = options.env ?? process.env;
  const dataDir = resolve(options.dataDir ?? env.CUEDO_DATA_DIR ?? './data');
  const dbPath = options.dbPath ?? resolve(dataDir, 'cuedo.db');
  const fetchFn = options.fetchFn ?? fetch;

  const { sqlite, db } = createDatabase(dbPath);
  const settings = new SettingsService(db, env);
  const blobStore = new BlobStoreManager(
    dataDir,
    settings,
    options.s3StoreOverride,
  );
  const integrations = integrationConfig(env);
  const feishu = new FeishuService(db,integrations,fetchFn);
  const eventBus = new EventBus();
  const itemService = new ItemService(db);
  const webhookService = new WebhookService(db, itemService, fetchFn);
  const gitSyncService = new GitSyncService(db, itemService, settings, fetchFn);
  const llmRouter = new LlmRouterService(
    db,
    settings,
    itemService,
    blobStore,
    fetchFn,
  );

  const unwire = wireMutationSideEffects(
    itemService,
    eventBus,
    webhookService,
    gitSyncService,
  );

  const stopNotifications = itemService.onMutation(mutation=>feishu.onMutation(mutation));
  if (options.enableBackgroundWorkers !== false) {
    feishu.start();
    webhookService.startWorker(5000);
  }

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    unwire();
    stopNotifications();
    feishu.stop();
    webhookService.stopWorker();
    eventBus.clear();
    try {
      sqlite.close();
    } catch {
      // 忽略重复关闭异常
    }
  };

  return {
    sqlite,
    db,
    dataDir,
    staticDir: options.staticDir ?? env.CUEDO_STATIC_DIR,
    env,
    integrations,feishu,fetchFn,
    settings,
    blobStore,
    eventBus,
    itemService,
    webhookService,
    gitSyncService,
    llmRouter,
    close,
  };
}
