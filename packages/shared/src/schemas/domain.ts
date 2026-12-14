import { z } from 'zod';
import {
  ACTOR_KINDS,
  BOARD_COLUMNS,
  EVENT_SOURCES,
  EVENT_TYPES,
  GIT_PROVIDERS,
  HANDLE_REGEX,
  ITEM_LINK_KINDS,
  ITEM_PRIORITIES,
  ITEM_STATUSES,
  LLM_PROVIDERS,
  MAX_TAG_LENGTH,
  MAX_TAGS_COUNT,
  MAX_TITLE_LENGTH,
  SLUG_REGEX,
  SPACE_ROLES,
  STORAGE_DRIVERS,
  SYNC_DIRECTIONS,
  WEBHOOK_DELIVERY_STATUSES,
} from '../constants.ts';

// --- 基础枚举与标量校验 Schema ---

export const ItemStatusSchema = z.enum(ITEM_STATUSES);
export const BoardColumnSchema = z.enum(BOARD_COLUMNS);
export const ItemPrioritySchema = z.enum(ITEM_PRIORITIES);
export const ActorKindSchema = z.enum(ACTOR_KINDS);
export const SpaceRoleSchema = z.enum(SPACE_ROLES);
export const ItemLinkKindSchema = z.enum(ITEM_LINK_KINDS);
export const EventSourceSchema = z.enum(EVENT_SOURCES);
export const EventTypeSchema = z.enum(EVENT_TYPES);
export const StorageDriverSchema = z.enum(STORAGE_DRIVERS);
export const GitProviderSchema = z.enum(GIT_PROVIDERS);
export const SyncDirectionSchema = z.enum(SYNC_DIRECTIONS);
export const WebhookDeliveryStatusSchema = z.enum(WEBHOOK_DELIVERY_STATUSES);
export const LlmProviderSchema = z.enum(LLM_PROVIDERS);

/** 合法的 Actor handle（小写字母数字开头，2~32 位） */
export const HandleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(HANDLE_REGEX, 'handle 必须为 2-32 位小写字母、数字、下划线或连字符，且以字母或数字开头');

/** 合法的 Space slug（小写字母数字开头，1~48 位） */
export const SlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(SLUG_REGEX, 'slug 必须为 1-48 位小写字母、数字或连字符，且以字母或数字开头');

/** ISO 8601 日期时间字符串（容许时区偏移或 Z 结尾） */
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });

/** 单个任务标签 */
export const TagSchema = z.string().trim().min(1).max(MAX_TAG_LENGTH);

/** 任务标签数组 */
export const TagsArraySchema = z.array(TagSchema).max(MAX_TAGS_COUNT);

// --- 参与者（Actor）与凭证（ApiToken） ---

/** 脱敏后的 Actor 精简视图（嵌入任务卡片、成员列表、事件流水） */
export const ActorSummarySchema = z.object({
  id: z.string().min(1),
  handle: HandleSchema,
  name: z.string().min(1).max(80),
  kind: ActorKindSchema,
  description: z.string().max(300).nullable(),
  owner_id: z.string().nullable(),
});
export type ActorSummary = z.infer<typeof ActorSummarySchema>;

export const ActorSchema = ActorSummarySchema.extend({
  created_at: IsoDateTimeSchema,
});
export type Actor = z.infer<typeof ActorSchema>;

/** 脱敏后的 API Token 元数据（不含明文与哈希） */
export const ApiTokenSchema = z.object({
  id: z.string().min(1),
  actor_id: z.string().min(1),
  actor: ActorSummarySchema.optional(),
  name: z.string().min(1).max(80),
  token_prefix: z.string().min(1),
  allowed_space_ids: z.array(z.string().min(1)).nullable(),
  last_used_at: IsoDateTimeSchema.nullable(),
  created_at: IsoDateTimeSchema,
});
export type ApiToken = z.infer<typeof ApiTokenSchema>;

// --- 空间（Space）、成员与邀请链接 ---

