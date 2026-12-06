import { z } from 'zod';
import {
  MAX_TITLE_LENGTH,
  ROUTER_CONFIDENCES,
  TEMP_REF_REGEX,
} from '../constants.ts';
import {
  EventDiffSchema,
  IsoDateTimeSchema,
  ItemLinkSchema,
  ItemPrioritySchema,
  ItemStatusSchema,
  ItemWithRelationsSchema,
  TagsArraySchema,
} from './domain.ts';

// --- 无状态决策模型 6 个正交原子动作 Schema ---

export const RouterConfidenceSchema = z.enum(ROUTER_CONFIDENCES);

/** 临时引用标识符（用于单条自然语言复合动作串联，如 "$new_1"） */
export const TempRefSchema = z
  .string()
  .regex(TEMP_REF_REGEX, '临时引用必须符合 $new_<正整数> 格式');

/** 目标任务引用：允许真实短号或同批次新建的临时引用 */
export const TargetSeqRefSchema = z.union([
  z.number().int().positive(),
  TempRefSchema,
]);
export type TargetSeqRef = z.infer<typeof TargetSeqRefSchema>;

/** 1. create：创建任务与初始活快照（支持多模态贴图自动回填 caption） */
export const CreateActionSchema = z.object({
  type: z.literal('create'),
  temp_ref: TempRefSchema.optional(),
  title: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
  status: z.enum(['todo', 'doing', 'cue', 'done']).optional(),
  priority: ItemPrioritySchema.optional(),
  tags: TagsArraySchema.optional(),
  assignee: z.string().trim().min(1).nullable().optional(),
  cue_to: z.string().trim().min(1).nullable().optional(),
  parent_seq: TargetSeqRefSchema.nullable().optional(),
  due_at: IsoDateTimeSchema.nullable().optional(),
  body: z.string().optional(),
  notes: z.array(z.string().trim().min(1)).optional(),
  progress: z.string().nullable().optional(),
  links: z.array(ItemLinkSchema).optional(),
  attachment_ids: z.array(z.string().min(1)).optional(),
  attachment_captions: z.record(z.string(), z.string().max(1000)).optional(),
});
export type CreateAction = z.infer<typeof CreateActionSchema>;

/** 2. update：增量更新活快照或元数据（默认保留已有字段，body_mode='merge' 时后端做无历史单步归并） */
export const UpdateActionSchema = z.object({
  type: z.literal('update'),
  target_seq: TargetSeqRefSchema,
  title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
  body_mode: z.enum(['keep', 'replace', 'merge']).optional(),
  body: z.string().optional(),
  add_notes: z.array(z.string().trim().min(1)).optional(),
  remove_notes: z.array(z.string().trim().min(1)).optional(),
  progress: z.string().nullable().optional(),
  add_links: z.array(ItemLinkSchema).optional(),
  remove_link_uris: z.array(z.string().min(1)).optional(),
  add_attachment_ids: z.array(z.string().min(1)).optional(),
  attachment_captions: z.record(z.string(), z.string().max(1000)).optional(),
  priority: ItemPrioritySchema.optional(),
  tags_add: TagsArraySchema.optional(),
  tags_remove: TagsArraySchema.optional(),
  assignee: z.string().trim().min(1).nullable().optional(),
  cue_to: z.string().trim().min(1).nullable().optional(),
  parent_seq: TargetSeqRefSchema.nullable().optional(),
  due_at: IsoDateTimeSchema.nullable().optional(),
});
export type UpdateAction = z.infer<typeof UpdateActionSchema>;

/** 3. set_status：快速状态流转（含呼叫 cue） */
export const SetStatusActionSchema = z.object({
  type: z.literal('set_status'),
  target_seq: TargetSeqRefSchema,
  status: ItemStatusSchema,
  cue_to: z.string().trim().min(1).nullable().optional(),
  progress: z.string().nullable().optional(),
  add_links: z.array(ItemLinkSchema).optional(),
});
export type SetStatusAction = z.infer<typeof SetStatusActionSchema>;

