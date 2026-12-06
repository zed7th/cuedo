import { eq, inArray } from 'drizzle-orm';
import {
  ACTIVE_ITEM_STATUSES,
  isItemCuedTo,
  type ActorSummary,
  type Space,
  type SpaceMember,
  type SpaceRole,
  type SpaceSummary,
} from '@cuedo/shared';
import type { AppDb } from '../db/index.ts';
import { actors, items, spaceMembers, spaces } from '../db/schema.ts';
import { toActorSummary } from '../middleware/auth.ts';

/** 将数据库 spaces 行转为标准 Space DTO */
export function toSpaceDto(row: typeof spaces.$inferSelect): Space {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? null,
    next_seq: row.nextSeq,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

/** 批量构建指定空间集合的 SpaceSummary（含成员数、活跃任务数、正在 Cue 我的数量、我的角色） */
export function buildSpaceSummaries(
  db: AppDb,
  actorId: string,
  spaceIds: readonly string[],
): SpaceSummary[] {
  if (spaceIds.length === 0) return [];

  const spaceRows = db
    .select()
    .from(spaces)
    .where(inArray(spaces.id, [...spaceIds]))
    .all();
  if (spaceRows.length === 0) return [];

  const memberRows = db
    .select()
    .from(spaceMembers)
    .where(inArray(spaceMembers.spaceId, [...spaceIds]))
    .all();

  const itemRows = db
    .select({
      spaceId: items.spaceId,
      status: items.status,
      cueToId: items.cueToId,
      creatorId: items.creatorId,
    })
    .from(items)
    .where(inArray(items.spaceId, [...spaceIds]))
    .all();

  const activeSet = new Set<string>(ACTIVE_ITEM_STATUSES);
  const memberCountMap = new Map<string, number>();
  const myRoleMap = new Map<string, SpaceRole>();
  for (const m of memberRows) {
    memberCountMap.set(m.spaceId, (memberCountMap.get(m.spaceId) ?? 0) + 1);
    if (m.actorId === actorId) {
      myRoleMap.set(m.spaceId, m.role);
    }
  }

  const activeCountMap = new Map<string, number>();
  const cueCountMap = new Map<string, number>();
  for (const it of itemRows) {
    if (activeSet.has(it.status)) {
      activeCountMap.set(it.spaceId, (activeCountMap.get(it.spaceId) ?? 0) + 1);
    }
    if (
      isItemCuedTo(
        {
          status: it.status,
          cue_to_id: it.cueToId ?? null,
          creator_id: it.creatorId,
        },
        actorId,
      )
    ) {
      cueCountMap.set(it.spaceId, (cueCountMap.get(it.spaceId) ?? 0) + 1);
    }
  }

  return spaceRows
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((sp) => ({
      ...toSpaceDto(sp),
      member_count: memberCountMap.get(sp.id) ?? 0,
      active_count: activeCountMap.get(sp.id) ?? 0,
      cue_count: cueCountMap.get(sp.id) ?? 0,
      my_role: myRoleMap.get(sp.id) ?? 'member',
    }));
}

/** 查询单个空间的成员完整列表 */
export function listSpaceMembers(db: AppDb, spaceId: string): SpaceMember[] {
  const rows = db
    .select({
      member: spaceMembers,
      actor: actors,
    })
    .from(spaceMembers)
    .innerJoin(actors, eq(spaceMembers.actorId, actors.id))
    .where(eq(spaceMembers.spaceId, spaceId))
    .all();

  return rows
    .sort((a, b) => a.member.joinedAt.localeCompare(b.member.joinedAt))
    .map((r) => ({
      space_id: r.member.spaceId,
      actor_id: r.member.actorId,
      role: r.member.role,
      joined_at: r.member.joinedAt,
      actor: toActorSummary(r.actor),
    }));
}

/** 加载一批 Actor ID 对应的脱敏摘要映射 */
export function loadActorSummaryMap(
  db: AppDb,
  actorIds: readonly string[],
): Map<string, ActorSummary> {
  const unique = Array.from(new Set(actorIds.filter(Boolean)));
  const map = new Map<string, ActorSummary>();
  if (unique.length === 0) return map;

  const rows = db.select().from(actors).where(inArray(actors.id, unique)).all();
  for (const row of rows) {
    map.set(row.id, toActorSummary(row));
  }
  return map;
}
