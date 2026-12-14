import { z } from 'zod';
import {
  EventDiffSchema,
  IsoDateTimeSchema,
  ItemStatusSchema,
  ItemWithRelationsSchema,
  SlugSchema,
  SpaceSchema,
} from './domain.ts';

// --- SSE 实时事件流 Schema（GET /api/v1/stream） ---

export const SseConnectedEventSchema = z.object({
  event: z.literal('connected'),
  data: z.object({
    actor_id: z.string(),
    space_ids: z.array(z.string()),
    server_time: IsoDateTimeSchema,
  }),
});

export const SseHeartbeatEventSchema = z.object({
  event: z.literal('heartbeat'),
  data: z.object({
    server_time: IsoDateTimeSchema,
  }),
});

export const SseItemCreatedEventSchema = z.object({
  event: z.literal('item.created'),
  data: z.object({
    space_id: z.string(),
    space_slug: SlugSchema,
    item: ItemWithRelationsSchema,
    event_id: z.string(),
  }),
});

export const SseItemUpdatedEventSchema = z.object({
  event: z.literal('item.updated'),
  data: z.object({
    space_id: z.string(),
    space_slug: SlugSchema,
    item: ItemWithRelationsSchema,
    event_id: z.string(),
    diff: EventDiffSchema,
  }),
});

export const SseItemStatusChangedEventSchema = z.object({
  event: z.literal('item.status_changed'),
  data: z.object({
    space_id: z.string(),
    space_slug: SlugSchema,
    item: ItemWithRelationsSchema,
    event_id: z.string(),
    from_status: ItemStatusSchema,
    to_status: ItemStatusSchema,
  }),
});

export const SseItemCuedEventSchema = z.object({
  event: z.literal('item.cued'),
  data: z.object({
    space_id: z.string(),
    space_slug: SlugSchema,
    item: ItemWithRelationsSchema,
    event_id: z.string(),
    cue_to_id: z.string().nullable(),
  }),
});

export const SseItemRevertedEventSchema = z.object({
  event: z.literal('item.reverted'),
  data: z.object({
    space_id: z.string(),
    space_slug: SlugSchema,
    item: ItemWithRelationsSchema,
    event_id: z.string(),
    reverted_event_id: z.string(),
  }),
});

export const SseCommentChangedEventSchema = z.object({
  event: z.literal('item.comment_changed'),
  data: z.object({
    space_id: z.string(),
    space_slug: SlugSchema,
    item_seq: z.number().int().positive(),
  }),
});

export const SseSpaceUpdatedEventSchema = z.object({
  event: z.literal('space.updated'),
  data: z.object({
    space: SpaceSchema,
  }),
});

export const SseSpaceMemberChangedEventSchema = z.object({
  event: z.literal('space.member_changed'),
  data: z.object({
    space_id: z.string(),
  }),
});

export const SseEventSchema = z.discriminatedUnion('event', [
  SseConnectedEventSchema,
  SseHeartbeatEventSchema,
  SseItemCreatedEventSchema,
  SseItemUpdatedEventSchema,
  SseItemStatusChangedEventSchema,
  SseItemCuedEventSchema,
  SseItemRevertedEventSchema,
  SseCommentChangedEventSchema,
  SseSpaceUpdatedEventSchema,
  SseSpaceMemberChangedEventSchema,
]);
export type SseEvent = z.infer<typeof SseEventSchema>;
