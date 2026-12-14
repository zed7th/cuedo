import { z } from 'zod';
import { API_TOKEN_PREFIX } from '../constants.ts';
import { ActorSummarySchema, SlugSchema, SpaceSchema } from './domain.ts';

export const CLI_AUTHORIZE_PATH = '/cli/authorize';
export const CLI_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CliUserCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp('^[' + CLI_CODE_ALPHABET + ']{4}-?[' + CLI_CODE_ALPHABET + ']{4}$'),
    '请输入终端显示的 8 位验证码',
  )
  .transform((value) => value.slice(0, 4) + '-' + value.slice(-4));

export const CliPollRequestSchema = z.object({ device_code: z.string().regex(/^[a-f0-9]{64}$/) });
export const CliLoginStartSchema = CliPollRequestSchema.extend({
  user_code: CliUserCodeSchema,
  expires_in: z.number().int().positive().max(900),
  interval: z.number().int().positive().max(30),
});
export type CliLoginStart = z.infer<typeof CliLoginStartSchema>;

export const CliVerifyRequestSchema = z.object({ user_code: CliUserCodeSchema });
export const CliLoginOptionsSchema = z.object({
  identities: z.array(
    z.object({
      actor: ActorSummarySchema,
      spaces: z.array(SpaceSchema.pick({ id: true, name: true, slug: true })),
    }),
  ),
});
export type CliLoginOptions = z.infer<typeof CliLoginOptionsSchema>;

export const CliDecisionSchema = z.discriminatedUnion('decision', [
  CliVerifyRequestSchema.extend({ decision: z.literal('deny') }),
  CliVerifyRequestSchema.extend({
    decision: z.literal('approve'),
    actor_id: z.string().min(1),
    // 首个空间作为默认空间，必须显式选定至少一个空间。
    space_ids: z.array(z.string().min(1)).min(1, '请至少选择一个空间'),
  }),
]);
export type CliDecision = z.infer<typeof CliDecisionSchema>;

export const CliPollResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('denied') }),
  z.object({ status: z.literal('expired') }),
  z.object({
    status: z.literal('approved'),
    token: z.string().startsWith(API_TOKEN_PREFIX).min(32),
    actor: ActorSummarySchema,
    space: SlugSchema,
  }),
]);
export type CliPollResponse = z.infer<typeof CliPollResponseSchema>;
