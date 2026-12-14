import { z } from 'zod';
import { API_ERROR_CODES, MAX_TITLE_LENGTH } from '../constants.ts';
import {
  ActorKindSchema,
  ActorSummarySchema,
  ApiTokenSchema,
  AppSettingsViewSchema,
  InstanceRoleSchema,
  EventDiffSchema,
  EventSourceSchema,
  EventTypeSchema,
  GitProviderSchema,
  HandleSchema,
  IsoDateTimeSchema,
  ItemIndexEntrySchema,
  ItemLinkSchema,
  ItemPrioritySchema,
  ItemStatusSchema,
  ItemWithRelationsSchema,
  LlmProviderSchema,
  SlugSchema,
  SpaceMemberSchema,
  SpaceRoleSchema,
  SpaceSchema,
  SpaceSummarySchema,
  StorageDriverSchema,
  SyncDirectionSchema,
  TagsArraySchema,
} from './domain.ts';

// --- 统一错误响应 ---

export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

// --- 健康检查与身份认证 ---

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  needs_setup: z.boolean(),
  llm_configured: z.boolean(),
  storage_driver: StorageDriverSchema,
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const SetupRequestSchema = z.object({
  handle: HandleSchema,
  name: z.string().trim().min(1).max(80),
  password: z.string().min(8, '密码长度至少 8 位').max(128),
  initial_space_name: z.string().trim().min(1).max(80).optional(),
  initial_space_slug: SlugSchema.optional(),
});
export type SetupRequest = z.infer<typeof SetupRequestSchema>;

export const LoginRequestSchema = z.object({
  handle: HandleSchema,
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const CueSummarySchema = z.object({
  cue_count: z.number().int().nonnegative(),
  doing_count: z.number().int().nonnegative(),
});
export type CueSummary = z.infer<typeof CueSummarySchema>;

export const AuthMeResponseSchema = z.object({
  instance_role: InstanceRoleSchema,
  actor: ActorSummarySchema,
  spaces: z.array(SpaceSummarySchema),
  cue_summary: CueSummarySchema,
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

/** 我的任务按待验收、进行中和待办分组 */
export const GlobalCueResponseSchema = z.object({
  cue_items: z.array(ItemWithRelationsSchema),
  doing_items: z.array(ItemWithRelationsSchema),
  todo_items: z.array(ItemWithRelationsSchema),
});
export type GlobalCueResponse = z.infer<typeof GlobalCueResponseSchema>;

// --- 空间、成员与免 SMTP 邀请 ---

export const CreateSpaceRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  slug: SlugSchema.optional(),
  description: z.string().trim().max(500).nullable().optional(),
});
export type CreateSpaceRequest = z.infer<typeof CreateSpaceRequestSchema>;

export const UpdateSpaceRequestSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  slug: SlugSchema.optional(),
  description: z.string().trim().max(500).nullable().optional(),
});
export type UpdateSpaceRequest = z.infer<typeof UpdateSpaceRequestSchema>;

export const SpaceDetailResponseSchema = z.object({
  space: SpaceSummarySchema,
  members: z.array(SpaceMemberSchema),
});
export type SpaceDetailResponse = z.infer<typeof SpaceDetailResponseSchema>;

export const AddSpaceMemberRequestSchema = z
  .object({
    actor_id: z.string().min(1).optional(),
    handle: HandleSchema.optional(),
    role: SpaceRoleSchema.default('member'),
  })
  .refine((v) => Boolean(v.actor_id || v.handle), {
    message: '必须提供 actor_id 或 handle',
  });
export type AddSpaceMemberRequest = z.infer<typeof AddSpaceMemberRequestSchema>;

export const UpdateSpaceMemberRequestSchema = z.object({
  role: SpaceRoleSchema,
});
export type UpdateSpaceMemberRequest = z.infer<typeof UpdateSpaceMemberRequestSchema>;

export const CreateInviteRequestSchema = z.object({
  role: SpaceRoleSchema.default('member'),
  max_uses: z.number().int().positive().max(1000).nullable().optional(),
  expires_in_hours: z.number().positive().max(24 * 365).nullable().optional(),
});
export type CreateInviteRequest = z.infer<typeof CreateInviteRequestSchema>;

