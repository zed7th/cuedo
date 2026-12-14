import type { InstanceRole } from '@cuedo/shared';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

// ============================================================================
// CueDo V1 全量 SQLite / Drizzle 表结构定义（严格对齐 docs/V1_SPEC.md 第 2 节）
// ============================================================================

/** 2.1 actors：人机同构参与者 */
export const actors = sqliteTable('actors', {
  id: text('id').primaryKey(),
  handle: text('handle').notNull().unique(),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['human', 'agent'] }).notNull(),
  description: text('description'),
  ownerId: text('owner_id'),
  passwordHash: text('password_hash'),
  instanceRole: text('instance_role')
    .$type<InstanceRole>()
    .notNull()
    .default('member'),
  createdAt: text('created_at').notNull(),
});

/** 2.2 api_tokens：空间白名单硬隔离凭证 */
export const apiTokens = sqliteTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    tokenPrefix: text('token_prefix').notNull(),
    allowedSpaceIds: text('allowed_space_ids'),
    lastUsedAt: text('last_used_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_api_tokens_actor').on(table.actorId)],
);

/** 2.3 spaces：平等空间 */
export const spaces = sqliteTable('spaces', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  nextSeq: integer('next_seq').notNull().default(1),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** 2.4 space_members：空间成员 */
export const spaceMembers = sqliteTable(
  'space_members',
  {
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'member'] }).notNull().default('member'),
    joinedAt: text('joined_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.spaceId, table.actorId] }),
    index('idx_space_members_actor').on(table.actorId),
  ],
);

/** 2.5 invite_links：免 SMTP 邀请加入 */
export const inviteLinks = sqliteTable(
  'invite_links',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    role: text('role', { enum: ['owner', 'member'] }).notNull().default('member'),
    createdBy: text('created_by')
      .notNull()
      .references(() => actors.id),
    maxUses: integer('max_uses'),
    usedCount: integer('used_count').notNull().default(0),
    expiresAt: text('expires_at'),
    revokedAt: text('revoked_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_invite_links_space').on(table.spaceId)],
);

/** 2.6 items：任务与活快照 */
export const items = sqliteTable(
  'items',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    title: text('title').notNull(),
    status: text('status', {
      enum: ['todo', 'doing', 'cue', 'done', 'canceled'],
    })
      .notNull()
      .default('todo'),
    priority: text('priority', { enum: ['urgent', 'high', 'normal', 'low'] })
      .notNull()
      .default('normal'),
    tags: text('tags').notNull().default('[]'),
    creatorId: text('creator_id')
      .notNull()
      .references(() => actors.id),
    assigneeId: text('assignee_id').references(() => actors.id, {
      onDelete: 'set null',
    }),
    cueToId: text('cue_to_id').references(() => actors.id, {
      onDelete: 'set null',
    }),
    parentSeq: integer('parent_seq'),
    snapshot: text('snapshot').notNull(),
    version: integer('version').notNull().default(1),
    dueAt: text('due_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    completedAt: text('completed_at'),
  },
  (table) => [
    uniqueIndex('idx_items_space_seq').on(table.spaceId, table.seq),
    index('idx_items_space_status').on(table.spaceId, table.status),
    index('idx_items_cue_lookup').on(table.status, table.cueToId),
    index('idx_items_assignee_status').on(table.assigneeId, table.status),
  ],
);

/** 2.7 events：只追加审计流水与一键 Undo 底座 */
export const events = sqliteTable(
  'events',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    itemSeq: integer('item_seq').notNull(),
    itemVersion: integer('item_version').notNull(),
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id),
    source: text('source', {
      enum: ['web_chat', 'ui', 'mcp', 'cli', 'git_sync', 'api'],
    }).notNull(),
    type: text('type', {
      enum: [
        'item.created',
        'item.updated',
        'item.status_changed',
        'item.cued',
        'item.assigned',
        'item.reverted',
        'external.synced',
      ],
    }).notNull(),
    rawInput: text('raw_input'),
    diff: text('diff').notNull(),
    prevState: text('prev_state'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_events_space_created').on(table.spaceId, table.createdAt),
    index('idx_events_item_ver').on(table.itemId, table.itemVersion),
  ],
);

/** 2.8 attachments：附件元数据 */
export const attachments = sqliteTable(
  'attachments',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    itemId: text('item_id').references(() => items.id, { onDelete: 'set null' }),
    uploaderId: text('uploader_id')
      .notNull()
      .references(() => actors.id),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    storageDriver: text('storage_driver', { enum: ['local', 's3'] }).notNull(),
    storageKey: text('storage_key').notNull(),
    caption: text('caption'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_attachments_space').on(table.spaceId),
    index('idx_attachments_item').on(table.itemId),
  ],
);

