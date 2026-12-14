import { and, desc, eq, gt, inArray, or, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import {
  ACTIVE_ITEM_STATUSES,
  ItemSnapshotSchema,
  MAX_NOTES_COUNT,
  PRIORITY_WEIGHT,
  createEmptySnapshot,
  isItemCuedTo,
  normalizeHandle,
  normalizeTag,
  normalizeTags,
  type Attachment,
  type CueItemRequest,
  type CueSummary,
  type CreateItemRequest,
  type EventDiff,
  type EventSource,
  type EventType,
  type ExternalLink,
  type GlobalCueResponse,
  type ItemEvent,
  type ItemIndexEntry,
  type ItemLink,
  type ItemPriority,
  type ItemSnapshot,
  type ItemStatus,
  type ItemUndoState,
  type ItemWithRelations,
  type ListItemsQuery,
  type UndoResponse,
  type UpdateItemRequest,
  type VersionConflictDetails,
} from '@cuedo/shared';
import type { AppDb } from '../db/index.ts';
import {
  actors,
  attachments,
  events,
  externalLinks,
  items,
  spaceMembers,
  spaces,
} from '../db/schema.ts';
import { Errors } from '../errors.ts';
import { toActorSummary } from '../middleware/auth.ts';
import { loadActorSummaryMap } from './space-service.ts';

/** 写操作成功后的领域事件通知载荷（供 SSE / Webhook / Git 同步消费） */
export interface ItemMutationPayload {
  eventId: string;
  eventType: EventType;
  source: EventSource;
  space: typeof spaces.$inferSelect;
  actorId: string;
  item: ItemWithRelations;
  diff: EventDiff;
  fromStatus?: ItemStatus;
  toStatus?: ItemStatus;
  revertedEventId?: string;
}

export type MutationListener = (payload: ItemMutationPayload) => void;

/** 将附件表行转换为公开 Attachment DTO */
export function toAttachmentDto(row: typeof attachments.$inferSelect): Attachment {
  return {
    id: row.id,
    space_id: row.spaceId,
    item_id: row.itemId ?? null,
    uploader_id: row.uploaderId,
    filename: row.filename,
    mime_type: row.mimeType,
    size_bytes: row.sizeBytes,
    storage_driver: row.storageDriver,
    storage_key: row.storageKey,
    caption: row.caption ?? null,
    url: `/api/v1/attachments/${row.id}`,
    created_at: row.createdAt,
  };
}

/** 将外部映射表行转换为 ExternalLink DTO */
export function toExternalLinkDto(
  row: typeof externalLinks.$inferSelect,
): ExternalLink {
  return {
    id: row.id,
    space_id: row.spaceId,
    item_id: row.itemId,
    integration_id: row.integrationId ?? null,
    provider: row.provider,
    repo: row.repo,
    external_id: row.externalId,
    external_url: row.externalUrl,
    sync_direction: row.syncDirection,
    last_synced_hash: row.lastSyncedHash,
    last_synced_at: row.lastSyncedAt,
  };
}

/** 安全解析任务标签 JSON */
export function parseItemTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((t): t is string => typeof t === 'string')
      : [];
  } catch {
    return [];
  }
}

/** 安全解析任务活快照 JSON */
export function parseItemSnapshot(raw: string): ItemSnapshot {
  try {
    const parsed = JSON.parse(raw);
    const res = ItemSnapshotSchema.safeParse(parsed);
    if (res.success) return res.data;
  } catch {
    // 忽略异常回退空快照
  }
  return createEmptySnapshot();
}

/** 安全解析事件 diff JSON */
function parseEventDiff(raw: string): EventDiff {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as EventDiff;
    }
  } catch {
    // 忽略损坏 JSON
  }
  return {};
}

/** 安全解析 prev_state JSON */
function parsePrevState(raw: string | null): ItemUndoState | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ItemUndoState;
  } catch {
    return null;
  }
}

/** 从数据库行提取完整的 Undo 状态切片 */
function extractUndoState(row: typeof items.$inferSelect): ItemUndoState {
  return {
    title: row.title,
    status: row.status,
    priority: row.priority,
    tags: parseItemTags(row.tags),
    assignee_id: row.assigneeId ?? null,
    cue_to_id: row.cueToId ?? null,
    parent_seq: row.parentSeq ?? null,
    snapshot: parseItemSnapshot(row.snapshot),
    due_at: row.dueAt ?? null,
    completed_at: row.completedAt ?? null,
  };
}

/** 比较两个可序列化值是否深度相等 */
function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 计算两个 ItemUndoState 之间的字段级 Diff */
function computeStateDiff(prev: ItemUndoState, next: ItemUndoState): EventDiff {
  const diff: EventDiff = {};
  const scalarFields = [
    'title',
    'status',
    'priority',
    'tags',
    'assignee_id',
    'cue_to_id',
    'parent_seq',
    'due_at',
    'completed_at',
  ] as const;

  for (const field of scalarFields) {
    if (!deepEqual(prev[field], next[field])) {
      diff[field] = { from: prev[field], to: next[field] };
    }
  }

  const snapFields = [
    'body',
    'notes',
    'progress',
    'links',
    'attachment_ids',
  ] as const;
  for (const sf of snapFields) {
    if (!deepEqual(prev.snapshot[sf], next.snapshot[sf])) {
      diff[`snapshot.${sf}`] = {
        from: prev.snapshot[sf],
        to: next.snapshot[sf],
      };
    }
  }

  return diff;
}

