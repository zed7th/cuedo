import { z } from 'zod';
import { ActorSummarySchema, HandleSchema, IsoDateTimeSchema } from './domain.ts';

/** 提供方配置只返回可展示的状态，不向浏览器发送凭据或第三方用户标识。 */
export const ConnectionProviderSchema = z.enum(['oidc', 'feishu']);
export type ConnectionProvider = z.infer<typeof ConnectionProviderSchema>;

export const AuthProvidersSchema = z.object({
  oidc: z.boolean(),
  oidc_name: z.string(),
  feishu: z.boolean(),
});
export type AuthProviders = z.infer<typeof AuthProvidersSchema>;

export const StartAuthorizationSchema = z.discriminatedUnion('intent', [
  z.object({ intent: z.literal('link'), provider: ConnectionProviderSchema }),
  z.object({
    intent: z.literal('login'),
    provider: z.literal('oidc'),
    return_to: z.string().max(1024).optional(),
  }),
  z.object({
    intent: z.literal('join'),
    provider: z.literal('oidc'),
    invite_token: z.string().min(1).max(256),
    handle: HandleSchema,
    name: z.string().trim().min(1, '请填写姓名').max(80, '姓名最多 80 个字符'),
  }),
]);
export type StartAuthorization = z.infer<typeof StartAuthorizationSchema>;
export const AuthorizationResponseSchema = z.object({ url: z.string().url() });
export type AuthorizationResponse = z.infer<typeof AuthorizationResponseSchema>;
export const DisconnectRequestSchema = z.object({ provider: ConnectionProviderSchema });
export const ConnectionResultSchema = z.object({ ok: z.literal(true) });
export type ConnectionResult = z.infer<typeof ConnectionResultSchema>;

export const FeishuPreferencesSchema = z.object({
  mentions: z.boolean(),
  cue: z.boolean(),
  assignments: z.boolean(),
});
export type FeishuPreferences = z.infer<typeof FeishuPreferencesSchema>;

const ConnectionInfoSchema = z.object({
  linked: z.boolean(),
  name: z.string().nullable(),
  callback_url: z.string().nullable(),
  issue: z.string().nullable(),
});
export const MyConnectionsSchema = z.object({
  oidc: ConnectionInfoSchema.extend({ can_disconnect: z.boolean() }),
  feishu: ConnectionInfoSchema.extend({
    preferences: FeishuPreferencesSchema,
    last_delivery: z
      .object({
        status: z.enum(['pending', 'sent', 'failed']),
        at: IsoDateTimeSchema,
        error: z.string().nullable(),
      })
      .nullable(),
  }),
});
export type MyConnections = z.infer<typeof MyConnectionsSchema>;

export const MAX_COMMENT_LENGTH = 8000;
export const CreateCommentRequestSchema = z.object({
  body: z.string().trim().min(1, '请填写评论').max(MAX_COMMENT_LENGTH, '评论最多 8000 个字符'),
});
export type CreateCommentRequest = z.infer<typeof CreateCommentRequestSchema>;
export const ItemCommentSchema = CreateCommentRequestSchema.extend({
  id: z.string().min(1),
  item_id: z.string().min(1),
  actor: ActorSummarySchema,
  created_at: IsoDateTimeSchema,
});
export type ItemComment = z.infer<typeof ItemCommentSchema>;
export const ListCommentsResponseSchema = z.object({ comments: z.array(ItemCommentSchema) });
export type ListCommentsResponse = z.infer<typeof ListCommentsResponseSchema>;
export const CreateCommentResponseSchema = z.object({ comment: ItemCommentSchema });
export type CreateCommentResponse = z.infer<typeof CreateCommentResponseSchema>;
export const DeleteCommentResponseSchema = z.object({ ok: z.literal(true) });
export type DeleteCommentResponse = z.infer<typeof DeleteCommentResponseSchema>;
