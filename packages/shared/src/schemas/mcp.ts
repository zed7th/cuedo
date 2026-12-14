import { z } from 'zod';
import { MAX_TITLE_LENGTH } from '../constants.ts';
import {
  AttachmentSchema,
  EventDiffSchema,
  ExternalLinkSchema,
  IsoDateTimeSchema,
  ItemIndexEntrySchema,
  ItemLinkSchema,
  ItemPrioritySchema,
  ItemStatusSchema,
  ItemWithRelationsSchema,
  SlugSchema,
  TagsArraySchema,
} from './domain.ts';

// --- MCP 5 个正交 Tool 输入与输出 Schema ---

/** 可选空间参数（支持 slug 或 ULID；单授权空间时允许省略） */
export const McpSpaceParamSchema = z
  .string()
  .trim()
  .min(1)
  .describe('目标空间 slug 或 ID；若当前 Token 仅授权 1 个空间可省略');

/** 1. list_tasks */
export const McpListTasksInputSchema = z.object({
  space: McpSpaceParamSchema.optional(),
  statuses: z
    .array(ItemStatusSchema)
    .optional()
    .describe('状态筛选，默认 ["todo", "doing", "cue"]'),
  assignee: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('负责人 handle，也支持 "me" 或 "unassigned"'),
  cue_to: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('呼叫对象 handle，也支持 "me"'),
  parent_seq: z.number().int().positive().optional().describe('筛选指定空间中该父任务的直接子任务'),
  tag: z.string().trim().min(1).optional(),
  priority: ItemPrioritySchema.optional(),
  keyword: z.string().trim().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional().default(30),
}).refine((query) => query.parent_seq === undefined || !!query.space, {
  message: '按父任务筛选时请指定空间，避免跨空间短号混淆',
  path: ['space'],
});
export type McpListTasksInput = z.infer<typeof McpListTasksInputSchema>;

export const McpListTasksOutputSchema = z.object({
  items: z.array(ItemIndexEntrySchema),
  total: z.number().int().nonnegative(),
});
export type McpListTasksOutput = z.infer<typeof McpListTasksOutputSchema>;

/** 2. get_task */
export const McpGetTaskInputSchema = z.object({
  space: McpSpaceParamSchema.optional(),
  seq: z.number().int().positive().describe('任务短号（如 42）'),
});
export type McpGetTaskInput = z.infer<typeof McpGetTaskInputSchema>;

export const McpGetTaskOutputSchema = z.object({
  space_slug: SlugSchema,
  item: ItemWithRelationsSchema,
  attachments: z.array(AttachmentSchema),
  external_links: z.array(ExternalLinkSchema),
});
export type McpGetTaskOutput = z.infer<typeof McpGetTaskOutputSchema>;

/** 3. create_task */
export const McpCreateTaskInputSchema = z.object({
  space: McpSpaceParamSchema.optional(),
  title: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
  body: z.string().optional(),
  notes: z.array(z.string().trim().min(1)).optional(),
  priority: ItemPrioritySchema.optional(),
  tags: TagsArraySchema.optional(),
  assignee: z.string().trim().min(1).nullable().optional(),
  status: z.enum(['todo', 'doing', 'cue']).optional(),
  cue_to: z.string().trim().min(1).nullable().optional(),
  parent_seq: z.number().int().positive().nullable().optional(),
  due_at: IsoDateTimeSchema.nullable().optional(),
  links: z.array(ItemLinkSchema).optional(),
});
export type McpCreateTaskInput = z.infer<typeof McpCreateTaskInputSchema>;

export const McpCreateTaskOutputSchema = z.object({
  space_slug: SlugSchema,
  item: ItemWithRelationsSchema,
  event_id: z.string(),
});
export type McpCreateTaskOutput = z.infer<typeof McpCreateTaskOutputSchema>;

/** 4. update_task（强制 expected_version 乐观锁） */
export const McpUpdateTaskInputSchema = z.object({
  space: McpSpaceParamSchema.optional(),
  seq: z.number().int().positive(),
  expected_version: z
    .number()
    .int()
    .positive()
    .describe('乐观锁版本号，必须与最近一次读取的 item.version 一致'),
  title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
  status: ItemStatusSchema.optional(),
  assignee: z.string().trim().min(1).nullable().optional(),
  claim: z
    .boolean()
    .optional()
    .describe('认领未指派或自己名下的 todo 并转为 doing，不可与指派或其他状态变更混用'),
  cue_to: z.string().trim().min(1).nullable().optional(),
  priority: ItemPrioritySchema.optional(),
  body: z.string().optional(),
  add_notes: z.array(z.string().trim().min(1)).optional(),
  remove_notes: z.array(z.string().trim().min(1)).optional(),
  progress: z.string().nullable().optional(),
  add_links: z.array(ItemLinkSchema).optional(),
  remove_link_uris: z.array(z.string().min(1)).optional(),
  tags_add: TagsArraySchema.optional(),
  tags_remove: TagsArraySchema.optional(),
  due_at: IsoDateTimeSchema.nullable().optional(),
});
export type McpUpdateTaskInput = z.infer<typeof McpUpdateTaskInputSchema>;

export const McpUpdateTaskOutputSchema = z.object({
  space_slug: SlugSchema,
  item: ItemWithRelationsSchema,
  event_id: z.string(),
  diff: EventDiffSchema,
});
export type McpUpdateTaskOutput = z.infer<typeof McpUpdateTaskOutputSchema>;

/** 5. cue_task（AI 干完待验收或遇阻需拍板时的首选一等动作，强制 expected_version） */
export const McpCueTaskInputSchema = z.object({
  space: McpSpaceParamSchema.optional(),
  seq: z.number().int().positive(),
  expected_version: z
    .number()
    .int()
    .positive()
    .describe('乐观锁版本号，防并发覆写'),
  progress: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .describe('呼叫原因、验收要点、产出摘要或待拍板阻塞问题'),
  cue_to: z
    .string()
    .trim()
    .min(1)
    .nullable()
    .optional()
    .describe('呼叫目标成员 handle，留空默认呼叫任务 creator'),
  add_links: z.array(ItemLinkSchema).optional(),
  add_notes: z.array(z.string().trim().min(1)).optional(),
});
export type McpCueTaskInput = z.infer<typeof McpCueTaskInputSchema>;

export const McpCueTaskOutputSchema = z.object({
  space_slug: SlugSchema,
  item: ItemWithRelationsSchema,
  event_id: z.string(),
  cue_to_handle: z.string().nullable(),
});
export type McpCueTaskOutput = z.infer<typeof McpCueTaskOutputSchema>;

/** CAS 乐观锁 409 冲突载荷（REST 409 与 MCP 错误共用） */
export const VersionConflictDetailsSchema = z.object({
  expected_version: z.number().int().positive(),
  current_version: z.number().int().positive(),
  latest_item: ItemWithRelationsSchema,
  diff_since_expected: EventDiffSchema,
});
export type VersionConflictDetails = z.infer<typeof VersionConflictDetailsSchema>;