/** 去重合并 notes 数组（保持顺序并截断至 MAX_NOTES_COUNT） */
function mergeNotes(
  base: readonly string[],
  addNotes?: readonly string[],
  removeNotes?: readonly string[],
): string[] {
  const removeSet = new Set((removeNotes ?? []).map((n) => n.trim()));
  const result: string[] = [];
  const seen = new Set<string>();

  for (const n of base) {
    const t = n.trim();
    if (!t || removeSet.has(t) || seen.has(t)) continue;
    seen.add(t);
    result.push(t);
  }
  for (const n of addNotes ?? []) {
    const t = n.trim();
    if (!t || removeSet.has(t) || seen.has(t)) continue;
    seen.add(t);
    result.push(t);
    if (result.length >= MAX_NOTES_COUNT) break;
  }
  return result.slice(0, MAX_NOTES_COUNT);
}

/** 去重合并 links 数组（按 uri 唯一） */
function mergeLinks(
  base: readonly ItemLink[],
  addLinks?: readonly ItemLink[],
  removeUris?: readonly string[],
): ItemLink[] {
  const removeSet = new Set((removeUris ?? []).map((u) => u.trim()));
  const map = new Map<string, ItemLink>();
  for (const link of base) {
    if (!removeSet.has(link.uri)) {
      map.set(link.uri, link);
    }
  }
  for (const link of addLinks ?? []) {
    if (!removeSet.has(link.uri)) {
      map.set(link.uri, link);
    }
  }
  return Array.from(map.values());
}

/**
 * 任务与活快照核心领域服务
 */
export class ItemService {
  private readonly db: AppDb;
  private readonly listeners = new Set<MutationListener>();

  constructor(db: AppDb) {
    this.db = db;
  }