/** 4. query：输出结构化查询条件，由后端直查 SQLite 返回精确结果 */
export const QueryActionSchema = z.object({
  type: z.literal('query'),
  statuses: z.array(ItemStatusSchema).optional(),
  assignee: z.string().trim().min(1).optional(),
  cue_to: z.string().trim().min(1).optional(),
  tag: z.string().trim().min(1).optional(),
  priority: ItemPrioritySchema.optional(),
  keyword: z.string().trim().min(1).optional(),
  due_before: IsoDateTimeSchema.optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type QueryAction = z.infer<typeof QueryActionSchema>;

/** 5. undo：基于 Event.prev_state 一键撤销最近一次写操作 */
export const UndoActionSchema = z.object({
  type: z.literal('undo'),
  target_seq: z.number().int().positive().optional(),
});
export type UndoAction = z.infer<typeof UndoActionSchema>;

/** 可由澄清候选卡片预填并直接落库的写动作 */
export const PendingMutationActionSchema = z.discriminatedUnion('type', [
  CreateActionSchema,
  UpdateActionSchema.extend({
    // 在澄清卡片未点选前允许占位 0
    target_seq: z.union([z.number().int().nonnegative(), TempRefSchema]),
  }),
  SetStatusActionSchema.extend({
    target_seq: z.union([z.number().int().nonnegative(), TempRefSchema]),
  }),
]);
export type PendingMutationAction = z.infer<typeof PendingMutationActionSchema>;

export const ClarifyCandidateSchema = z.object({
  seq: z.number().int().positive(),
  title: z.string().min(1),
  status: ItemStatusSchema,
});
export type ClarifyCandidate = z.infer<typeof ClarifyCandidateSchema>;

/** 6. clarify：指代严重模糊时返回无状态候选点选卡片，零多轮上下文 */
export const ClarifyActionSchema = z.object({
  type: z.literal('clarify'),
  reason: z.string().min(1).max(300),
  candidates: z.array(ClarifyCandidateSchema).min(1).max(8),
  allow_create_new: z.boolean(),
  pending_action: PendingMutationActionSchema,
  fallback_create_action: CreateActionSchema.optional(),
});
export type ClarifyAction = z.infer<typeof ClarifyActionSchema>;

/** 6 个正交动作总联合体 */
export const RouterActionSchema = z.discriminatedUnion('type', [
  CreateActionSchema,
  UpdateActionSchema,
  SetStatusActionSchema,
  QueryActionSchema,
  UndoActionSchema,
  ClarifyActionSchema,
]);
export type RouterAction = z.infer<typeof RouterActionSchema>;

/** 决策模型结构化输出契约 */
export const RouterOutputSchema = z.object({
  confidence: RouterConfidenceSchema,
  actions: z.array(RouterActionSchema).min(1).max(10),
  reply: z.string().trim().min(1).max(500),
});
export type RouterOutput = z.infer<typeof RouterOutputSchema>;

// --- POST /api/v1/spaces/:spaceId/command 请求与响应 DTO ---

export const CommandRequestSchema = z
  .object({
    text: z.string().trim().max(4000).optional(),
    attachment_ids: z.array(z.string().min(1)).max(10).optional(),
    focused_item_seq: z.number().int().positive().nullable().optional(),
    source: z.enum(['web_chat', 'cli', 'api']).optional(),
    /** 用户在前端点击 clarify 候选卡片后直接回传已填好 target_seq 的确定动作，跳过 LLM */
    resolved_action: RouterActionSchema.optional(),
  })
  .refine(
    (data) =>
      Boolean(data.text && data.text.length > 0) ||
      Boolean(data.attachment_ids && data.attachment_ids.length > 0) ||
      Boolean(data.resolved_action),
    {
      message: 'text、attachment_ids、resolved_action 至少需要提供一项',
    },
  );
export type CommandRequest = z.infer<typeof CommandRequestSchema>;

export const ExecutedActionResultSchema = z.object({
  type: z.enum(['create', 'update', 'set_status', 'query', 'undo', 'clarify']),
  item: ItemWithRelationsSchema.optional(),
  event_id: z.string().optional(),
  diff: EventDiffSchema.optional(),
});
export type ExecutedActionResult = z.infer<typeof ExecutedActionResultSchema>;

export const CommandResponseSchema = z.object({
  reply: z.string(),
  confidence: RouterConfidenceSchema,
  used_fallback: z.boolean().optional(),
  executed_actions: z.array(ExecutedActionResultSchema),
  query_result: z.array(ItemWithRelationsSchema).optional(),
  clarification: ClarifyActionSchema.nullable().optional(),
  undoable_event_ids: z.array(z.string()),
});
export type CommandResponse = z.infer<typeof CommandResponseSchema>;