export const SpaceSchema = z.object({
  id: z.string().min(1),
  slug: SlugSchema,
  name: z.string().min(1).max(80),
  description: z.string().max(500).nullable(),
  next_seq: z.number().int().positive(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type Space = z.infer<typeof SpaceSchema>;

/** 左侧空间列表使用的聚合摘要 */
export const SpaceSummarySchema = SpaceSchema.extend({
  member_count: z.number().int().nonnegative(),
  active_count: z.number().int().nonnegative(),
  cue_count: z.number().int().nonnegative(),
  my_role: SpaceRoleSchema,
});
export type SpaceSummary = z.infer<typeof SpaceSummarySchema>;

export const SpaceMemberSchema = z.object({
  space_id: z.string().min(1),
  actor_id: z.string().min(1),
  role: SpaceRoleSchema,
  joined_at: IsoDateTimeSchema,
  actor: ActorSummarySchema,
});
export type SpaceMember = z.infer<typeof SpaceMemberSchema>;

export const InviteLinkSchema = z.object({
  id: z.string().min(1),
  space_id: z.string().min(1),
  token: z.string().min(1),
  role: SpaceRoleSchema,
  created_by: z.string().min(1),
  max_uses: z.number().int().positive().nullable(),
  used_count: z.number().int().nonnegative(),
  expires_at: IsoDateTimeSchema.nullable(),
  revoked_at: IsoDateTimeSchema.nullable(),
  created_at: IsoDateTimeSchema,
  invite_url: z.string().optional(),
});
export type InviteLink = z.infer<typeof InviteLinkSchema>;

// --- 附件与外部 Git Issue 映射 ---

export const AttachmentSchema = z.object({
  id: z.string().min(1),
  space_id: z.string().min(1),
  item_id: z.string().nullable(),
  uploader_id: z.string().min(1),
  filename: z.string().min(1).max(255),
  mime_type: z.string().min(1).max(128),
  size_bytes: z.number().int().nonnegative(),
  storage_driver: StorageDriverSchema,
  storage_key: z.string().min(1),
  caption: z.string().max(1000).nullable(),
  url: z.string().min(1),
  created_at: IsoDateTimeSchema,
});
export type Attachment = z.infer<typeof AttachmentSchema>;

export const ExternalLinkSchema = z.object({
  id: z.string().min(1),
  space_id: z.string().min(1),
  item_id: z.string().min(1),
  integration_id: z.string().nullable(),
  provider: GitProviderSchema,
  repo: z.string().min(1),
  external_id: z.string().min(1),
  external_url: z.string().url(),
  sync_direction: SyncDirectionSchema,
  last_synced_hash: z.string(),
  last_synced_at: IsoDateTimeSchema,
});
export type ExternalLink = z.infer<typeof ExternalLinkSchema>;

export const GitIntegrationSchema = z.object({
  id: z.string().min(1),
  space_id: z.string().min(1),
  provider: GitProviderSchema,
  base_url: z.string().url().nullable(),
  repo: z.string().min(1),
  has_token: z.boolean(),
  sync_direction: SyncDirectionSchema,
  cue_label: z.string().max(64),
  auto_sync_new_items: z.boolean(),
  enabled: z.boolean(),
  webhook_url: z.string().optional(),
  webhook_secret: z.string().optional(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type GitIntegration = z.infer<typeof GitIntegrationSchema>;

// --- 任务（Item）与活快照（Living Snapshot） ---

export const ItemLinkSchema = z.object({
  label: z.string().trim().min(1).max(120),
  uri: z.string().trim().min(1).max(2048),
  kind: ItemLinkKindSchema,
});
export type ItemLink = z.infer<typeof ItemLinkSchema>;

/** 活快照结构：人机共读的唯一纯净真相 */
export const ItemSnapshotSchema = z.object({
  body: z.string().default(''),
  notes: z.array(z.string().trim().min(1)).default([]),
  progress: z.string().nullable().default(null),
  links: z.array(ItemLinkSchema).default([]),
  attachment_ids: z.array(z.string().min(1)).default([]),
});
export type ItemSnapshot = z.infer<typeof ItemSnapshotSchema>;

/** 存入 events.prev_state 用于完整一键 Undo 的任务状态切片 */
export const ItemUndoStateSchema = z.object({
  title: z.string().min(1).max(MAX_TITLE_LENGTH),
  status: ItemStatusSchema,
  priority: ItemPrioritySchema,
  tags: z.array(z.string()),
  assignee_id: z.string().nullable(),
  cue_to_id: z.string().nullable(),
  parent_seq: z.number().int().positive().nullable(),
  snapshot: ItemSnapshotSchema,
  due_at: IsoDateTimeSchema.nullable(),
  completed_at: IsoDateTimeSchema.nullable(),
});
export type ItemUndoState = z.infer<typeof ItemUndoStateSchema>;

export const ItemSchema = z.object({
  id: z.string().min(1),
  space_id: z.string().min(1),
  seq: z.number().int().positive(),
  title: z.string().min(1).max(MAX_TITLE_LENGTH),
  status: ItemStatusSchema,
  priority: ItemPrioritySchema,
  tags: z.array(z.string()),
  creator_id: z.string().min(1),
  assignee_id: z.string().nullable(),
  cue_to_id: z.string().nullable(),
  parent_seq: z.number().int().positive().nullable(),
  snapshot: ItemSnapshotSchema,
  version: z.number().int().positive(),
  due_at: IsoDateTimeSchema.nullable(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
  completed_at: IsoDateTimeSchema.nullable(),
});
export type Item = z.infer<typeof ItemSchema>;

/** 带关联信息的任务完整视图（API 列表、详情、全局 Cue 聚合、SSE 推送共用） */
export const ItemWithRelationsSchema = ItemSchema.extend({
  space_slug: SlugSchema.optional(),
  space_name: z.string().optional(),
  creator: ActorSummarySchema.optional(),
  assignee: ActorSummarySchema.nullable().optional(),
  cue_to: ActorSummarySchema.nullable().optional(),
  attachments: z.array(AttachmentSchema).optional(),
  external_links: z.array(ExternalLinkSchema).optional(),
});
export type ItemWithRelations = z.infer<typeof ItemWithRelationsSchema>;

/** 紧凑任务索引项（供 MCP list_tasks 与高密度列表检索） */
export const ItemIndexEntrySchema = z.object({
  id: z.string().min(1),
  space_id: z.string().min(1),
  space_slug: SlugSchema,
  seq: z.number().int().positive(),
  title: z.string(),
  status: ItemStatusSchema,
  priority: ItemPrioritySchema,
  tags: z.array(z.string()),
  assignee_handle: HandleSchema.nullable(),
  cue_to_handle: HandleSchema.nullable(),
  parent_seq: z.number().int().positive().nullable(),
  progress: z.string().nullable(),
  version: z.number().int().positive(),
  due_at: IsoDateTimeSchema.nullable(),
  updated_at: IsoDateTimeSchema,
});
export type ItemIndexEntry = z.infer<typeof ItemIndexEntrySchema>;

// --- 审计事件流水（Event） ---

export const FieldDiffSchema = z.object({
  from: z.unknown(),
  to: z.unknown(),
});
export type FieldDiff = z.infer<typeof FieldDiffSchema>;

export const EventDiffSchema = z.record(z.string(), FieldDiffSchema);
export type EventDiff = z.infer<typeof EventDiffSchema>;

export const ItemEventSchema = z.object({
  id: z.string().min(1),
  space_id: z.string().min(1),
  item_id: z.string().min(1),
  item_seq: z.number().int().positive(),
  item_version: z.number().int().positive(),
  actor_id: z.string().min(1),
  actor: ActorSummarySchema.optional(),
  source: EventSourceSchema,
  type: EventTypeSchema,
  raw_input: z.string().nullable(),
  diff: EventDiffSchema,
  prev_state: ItemUndoStateSchema.nullable(),
  created_at: IsoDateTimeSchema,
});
export type ItemEvent = z.infer<typeof ItemEventSchema>;

// --- Outgoing Webhook 与投递记录 ---

export const WebhookSchema = z.object({
  id: z.string().min(1),
  space_id: z.string().min(1),
  name: z.string().min(1).max(80),
  url: z.string().url(),
  events: z.array(z.union([EventTypeSchema, z.literal('*')])).min(1),
  enabled: z.boolean(),
  secret: z.string().optional(),
  has_secret: z.boolean().optional(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type Webhook = z.infer<typeof WebhookSchema>;

export const WebhookDeliverySchema = z.object({
  id: z.string().min(1),
  webhook_id: z.string().min(1),
  event_id: z.string().min(1),
  status: WebhookDeliveryStatusSchema,
  attempt: z.number().int().nonnegative(),
  next_retry_at: IsoDateTimeSchema.nullable(),
  response_status: z.number().int().nullable(),
  response_body: z.string().nullable(),
  error_message: z.string().nullable(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type WebhookDelivery = z.infer<typeof WebhookDeliverySchema>;

// --- 系统运行配置视图（脱敏 + 环境变量覆盖标记） ---

export const InstanceRoleSchema = z.enum(['admin', 'member']);
export type InstanceRole = z.infer<typeof InstanceRoleSchema>;

export const AppSettingsViewSchema = z.object({
  feishu: z.object({
    enabled: z.boolean(),
    app_id: z.string(),
    has_app_secret: z.boolean(),
    tenant_key: z.string(),
    callback_url: z.string().nullable(),
    issue: z.string().nullable(),
  }),
  oidc: z.object({
    name: z.string(),
    issuer: z.string(),
    callback_url: z.string().nullable(),
    issue: z.string().nullable(),
  }),
  instance: z.object({
    name: z.string(),
    public_url: z.string(),
  }),
  llm: z.object({
    provider: LlmProviderSchema,
    base_url: z.string(),
    model: z.string(),
    has_api_key: z.boolean(),
  }),
  storage: z.object({
    driver: StorageDriverSchema,
    s3_endpoint: z.string(),
    s3_bucket: z.string(),
    s3_region: z.string(),
    has_s3_credentials: z.boolean(),
  }),
  env_overridden: z.record(z.string(), z.boolean()),
});
export type AppSettingsView = z.infer<typeof AppSettingsViewSchema>;