  /** 注册写操作后置监听器（SSE / Webhook / Git 同步） */
  onMutation(listener: MutationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitMutation(payload: ItemMutationPayload): void {
    for (const listener of this.listeners) {
      try {
        listener(payload);
      } catch {
        // 单个订阅器异常不得回滚已提交的主事务
      }
    }
  }

  /** 将 handle / "me" / actor_id 解析为目标空间成员的 Actor ID */
  resolveMemberActorId(
    spaceId: string,
    currentActorId: string,
    actorIdOpt?: string | null,
    handleOpt?: string | null,
  ): string | null | undefined {
    if (actorIdOpt !== undefined) {
      if (actorIdOpt === null) return null;
      const member = this.db
        .select({ actorId: spaceMembers.actorId })
        .from(spaceMembers)
        .where(
          and(
            eq(spaceMembers.spaceId, spaceId),
            eq(spaceMembers.actorId, actorIdOpt),
          ),
        )
        .get();
      if (!member) {
        throw Errors.validation(`指定的成员 ${actorIdOpt} 不在当前空间中`);
      }
      return member.actorId;
    }

    if (handleOpt !== undefined) {
      if (handleOpt === null) return null;
      const normalized = normalizeHandle(handleOpt);
      if (!normalized || normalized === 'unassigned' || normalized === 'none') {
        return null;
      }
      if (normalized === 'me' || normalized === 'self' || normalized === '我') {
        return currentActorId;
      }
      const actorRow = this.db
        .select({ id: actors.id })
        .from(actors)
        .where(eq(actors.handle, normalized))
        .get();
      if (!actorRow) {
        throw Errors.validation(`找不到 handle 为 @${normalized} 的参与者`);
      }
      const member = this.db
        .select({ actorId: spaceMembers.actorId })
        .from(spaceMembers)
        .where(
          and(
            eq(spaceMembers.spaceId, spaceId),
            eq(spaceMembers.actorId, actorRow.id),
          ),
        )
        .get();
      if (!member) {
        throw Errors.validation(`@${normalized} 不是当前空间的成员`);
      }
      return actorRow.id;
    }

    return undefined;
  }

  /** 将一批数据库 items 装配为带关联信息的 ItemWithRelations */
  hydrateItems(
    rows: (typeof items.$inferSelect)[],
    options?: {
      includeAttachments?: boolean;
      includeExternalLinks?: boolean;
    },
  ): ItemWithRelations[] {
    if (rows.length === 0) return [];

    const spaceIds = Array.from(new Set(rows.map((r) => r.spaceId)));
    const spaceRows = this.db
      .select()
      .from(spaces)
      .where(inArray(spaces.id, spaceIds))
      .all();
    const spaceMap = new Map(spaceRows.map((s) => [s.id, s]));

    const actorIds: string[] = [];
    for (const r of rows) {
      actorIds.push(r.creatorId);
      if (r.assigneeId) actorIds.push(r.assigneeId);
      if (r.cueToId) actorIds.push(r.cueToId);
    }
    const actorMap = loadActorSummaryMap(this.db, actorIds);

    const itemIds = rows.map((r) => r.id);
    const attachmentMap = new Map<string, Attachment[]>();
    if (options?.includeAttachments) {
      // 收集同时通过 attachments.item_id 或 snapshot.attachment_ids 引用的附件
      const byItemRows = this.db
        .select()
        .from(attachments)
        .where(inArray(attachments.itemId, itemIds))
        .all();

      const referencedIds = new Set<string>();
      const rowSnapIds = new Map<string, string[]>();
      for (const r of rows) {
        const snap = parseItemSnapshot(r.snapshot);
        rowSnapIds.set(r.id, snap.attachment_ids);
        for (const aid of snap.attachment_ids) referencedIds.add(aid);
      }

      const byIdRows =
        referencedIds.size > 0
          ? this.db
              .select()
              .from(attachments)
              .where(inArray(attachments.id, Array.from(referencedIds)))
              .all()
          : [];

      const allAttById = new Map<string, Attachment>();
      for (const a of [...byItemRows, ...byIdRows]) {
        allAttById.set(a.id, toAttachmentDto(a));
      }

      for (const r of rows) {
        const list: Attachment[] = [];
        const seen = new Set<string>();
        for (const aid of rowSnapIds.get(r.id) ?? []) {
          const att = allAttById.get(aid);
          if (att && att.space_id === r.spaceId && !seen.has(att.id)) {
            seen.add(att.id);
            list.push(att);
          }
        }
        for (const a of byItemRows) {
          if (a.itemId === r.id && !seen.has(a.id)) {
            seen.add(a.id);
            list.push(toAttachmentDto(a));
          }
        }
        attachmentMap.set(r.id, list);
      }
    }

    const extLinkMap = new Map<string, ExternalLink[]>();
    if (options?.includeExternalLinks) {
      const linkRows = this.db
        .select()
        .from(externalLinks)
        .where(inArray(externalLinks.itemId, itemIds))
        .all();
      for (const l of linkRows) {
        const arr = extLinkMap.get(l.itemId) ?? [];
        arr.push(toExternalLinkDto(l));
        extLinkMap.set(l.itemId, arr);
      }
    }

    return rows.map((r) => {
      const sp = spaceMap.get(r.spaceId);
      const result: ItemWithRelations = {
        id: r.id,
        space_id: r.spaceId,
        seq: r.seq,
        title: r.title,
        status: r.status,
        priority: r.priority,
        tags: parseItemTags(r.tags),
        creator_id: r.creatorId,
        assignee_id: r.assigneeId ?? null,
        cue_to_id: r.cueToId ?? null,
        parent_seq: r.parentSeq ?? null,
        snapshot: parseItemSnapshot(r.snapshot),
        version: r.version,
        due_at: r.dueAt ?? null,
        created_at: r.createdAt,
        updated_at: r.updatedAt,
        completed_at: r.completedAt ?? null,
        space_slug: sp?.slug,
        space_name: sp?.name,
        creator: actorMap.get(r.creatorId),
        assignee: r.assigneeId ? (actorMap.get(r.assigneeId) ?? null) : null,
        cue_to: r.cueToId ? (actorMap.get(r.cueToId) ?? null) : null,
      };
      if (options?.includeAttachments) {
        result.attachments = attachmentMap.get(r.id) ?? [];
      }
      if (options?.includeExternalLinks) {
        result.external_links = extLinkMap.get(r.id) ?? [];
      }
      return result;
    });
  }

  /** 排序比较器：按优先级 urgent (P0) > high (P1) > normal (P2) > low (P3)，其次 updated_at 倒序 */
  private sortItemsByPriorityAndUpdated(list: ItemWithRelations[]): ItemWithRelations[] {
    return [...list].sort((a, b) => {
      const pw = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
      if (pw !== 0) return pw;
      return b.updated_at.localeCompare(a.updated_at);
    });
  }

  /** 查询单个或多个空间下的任务列表 */
  listItems(
    spaceIds: readonly string[],
    currentActorId: string,
    query: ListItemsQuery & { due_before?: string },
    options?: { includeAttachments?: boolean; includeExternalLinks?: boolean },
  ): { items: ItemWithRelations[]; total: number } {
    if (spaceIds.length === 0) return { items: [], total: 0 };

    const rawRows = this.db
      .select()
      .from(items)
      .where(
        and(
          inArray(items.spaceId, [...spaceIds]),
          query.parent_seq === undefined ? undefined : eq(items.parentSeq, query.parent_seq),
        ),
      )
      .all();

    // 预先解析 assignee / cue_to handle 筛选
    let filterAssigneeId: string | 'unassigned' | null = null;
    if (query.assignee) {
      const norm = normalizeHandle(query.assignee);
      if (norm === 'me' || norm === 'self' || norm === '我') {
        filterAssigneeId = currentActorId;
      } else if (norm === 'unassigned' || norm === 'none') {
        filterAssigneeId = 'unassigned';
      } else {
        const act = this.db
          .select({ id: actors.id })
          .from(actors)
          .where(eq(actors.handle, norm))
          .get();
        filterAssigneeId = act?.id ?? query.assignee;
      }
    }

    let filterCueToId: string | null = null;
    if (query.cue_to) {
      const norm = normalizeHandle(query.cue_to);
      if (norm === 'me' || norm === 'self' || norm === '我') {
        filterCueToId = currentActorId;
      } else {
        const act = this.db
          .select({ id: actors.id })
          .from(actors)
          .where(eq(actors.handle, norm))
          .get();
        filterCueToId = act?.id ?? query.cue_to;
      }
    }

    const filterTag = query.tag ? normalizeTag(query.tag) : null;
    const filterKeyword = query.keyword ? query.keyword.trim().toLowerCase() : null;
    const statusFilterSet =
      query.statuses && query.statuses.length > 0 ? new Set(query.statuses) : null;

    const filtered = rawRows.filter((r) => {
      if (statusFilterSet) {
        if (!statusFilterSet.has(r.status)) return false;
      } else if (!query.include_canceled && r.status === 'canceled') {
        return false;
      }

      if (query.priority && r.priority !== query.priority) return false;

      if (filterAssigneeId === 'unassigned') {
        if (r.assigneeId !== null) return false;
      } else if (filterAssigneeId !== null) {
        if (r.assigneeId !== filterAssigneeId) return false;
      }

      if (filterCueToId !== null) {
        if (
          !isItemCuedTo(
            {
              status: r.status,
              cue_to_id: r.cueToId ?? null,
              creator_id: r.creatorId,
            },
            filterCueToId,
          )
        ) {
          return false;
        }
      }

      if (filterTag) {
        const tags = parseItemTags(r.tags);
        if (!tags.includes(filterTag)) return false;
      }

      if (query.due_before) {
        if (!r.dueAt || r.dueAt > query.due_before) return false;
      }

      if (filterKeyword) {
        const snap = parseItemSnapshot(r.snapshot);
        const tags = parseItemTags(r.tags);
        const haystack = [
          `#${r.seq}`,
          r.title,
          snap.body,
          snap.progress ?? '',
          ...snap.notes,
          ...tags,
        ]
          .join('\n')
          .toLowerCase();
        if (!haystack.includes(filterKeyword)) return false;
      }

      return true;
    });

    const hydrated = this.sortItemsByPriorityAndUpdated(
      this.hydrateItems(filtered, options),
    );
    const total = hydrated.length;
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 100;
    return {
      items: hydrated.slice(offset, offset + limit),
      total,
    };
  }

  /** 将任务列表压缩为 MCP list_tasks 使用的 ItemIndexEntry[] */
  toIndexEntries(list: ItemWithRelations[]): ItemIndexEntry[] {
    return list.map((it) => ({
      id: it.id,
      space_id: it.space_id,
      space_slug: it.space_slug ?? 'unknown',
      seq: it.seq,
      title: it.title,
      status: it.status,
      priority: it.priority,
      tags: it.tags,
      assignee_handle: it.assignee?.handle ?? null,
      cue_to_handle: it.cue_to?.handle ?? null,
      parent_seq: it.parent_seq,
      progress: it.snapshot.progress,
      version: it.version,
      due_at: it.due_at,
      updated_at: it.updated_at,
    }));
  }

  /** 顶部全局收口：跨有权空间聚合待我验收的任务、我负责的进行中和待办任务 */
  getGlobalCue(
    actorId: string,
    effectiveSpaceIds: readonly string[],
  ): GlobalCueResponse {
    if (effectiveSpaceIds.length === 0) {
      return { cue_items: [], doing_items: [],todo_items:[] };
    }

    const candidateRows = this.db
      .select()
      .from(items)
      .where(
        and(
          inArray(items.spaceId, [...effectiveSpaceIds]),
          or(eq(items.status,'cue'),and(eq(items.assigneeId,actorId),inArray(items.status,['doing','todo']))),
        ),
      )
      .all();

    const cueRows = candidateRows.filter((r) =>
      isItemCuedTo(
        {
          status: r.status,
          cue_to_id: r.cueToId ?? null,
          creator_id: r.creatorId,
        },
        actorId,
      ),
    );
    const hydrate=(rows:typeof candidateRows)=>this.sortItemsByPriorityAndUpdated(this.hydrateItems(rows,{
      includeAttachments:true,includeExternalLinks:true,
    }));
    return {
      cue_items:hydrate(cueRows),
      doing_items:hydrate(candidateRows.filter(r=>r.status==='doing')),
      todo_items:hydrate(candidateRows.filter(r=>r.status==='todo')),
    };
  }

  /** 计算顶部全局红点计数（cue_count 与 doing_count） */
  getCueSummary(
    actorId: string,
    effectiveSpaceIds: readonly string[],
  ): CueSummary {
    if (effectiveSpaceIds.length === 0) {
      return { cue_count: 0, doing_count: 0 };
    }
    const candidateRows = this.db
      .select({
        status: items.status,
        cueToId: items.cueToId,
        creatorId: items.creatorId,
        assigneeId: items.assigneeId,
      })
      .from(items)
      .where(
        and(
          inArray(items.spaceId, [...effectiveSpaceIds]),
          inArray(items.status, ['cue', 'doing']),
        ),
      )
      .all();

    let cueCount = 0;
    let doingCount = 0;
    for (const r of candidateRows) {
      if (
        isItemCuedTo(
          {
            status: r.status,
            cue_to_id: r.cueToId ?? null,
            creator_id: r.creatorId,
          },
          actorId,
        )
      ) {
        cueCount++;
      }
      if (r.status === 'doing' && r.assigneeId === actorId) {
        doingCount++;
      }
    }
    return { cue_count: cueCount, doing_count: doingCount };
  }

  /** 获取单条任务完整详情（含附件与外部链接） */
  getItemBySeq(spaceId: string, seq: number): ItemWithRelations {
    const row = this.db
      .select()
      .from(items)
      .where(and(eq(items.spaceId, spaceId), eq(items.seq, seq)))
      .get();
    if (!row) {
      throw Errors.notFound(`任务 #${seq} 不存在`);
    }
    return this.hydrateItems([row], {
      includeAttachments: true,
      includeExternalLinks: true,
    })[0]!;
  }

  /** 获取任务原始行 */
  getRawItemBySeq(spaceId: string, seq: number): typeof items.$inferSelect {
    const row = this.db
      .select()
      .from(items)
      .where(and(eq(items.spaceId, spaceId), eq(items.seq, seq)))
      .get();
    if (!row) {
      throw Errors.notFound(`任务 #${seq} 不存在`);
    }
    return row;
  }

  /** 在写入事务中沿父链检查，避免创建悬空关系或通过历史恢复产生循环。 */
  private validateParent(tx: Pick<AppDb, 'select'>,spaceId:string, parent:number|null|undefined, child?:number){
    const seen=new Set<number>();
    if(child!==undefined)seen.add(child);
    while(parent!=null){
      if(seen.has(parent))throw Errors.validation('不能把任务自身或其子任务设为父任务');
      seen.add(parent);
      const row=tx.select({parent:items.parentSeq}).from(items).where(and(eq(items.spaceId,spaceId),eq(items.seq,parent))).get();
      if(!row)throw Errors.validation('当前空间中不存在父任务 '+parent);
      parent=row.parent;
    }
  }

  /** 校验同空间附件 ID 并返回去重合法列表 */
  private validateSpaceAttachmentIds(
    spaceId: string,
    attachmentIds: readonly string[],
  ): string[] {
    const unique = Array.from(new Set(attachmentIds.filter(Boolean)));
    if (unique.length === 0) return [];
    const found = this.db
      .select({ id: attachments.id })
      .from(attachments)
      .where(
        and(
          eq(attachments.spaceId, spaceId),
          inArray(attachments.id, unique),
        ),
      )
      .all();
    const validSet = new Set(found.map((f) => f.id));
    return unique.filter((id) => validSet.has(id));
  }

  /**
   * 原子创建任务：事务内递增 spaces.next_seq，落库 items 与 item.created 事件
   */
  createItem(
    space: typeof spaces.$inferSelect,
    actorId: string,
    input: CreateItemRequest,
    defaultSource: EventSource = 'api',
  ): { item: ItemWithRelations; event_id: string } {
    const now = new Date().toISOString();
    const status: ItemStatus = input.status ?? 'todo';
    const priority: ItemPriority = input.priority ?? 'normal';
    const tags = normalizeTags(input.tags ?? []);

    const assigneeId =
      this.resolveMemberActorId(
        space.id,
        actorId,
        input.assignee_id,
        input.assignee_handle,
      ) ?? null;

    let cueToId: string | null = null;
    if (status === 'cue') {
      const resolvedCueTo = this.resolveMemberActorId(
        space.id,
        actorId,
        input.cue_to_id,
        input.cue_to_handle,
      );
      cueToId = resolvedCueTo ?? actorId;
    }

    const validAttIds = this.validateSpaceAttachmentIds(
      space.id,
      input.attachment_ids ?? [],
    );

    const snapshot: ItemSnapshot = {
      body: input.body ?? '',
      notes: mergeNotes([], input.notes),
      progress: input.progress ?? null,
      links: mergeLinks([], input.links),
      attachment_ids: validAttIds,
    };

    const itemId = ulid();
    const eventId = ulid();
    const completedAt = status === 'done' ? now : null;
    const source = input.source ?? defaultSource;

    const diff: EventDiff = {
      title: { from: null, to: input.title },
      status: { from: null, to: status },
      priority: { from: null, to: priority },
    };
    if (assigneeId) diff.assignee_id = { from: null, to: assigneeId };
    if (cueToId) diff.cue_to_id = { from: null, to: cueToId };
    if (tags.length > 0) diff.tags = { from: [], to: tags };

    const createdSeq = this.db.transaction((tx) => {
      this.validateParent(tx,space.id,input.parent_seq);
      const updatedSpace = tx
        .update(spaces)
        .set({
          nextSeq: sql`${spaces.nextSeq} + 1`,
          updatedAt: now,
        })
        .where(eq(spaces.id, space.id))
        .returning({ nextSeq: spaces.nextSeq })
        .get();

      if (!updatedSpace) {
        throw Errors.notFound('目标空间不存在');
      }
      const seq = updatedSpace.nextSeq - 1;

      tx.insert(items)
        .values({
          id: itemId,
          spaceId: space.id,
          seq,
          title: input.title,
          status,
          priority,
          tags: JSON.stringify(tags),
          creatorId: actorId,
          assigneeId,
          cueToId,
          parentSeq: input.parent_seq ?? null,
          snapshot: JSON.stringify(snapshot),
          version: 1,
          dueAt: input.due_at ?? null,
          createdAt: now,
          updatedAt: now,
          completedAt,
        })
        .run();

      if (validAttIds.length > 0) {
        tx.update(attachments)
          .set({ itemId })
          .where(
            and(
              eq(attachments.spaceId, space.id),
              inArray(attachments.id, validAttIds),
            ),
          )
          .run();
      }

      tx.insert(events)
        .values({
          id: eventId,
          spaceId: space.id,
          itemId,
          itemSeq: seq,
          itemVersion: 1,
          actorId,
          source,
          type: 'item.created',
          rawInput: input.raw_input ?? null,
          diff: JSON.stringify(diff),
          prevState: null,
          createdAt: now,
        })
        .run();

      return seq;
    });

    const hydrated = this.getItemBySeq(space.id, createdSeq);
    this.emitMutation({
      eventId,
      eventType: 'item.created',
      source,
      space,
      actorId,
      item: hydrated,
      diff,
    });

    return { item: hydrated, event_id: eventId };
  }

  /** 构建 CAS 409 版本冲突详情（聚合 expected_version 之后的所有变更 Diff） */
  private buildVersionConflictDetails(
    row: typeof items.$inferSelect,
    expectedVersion: number,
  ): VersionConflictDetails {
    const latestItem = this.hydrateItems([row], {
      includeAttachments: true,
      includeExternalLinks: true,
    })[0]!;

    const newerEvents = this.db
      .select()
      .from(events)
      .where(
        and(eq(events.itemId, row.id), gt(events.itemVersion, expectedVersion)),
      )
      .orderBy(events.itemVersion)
      .all();

    const mergedDiff: EventDiff = {};
    for (const ev of newerEvents) {
      const evDiff = parseEventDiff(ev.diff);
      for (const [key, change] of Object.entries(evDiff)) {
        if (!mergedDiff[key]) {
          mergedDiff[key] = { from: change.from, to: change.to };
        } else {
          mergedDiff[key] = { from: mergedDiff[key].from, to: change.to };
        }
      }
    }

    return {
      expected_version: expectedVersion,
      current_version: row.version,
      latest_item: latestItem,
      diff_since_expected: mergedDiff,
    };
  }

  /**
   * 确定性增量更新任务（支持 expected_version 强 CAS 乐观锁校验）
   */
  updateItem(
    space: typeof spaces.$inferSelect,
    seq: number,
    actorId: string,
    input: UpdateItemRequest,
    defaultSource: EventSource = 'api',
    forceEventType?: EventType,
  ): { item: ItemWithRelations; event_id: string; diff: EventDiff } {
    const existing = this.getRawItemBySeq(space.id, seq);

    if (
      input.expected_version !== undefined &&
      existing.version !== input.expected_version
    ) {
      const details = this.buildVersionConflictDetails(
        existing,
        input.expected_version,
      );
      throw Errors.versionConflict(details);
    }

    const prevState = extractUndoState(existing);
    const nextSnapshot: ItemSnapshot = {
      body: input.body !== undefined ? input.body : prevState.snapshot.body,
      notes:
        input.notes !== undefined
          ? mergeNotes([], input.notes)
          : mergeNotes(
              prevState.snapshot.notes,
              input.add_notes,
              input.remove_notes,
            ),
      progress:
        input.progress !== undefined
          ? input.progress
          : prevState.snapshot.progress,
      links:
        input.links !== undefined
          ? mergeLinks([], input.links)
          : mergeLinks(
              prevState.snapshot.links,
              input.add_links,
              input.remove_link_uris,
            ),
      attachment_ids: [...prevState.snapshot.attachment_ids],
    };

    // 处理附件列表增删
    if (input.attachment_ids !== undefined) {
      nextSnapshot.attachment_ids = this.validateSpaceAttachmentIds(
        space.id,
        input.attachment_ids,
      );
    } else {
      const removeSet = new Set(input.remove_attachment_ids ?? []);
      const added = this.validateSpaceAttachmentIds(
        space.id,
        input.add_attachment_ids ?? [],
      );
      const merged = nextSnapshot.attachment_ids.filter((id) => !removeSet.has(id));
      for (const id of added) {
        if (!merged.includes(id)) merged.push(id);
      }
      nextSnapshot.attachment_ids = merged;
    }

    // 处理标签增删
    let nextTags = [...prevState.tags];
    if (input.tags !== undefined) {
      nextTags = normalizeTags(input.tags);
    } else {
      if (input.tags_remove && input.tags_remove.length > 0) {
        const rmSet = new Set(input.tags_remove.map(normalizeTag));
        nextTags = nextTags.filter((t) => !rmSet.has(t));
      }
      if (input.tags_add && input.tags_add.length > 0) {
        nextTags = normalizeTags([...nextTags, ...input.tags_add]);
      }
    }

    // 处理 claim 与 assignee
    let nextAssigneeId = prevState.assignee_id;
    let nextStatus: ItemStatus = input.status ?? prevState.status;

    if (input.claim) {
      nextAssigneeId = actorId;
      if (input.status === undefined && prevState.status === 'todo') {
        nextStatus = 'doing';
      }
    }

    const resolvedAssignee = this.resolveMemberActorId(
      space.id,
      actorId,
      input.assignee_id,
      input.assignee_handle,
    );
    if (resolvedAssignee !== undefined) {
      nextAssigneeId = resolvedAssignee;
    }

    // 处理 cue_to_id 状态机不变量：进入 cue 缺省回填 creator_id；离开 cue 自动清空
    let nextCueToId = prevState.cue_to_id;
    const resolvedCueTo = this.resolveMemberActorId(
      space.id,
      actorId,
      input.cue_to_id,
      input.cue_to_handle,
    );

    if (nextStatus === 'cue') {
      if (resolvedCueTo !== undefined) {
        nextCueToId = resolvedCueTo ?? existing.creatorId;
      } else if (prevState.status !== 'cue' || !nextCueToId) {
        nextCueToId = existing.creatorId;
      }
    } else {
      nextCueToId = null;
    }

    // 处理 completed_at 状态机不变量：进入 done 写入时间，离开 done 置 null
    const now = new Date().toISOString();
    let nextCompletedAt = prevState.completed_at;
    if (nextStatus === 'done' && prevState.status !== 'done') {
      nextCompletedAt = now;
    } else if (nextStatus !== 'done' && prevState.status === 'done') {
      nextCompletedAt = null;
    }

    const nextState: ItemUndoState = {
      title: input.title ?? prevState.title,
      status: nextStatus,
      priority: input.priority ?? prevState.priority,
      tags: nextTags,
      assignee_id: nextAssigneeId,
      cue_to_id: nextCueToId,
      parent_seq:
        input.parent_seq !== undefined ? input.parent_seq : prevState.parent_seq,
      snapshot: nextSnapshot,
      due_at: input.due_at !== undefined ? input.due_at : prevState.due_at,
      completed_at: nextCompletedAt,
    };

    const diff = computeStateDiff(prevState, nextState);
    const nextVersion = existing.version + 1;
    const eventId = ulid();
    const source = input.source ?? defaultSource;

    // 确定最准确的事件类型
    let eventType: EventType = forceEventType ?? 'item.updated';
    if (!forceEventType) {
      if (nextState.status === 'cue' && prevState.status !== 'cue') {
        eventType = 'item.cued';
      } else if (nextState.status !== prevState.status) {
        eventType = 'item.status_changed';
      } else if (
        nextState.assignee_id !== prevState.assignee_id &&
        Object.keys(diff).every((k) => k === 'assignee_id')
      ) {
        eventType = 'item.assigned';
      }
    }

    const updated = this.db.transaction((tx) => {
      if(nextState.parent_seq!==prevState.parent_seq)this.validateParent(tx,space.id,nextState.parent_seq,existing.seq);
      const whereClause =
        input.expected_version !== undefined
          ? and(
              eq(items.id, existing.id),
              eq(items.version, input.expected_version),
            )
          : eq(items.id, existing.id);

      const res = tx
        .update(items)
        .set({
          title: nextState.title,
          status: nextState.status,
          priority: nextState.priority,
          tags: JSON.stringify(nextState.tags),
          assigneeId: nextState.assignee_id,
          cueToId: nextState.cue_to_id,
          parentSeq: nextState.parent_seq,
          snapshot: JSON.stringify(nextState.snapshot),
          version: nextVersion,
          dueAt: nextState.due_at,
          updatedAt: now,
          completedAt: nextState.completed_at,
        })
        .where(whereClause)
        .returning({ id: items.id })
        .get();

      if (!res) {
        // 并发竞态导致的版本过期
        const latest = tx
          .select()
          .from(items)
          .where(eq(items.id, existing.id))
          .get();
        if (!latest) throw Errors.notFound(`任务 #${seq} 不存在`);
        throw Errors.versionConflict(
          this.buildVersionConflictDetails(latest, input.expected_version ?? existing.version),
        );
      }

      // 将新增附件绑定到当前任务
      const newlyAddedAttIds = nextState.snapshot.attachment_ids.filter(
        (id) => !prevState.snapshot.attachment_ids.includes(id),
      );
      if (newlyAddedAttIds.length > 0) {
        tx.update(attachments)
          .set({ itemId: existing.id })
          .where(
            and(
              eq(attachments.spaceId, space.id),
              inArray(attachments.id, newlyAddedAttIds),
            ),
          )
          .run();
      }

      tx.insert(events)
        .values({
          id: eventId,
          spaceId: space.id,
          itemId: existing.id,
          itemSeq: existing.seq,
          itemVersion: nextVersion,
          actorId,
          source,
          type: eventType,
          rawInput: input.raw_input ?? null,
          diff: JSON.stringify(diff),
          prevState: JSON.stringify(prevState),
          createdAt: now,
        })
        .run();

      return true;
    });

    if (!updated) {
      throw Errors.internal('更新任务失败');
    }

    const hydrated = this.getItemBySeq(space.id, seq);
    this.emitMutation({
      eventId,
      eventType,
      source,
      space,
      actorId,
      item: hydrated,
      diff,
      fromStatus: prevState.status,
      toStatus: nextState.status,
    });

    return { item: hydrated, event_id: eventId, diff };
  }

  /**
   * 语义化 Cue 呼叫接口：置 status='cue'，回填 cue_to_id，更新 progress/links/notes 并触发 item.cued
   */
  cueItem(
    space: typeof spaces.$inferSelect,
    seq: number,
    actorId: string,
    input: CueItemRequest,
    defaultSource: EventSource = 'api',
  ): { item: ItemWithRelations; event_id: string } {
    const res = this.updateItem(
      space,
      seq,
      actorId,
      {
        expected_version: input.expected_version,
        status: 'cue',
        progress: input.progress,
        cue_to_id: input.cue_to_id,
        cue_to_handle: input.cue_to_handle,
        add_links: input.add_links,
        add_notes: input.add_notes,
        source: input.source ?? defaultSource,
        raw_input: input.raw_input,
      },
      defaultSource,
      'item.cued',
    );
    return { item: res.item, event_id: res.event_id };
  }

  /** 查询单条任务的审计事件流水（按时间与版本倒序） */
  listItemEvents(spaceId: string, seq: number): ItemEvent[] {
    const itemRow = this.getRawItemBySeq(spaceId, seq);
    const evRows = this.db
      .select()
      .from(events)
      .where(eq(events.itemId, itemRow.id))
      .orderBy(desc(events.itemVersion), desc(events.createdAt))
      .all();

    const actorMap = loadActorSummaryMap(
      this.db,
      evRows.map((e) => e.actorId),
    );

    return evRows.map((ev) => ({
      id: ev.id,
      space_id: ev.spaceId,
      item_id: ev.itemId,
      item_seq: ev.itemSeq,
      item_version: ev.itemVersion,
      actor_id: ev.actorId,
      actor: actorMap.get(ev.actorId),
      source: ev.source,
      type: ev.type,
      raw_input: ev.rawInput ?? null,
      diff: parseEventDiff(ev.diff),
      prev_state: parsePrevState(ev.prevState),
      created_at: ev.createdAt,
    }));
  }

  /**
   * 基于 event.prev_state 完整原子还原任务，并追加一条 item.reverted 事件
   * - 若撤销对象为 item.created（prev_state 为 null），则自动软取消（status='canceled'）使其同样可一键撤销
   */
  undo(
    space: typeof spaces.$inferSelect,
    actorId: string,
    params: { event_id?: string; target_seq?: number },
    source: EventSource = 'api',
  ): UndoResponse {
    let targetEvent: typeof events.$inferSelect | undefined;

    if (params.event_id) {
      targetEvent = this.db
        .select()
        .from(events)
        .where(
          and(eq(events.id, params.event_id), eq(events.spaceId, space.id)),
        )
        .get();
      if (!targetEvent) {
        throw Errors.notFound('指定的撤销事件不存在');
      }
    } else if (params.target_seq !== undefined) {
      const itemRow = this.getRawItemBySeq(space.id, params.target_seq);
      targetEvent = this.db
        .select()
        .from(events)
        .where(eq(events.itemId, itemRow.id))
        .orderBy(desc(events.createdAt), desc(events.itemVersion))
        .get();
    } else {
      targetEvent = this.db
        .select()
        .from(events)
        .where(eq(events.spaceId, space.id))
        .orderBy(desc(events.createdAt), desc(events.id))
        .get();
    }

    if (!targetEvent) {
      throw Errors.notFound('当前没有可撤销的操作记录');
    }

    const currentItem = this.db
      .select()
      .from(items)
      .where(eq(items.id, targetEvent.itemId))
      .get();
    if (!currentItem) {
      throw Errors.notFound('目标任务已不存在，无法撤销');
    }

    const beforeUndo = extractUndoState(currentItem);
    const parsedPrev = parsePrevState(targetEvent.prevState);

    // 若原事件是 item.created（prev_state 为 null），撤销时软取消该任务
    const restoredState: ItemUndoState = parsedPrev ?? {
      ...beforeUndo,
      status: 'canceled',
      cue_to_id: null,
      completed_at: null,
    };

    const diff = computeStateDiff(beforeUndo, restoredState);
    const now = new Date().toISOString();
    const newEventId = ulid();
    const nextVersion = currentItem.version + 1;

    this.db.transaction((tx) => {
      if(restoredState.parent_seq!==beforeUndo.parent_seq)this.validateParent(tx,space.id,restoredState.parent_seq,currentItem.seq);
      tx.update(items)
        .set({
          title: restoredState.title,
          status: restoredState.status,
          priority: restoredState.priority,
          tags: JSON.stringify(restoredState.tags),
          assigneeId: restoredState.assignee_id,
          cueToId: restoredState.cue_to_id,
          parentSeq: restoredState.parent_seq,
          snapshot: JSON.stringify(restoredState.snapshot),
          version: nextVersion,
          dueAt: restoredState.due_at,
          updatedAt: now,
          completedAt: restoredState.completed_at,
        })
        .where(eq(items.id, currentItem.id))
        .run();

      tx.insert(events)
        .values({
          id: newEventId,
          spaceId: space.id,
          itemId: currentItem.id,
          itemSeq: currentItem.seq,
          itemVersion: nextVersion,
          actorId,
          source,
          type: 'item.reverted',
          rawInput: `undo:${targetEvent.id}`,
          diff: JSON.stringify(diff),
          prevState: JSON.stringify(beforeUndo),
          createdAt: now,
        })
        .run();
    });

    const hydrated = this.getItemBySeq(space.id, currentItem.seq);
    this.emitMutation({
      eventId: newEventId,
      eventType: 'item.reverted',
      source,
      space,
      actorId,
      item: hydrated,
      diff,
      fromStatus: beforeUndo.status,
      toStatus: restoredState.status,
      revertedEventId: targetEvent.id,
    });

    return {
      reverted_event_id: targetEvent.id,
      new_event_id: newEventId,
      item: hydrated,
    };
  }

  /** 供无状态决策模型使用的活跃任务紧凑上下文读取（todo/doing/cue + 最近 10 条 done，上限 60 条） */
  getCompactContextItems(spaceId: string): ItemWithRelations[] {
    const allRows = this.db
      .select()
      .from(items)
      .where(eq(items.spaceId, spaceId))
      .all();

    const activeSet = new Set<string>(ACTIVE_ITEM_STATUSES);
    const activeRows = allRows.filter((r) => activeSet.has(r.status));
    const recentDoneRows = allRows
      .filter((r) => r.status === 'done')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 10);

    const activeHydrated = this.sortItemsByPriorityAndUpdated(
      this.hydrateItems(activeRows),
    );
    const doneHydrated = this.hydrateItems(recentDoneRows);

    return [...activeHydrated, ...doneHydrated].slice(0, 60);
  }
}

/** 根据 ID 加载单条 Actor 摘要（供 Webhook 等负载使用） */
export function getActorSummaryById(db: AppDb, actorId: string) {
  const row = db.select().from(actors).where(eq(actors.id, actorId)).get();
  return row ? toActorSummary(row) : null;
}