export const PublicInviteInfoSchema = z.object({
  valid: z.boolean(),
  reason: z.string().optional(),
  space: z
    .object({
      id: z.string(),
      slug: SlugSchema,
      name: z.string(),
      description: z.string().nullable(),
    })
    .optional(),
  role: SpaceRoleSchema.optional(),
  already_authenticated: z.boolean(),
});
export type PublicInviteInfo = z.infer<typeof PublicInviteInfoSchema>;

export const AcceptInviteRequestSchema = z.object({
  handle: HandleSchema.optional(),
  name: z.string().trim().min(1).max(80).optional(),
  password: z.string().min(8).max(128).optional(),
});
export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequestSchema>;

// --- 外部 Agent 与 API Token 管理 ---

export const ListActorsQuerySchema = z.object({
  kind: ActorKindSchema.optional(),
});

export const CreateAgentRequestSchema = z.object({
  handle: HandleSchema,
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).nullable().optional(),
});
export type CreateAgentRequest = z.infer<typeof CreateAgentRequestSchema>;

export const UpdateAgentRequestSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).nullable().optional(),
});
export type UpdateAgentRequest = z.infer<typeof UpdateAgentRequestSchema>;

export const CreateApiTokenRequestSchema = z.object({
  actor_id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  allowed_space_ids: z.array(z.string().min(1)).nullable(),
});
export type CreateApiTokenRequest = z.infer<typeof CreateApiTokenRequestSchema>;

export const CreateApiTokenResponseSchema = z.object({
  token_info: ApiTokenSchema,
  /** 明文 API Token，仅本次响应返回一次，请立即保存 */
  plain_token: z.string().min(1),
});
export type CreateApiTokenResponse = z.infer<typeof CreateApiTokenResponseSchema>;

// --- 任务确定性读写 ---

export const ListItemsQuerySchema = z.object({
  parent_seq: z.number().int().positive().optional(),
  statuses: z.array(ItemStatusSchema).optional(),
  assignee: z.string().trim().min(1).optional(),
  cue_to: z.string().trim().min(1).optional(),
  tag: z.string().trim().min(1).optional(),
  priority: ItemPrioritySchema.optional(),
  keyword: z.string().trim().min(1).optional(),
  include_canceled: z.boolean().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  offset: z.number().int().nonnegative().optional(),
});
export type ListItemsQuery = z.infer<typeof ListItemsQuerySchema>;

/** 会话接续只返回当前身份在单个空间的摘要，避免把正文和附件带入上下文。 */
export const TaskContextQuerySchema = z.object({
  limit: z.number().int().min(1).max(50).default(5),
  offset: z.number().int().nonnegative().default(0),
});
export type TaskContextQuery = z.infer<typeof TaskContextQuerySchema>;

export const TaskSummarySchema = ItemIndexEntrySchema.pick({
  seq: true,
  title: true,
  status: true,
  priority: true,
  version: true,
  parent_seq: true,
  progress: true,
  cue_to_handle: true,
  due_at: true,
  updated_at: true,
  assignee_handle: true,
});
export type TaskSummary = z.infer<typeof TaskSummarySchema>;

const TaskGroupSchema = z.object({
  total: z.number().int().nonnegative(),
  items: z.array(TaskSummarySchema),
});
export const TaskContextResponseSchema = z.object({
  space_slug: SlugSchema,
  actor: ActorSummarySchema.pick({ handle: true, kind: true }),
  doing: TaskGroupSchema,
  todo: TaskGroupSchema,
  cue: TaskGroupSchema,
  waiting: TaskGroupSchema,
});
export type TaskContextResponse = z.infer<typeof TaskContextResponseSchema>;

export const CreateItemRequestSchema = z.object({
  title: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
  status: z.enum(['todo', 'doing', 'cue', 'done']).optional(),
  priority: ItemPrioritySchema.optional(),
  tags: TagsArraySchema.optional(),
  assignee_id: z.string().nullable().optional(),
  assignee_handle: z.string().trim().min(1).nullable().optional(),
  cue_to_id: z.string().nullable().optional(),
  cue_to_handle: z.string().trim().min(1).nullable().optional(),
  parent_seq: z.number().int().positive().nullable().optional(),
  due_at: IsoDateTimeSchema.nullable().optional(),
  body: z.string().optional(),
  notes: z.array(z.string().trim().min(1)).optional(),
  progress: z.string().nullable().optional(),
  links: z.array(ItemLinkSchema).optional(),
  attachment_ids: z.array(z.string().min(1)).optional(),
  source: EventSourceSchema.optional(),
  raw_input: z.string().nullable().optional(),
});
export type CreateItemRequest = z.infer<typeof CreateItemRequestSchema>;