/** 2.9a git_integrations：空间级 Git 仓库集成配置 */
export const gitIntegrations = sqliteTable(
  'git_integrations',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['github', 'gitlab', 'gitea'] }).notNull(),
    baseUrl: text('base_url'),
    repo: text('repo').notNull(),
    accessToken: text('access_token').notNull(),
    webhookSecret: text('webhook_secret').notNull(),
    syncDirection: text('sync_direction', {
      enum: ['bidirectional', 'pull_only', 'push_only'],
    })
      .notNull()
      .default('bidirectional'),
    cueLabel: text('cue_label').notNull().default('cue'),
    autoSyncNewItems: integer('auto_sync_new_items').notNull().default(0),
    enabled: integer('enabled').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_git_integrations_space').on(table.spaceId)],
);

/** 2.9b external_links：Git Issue 双向映射 */
export const externalLinks = sqliteTable(
  'external_links',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    integrationId: text('integration_id').references(() => gitIntegrations.id, {
      onDelete: 'set null',
    }),
    provider: text('provider', { enum: ['github', 'gitlab', 'gitea'] }).notNull(),
    repo: text('repo').notNull(),
    externalId: text('external_id').notNull(),
    externalUrl: text('external_url').notNull(),
    syncDirection: text('sync_direction', {
      enum: ['bidirectional', 'pull_only', 'push_only'],
    })
      .notNull()
      .default('bidirectional'),
    lastSyncedHash: text('last_synced_hash').notNull(),
    lastSyncedAt: text('last_synced_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_external_links_remote').on(
      table.provider,
      table.repo,
      table.externalId,
    ),
    uniqueIndex('idx_external_links_item_repo').on(
      table.itemId,
      table.provider,
      table.repo,
    ),
  ],
);

/** 2.10a webhooks：空间级 Outgoing Webhook */
export const webhooks = sqliteTable(
  'webhooks',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    url: text('url').notNull(),
    secret: text('secret').notNull(),
    events: text('events').notNull().default('["*"]'),
    enabled: integer('enabled').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_webhooks_space').on(table.spaceId)],
);

/** 2.10b webhook_deliveries：Outgoing Webhook 投递与重试队列 */
export const webhookDeliveries = sqliteTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    webhookId: text('webhook_id')
      .notNull()
      .references(() => webhooks.id, { onDelete: 'cascade' }),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['pending', 'success', 'failed'] })
      .notNull()
      .default('pending'),
    attempt: integer('attempt').notNull().default(0),
    nextRetryAt: text('next_retry_at'),
    responseStatus: integer('response_status'),
    responseBody: text('response_body'),
    errorMessage: text('error_message'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_webhook_deliveries_pending').on(table.status, table.nextRetryAt),
    index('idx_webhook_deliveries_webhook').on(table.webhookId, table.createdAt),
  ],
);

/** 2.11 app_settings：自托管实例运行配置 */
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** 外部身份只保留稳定标识和显示名，不存 OAuth 令牌。 */
export const identities = sqliteTable(
  'identities',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['oidc', 'feishu'] }).notNull(),
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    tenantKey: text('tenant_key'),
    name: text('name').notNull(),
    mentions: integer('mentions', { mode: 'boolean' }).notNull().default(true),
    cue: integer('cue', { mode: 'boolean' }).notNull().default(true),
    assignments: integer('assignments', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_identities_subject').on(t.provider, t.issuer, t.subject),
    uniqueIndex('idx_identities_actor').on(t.actorId, t.provider),
  ],
);

export const itemComments = sqliteTable(
  'item_comments',
  {
    id: text('id').primaryKey(),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => actors.id),
    body: text('body').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('idx_comments_item').on(t.itemId, t.createdAt)],
);

/** 以身份绑定为单位排队，解绑自动清除待投递消息。 */
export const feishuDeliveries = sqliteTable(
  'feishu_deliveries',
  {
    id: text('id').primaryKey(),
    identityId: text('identity_id')
      .notNull()
      .references(() => identities.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    senderId: text('sender_id')
      .notNull()
      .references(() => actors.id),
    reason: text('reason', {
      enum: ['mentions', 'cue', 'assignments'],
    }).notNull(),
    status: text('status', { enum: ['pending', 'sent', 'failed'] })
      .notNull()
      .default('pending'),
    attempt: integer('attempt').notNull().default(0),
    nextAt: text('next_at').notNull(),
    error: text('error'),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_feishu_event').on(t.eventId, t.identityId),
    index('idx_feishu_retry').on(t.status, t.nextAt),
  ],
);

export const schema = {
  identities,
  itemComments,
  feishuDeliveries,
  actors,
  apiTokens,
  spaces,
  spaceMembers,
  inviteLinks,
  items,
  events,
  attachments,
  gitIntegrations,
  externalLinks,
  webhooks,
  webhookDeliveries,
  appSettings,
};