export const UpdateItemRequestSchema = z.object({
  expected_version: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
  status: ItemStatusSchema.optional(),
  priority: ItemPrioritySchema.optional(),
  tags: TagsArraySchema.optional(),
  tags_add: TagsArraySchema.optional(),
  tags_remove: TagsArraySchema.optional(),
  assignee_id: z.string().nullable().optional(),
  assignee_handle: z.string().trim().min(1).nullable().optional(),
  claim: z.boolean().optional().describe('仅认领未指派或自己名下的待办，需携带版本号'),
  cue_to_id: z.string().nullable().optional(),
  cue_to_handle: z.string().trim().min(1).nullable().optional(),
  parent_seq: z.number().int().positive().nullable().optional(),
  due_at: IsoDateTimeSchema.nullable().optional(),
  body: z.string().optional(),
  notes: z.array(z.string().trim().min(1)).optional(),
  add_notes: z.array(z.string().trim().min(1)).optional(),
  remove_notes: z.array(z.string().trim().min(1)).optional(),
  progress: z.string().nullable().optional(),
  links: z.array(ItemLinkSchema).optional(),
  add_links: z.array(ItemLinkSchema).optional(),
  remove_link_uris: z.array(z.string().min(1)).optional(),
  attachment_ids: z.array(z.string().min(1)).optional(),
  add_attachment_ids: z.array(z.string().min(1)).optional(),
  remove_attachment_ids: z.array(z.string().min(1)).optional(),
  source: EventSourceSchema.optional(),
  raw_input: z.string().nullable().optional(),
});
export type UpdateItemRequest = z.infer<typeof UpdateItemRequestSchema>;

export const CueItemRequestSchema = z.object({
  expected_version: z.number().int().positive().optional(),
  progress: z.string().trim().min(1).max(2000),
  cue_to_id: z.string().nullable().optional(),
  cue_to_handle: z.string().trim().min(1).nullable().optional(),
  add_links: z.array(ItemLinkSchema).optional(),
  add_notes: z.array(z.string().trim().min(1)).optional(),
  source: EventSourceSchema.optional(),
  raw_input: z.string().nullable().optional(),
});
export type CueItemRequest = z.infer<typeof CueItemRequestSchema>;

// --- Git Issue 双向同步集成 ---

export const CreateGitIntegrationRequestSchema = z.object({
  provider: GitProviderSchema,
  base_url: z.string().url().nullable().optional(),
  repo: z
    .string()
    .trim()
    .regex(/^[^/\s]+\/[^/\s]+$/, '仓库格式必须为 owner/repo'),
  access_token: z.string().trim().min(1),
  sync_direction: SyncDirectionSchema.default('bidirectional'),
  cue_label: z.string().trim().max(64).default('cue'),
  auto_sync_new_items: z.boolean().default(false),
  enabled: z.boolean().default(true),
});
export type CreateGitIntegrationRequest = z.infer<typeof CreateGitIntegrationRequestSchema>;

export const UpdateGitIntegrationRequestSchema = z.object({
  base_url: z.string().url().nullable().optional(),
  access_token: z.string().trim().min(1).optional(),
  sync_direction: SyncDirectionSchema.optional(),
  cue_label: z.string().trim().max(64).optional(),
  auto_sync_new_items: z.boolean().optional(),
  enabled: z.boolean().optional(),
  rotate_webhook_secret: z.boolean().optional(),
});
export type UpdateGitIntegrationRequest = z.infer<typeof UpdateGitIntegrationRequestSchema>;

export const CreateExternalLinkRequestSchema = z
  .object({
    integration_id: z.string().min(1),
    create_remote: z.boolean().default(false),
    external_id: z.string().trim().min(1).optional(),
    sync_direction: SyncDirectionSchema.optional(),
  })
  .refine((v) => v.create_remote || Boolean(v.external_id), {
    message: '必须设置 create_remote=true 或提供已有 external_id',
  });
export type CreateExternalLinkRequest = z.infer<typeof CreateExternalLinkRequestSchema>;

// --- Outgoing Webhooks ---

export const CreateWebhookRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  url: z.string().url(),
  secret: z.string().min(8).max(256).optional(),
  events: z.array(z.union([EventTypeSchema, z.literal('*')])).min(1).optional(),
  enabled: z.boolean().default(true),
});
export type CreateWebhookRequest = z.infer<typeof CreateWebhookRequestSchema>;

export const UpdateWebhookRequestSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  url: z.string().url().optional(),
  secret: z.string().min(8).max(256).optional(),
  events: z.array(z.union([EventTypeSchema, z.literal('*')])).min(1).optional(),
  enabled: z.boolean().optional(),
});
export type UpdateWebhookRequest = z.infer<typeof UpdateWebhookRequestSchema>;

/** Outgoing Webhook 标准投递负载 */
export const WebhookPayloadSchema = z.object({
  delivery_id: z.string(),
  event_id: z.string(),
  event_type: z.union([EventTypeSchema, z.literal('webhook.test')]),
  timestamp: IsoDateTimeSchema,
  space: SpaceSchema.pick({ id: true, slug: true, name: true }),
  actor: ActorSummarySchema,
  item: ItemWithRelationsSchema.nullable(),
  diff: EventDiffSchema,
});
export type WebhookPayload = z.infer<typeof WebhookPayloadSchema>;

export const TestWebhookResponseSchema = z.object({
  ok: z.boolean(),
  response_status: z.number().int().nullable(),
  response_body: z.string().nullable(),
  error_message: z.string().nullable(),
});
export type TestWebhookResponse = z.infer<typeof TestWebhookResponseSchema>;

// --- 系统运行配置更新 ---

export const InstanceMemberSchema = ActorSummarySchema.pick({
  id: true,
  name: true,
  handle: true,
}).extend({
  instance_role: InstanceRoleSchema,
});
export const InstanceMembersResponseSchema = z.object({
  members: z.array(InstanceMemberSchema),
});
export type InstanceMembersResponse = z.infer<
  typeof InstanceMembersResponseSchema
>;
export const ChangeInstanceRoleSchema = z.strictObject({
  instance_role: InstanceRoleSchema,
});
export type ChangeInstanceRole = z.infer<typeof ChangeInstanceRoleSchema>;

// 仅接收可从设置中心修改的字段，OIDC 由服务进程的环境变量管理。
export const UpdateAppSettingsRequestSchema = z.strictObject({
  feishu: z
    .strictObject({
      enabled: z.boolean().optional(),
      app_id: z.string().trim().max(128).optional(),
      app_secret: z
        .string()
        .trim()
        .min(1, '请输入新密钥或省略此字段')
        .max(500)
        .nullable()
        .optional(),
      tenant_key: z.string().trim().max(128).optional(),
    })
    .optional(),
  instance: z
    .object({
      name: z.string().trim().min(1).max(80).optional(),
      public_url: z.string().trim().max(500).optional(),
    })
    .optional(),
  llm: z
    .object({
      provider: LlmProviderSchema.optional(),
      base_url: z.string().trim().max(500).optional(),
      model: z.string().trim().max(120).optional(),
      api_key: z.string().max(500).optional(),
    })
    .optional(),
  storage: z
    .object({
      driver: StorageDriverSchema.optional(),
      s3_endpoint: z.string().trim().max(500).optional(),
      s3_bucket: z.string().trim().max(128).optional(),
      s3_region: z.string().trim().max(64).optional(),
      s3_access_key_id: z.string().max(256).optional(),
      s3_secret_access_key: z.string().max(256).optional(),
    })
    .optional(),
});
export type UpdateAppSettingsRequest = z.infer<typeof UpdateAppSettingsRequestSchema>;

export const UpdateAppSettingsResponseSchema = AppSettingsViewSchema;

export const TestLlmResponseSchema = z.object({
  ok: z.boolean(),
  latency_ms: z.number().nonnegative(),
  model: z.string(),
  message: z.string(),
});
export type TestLlmResponse = z.infer<typeof TestLlmResponseSchema>;
