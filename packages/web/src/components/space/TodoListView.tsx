import { useMemo, useState, type ReactNode } from 'react';
import {
  formatSeq,
  ITEM_PRIORITIES,
  PRIORITY_WEIGHT,
  type ActorSummary,
  type ItemPriority,
  type ItemStatus,
  type ItemWithRelations,
  type SpaceMember,
} from '@cuedo/shared';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Paperclip,
  UserRound,
} from 'lucide-react';
import {
  formatDateTime,
  formatDueDate,
  formatRelativeTime,
  PRIORITY_META,
  STATUS_META,
} from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { ActorBadge, AssigneeQuickPicker } from '../ui/ActorBadge.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { PriorityIcon, PriorityQuickPicker } from '../ui/PriorityBadge.tsx';
import { StatusIcon, StatusQuickPicker } from '../ui/StatusBadge.tsx';
import { SpaceEmptyState } from './SpaceEmptyState.tsx';
import type { ListGroupBy } from './SpaceHeader.tsx';

type SortField = 'priority' | 'seq' | 'due_at' | 'updated_at';
type SortDir = 'asc' | 'desc';

interface TodoListViewProps {
  items: ItemWithRelations[];
  loading: boolean;
  isFiltered: boolean;
  groupBy: ListGroupBy;
  members: SpaceMember[];
  selectedSeq: number | null;
  actorMap: Map<string, ActorSummary>;
  onSelectItem: (item: ItemWithRelations) => void;
  onChangeStatus: (item: ItemWithRelations, status: ItemStatus) => Promise<void>;
  onChangePriority: (item: ItemWithRelations, priority: ItemPriority) => Promise<void>;
  onChangeAssignee: (item: ItemWithRelations, assigneeId: string | null) => Promise<void>;
  onResetFilters: () => void;
  onSelectExample: (text: string) => void;
}

/** 固定对齐的 7 列列宽规范（表头与数据行严格共享，杜绝 1px 错位） */
const COL_PRIORITY = 'w-[82px] shrink-0 flex items-center';
const COL_SEQ = 'w-[66px] shrink-0 flex items-center';
const COL_STATUS = 'w-[104px] shrink-0 flex items-center';
const COL_TASK = 'flex-1 min-w-0';
const COL_ASSIGNEE = 'hidden sm:flex w-[152px] shrink-0 items-center';
const COL_DUE = 'hidden md:flex w-[90px] shrink-0 items-center';
const COL_UPDATED = 'hidden lg:flex w-[84px] shrink-0 items-center justify-end';

const STATUS_GROUP_ORDER: readonly ItemStatus[] = ['cue', 'doing', 'todo', 'done', 'canceled'];

/** 统一稳定排序：支持分级 / 编号 / 截止日期 / 更新时间升降序 */
function sortTableItems(
  list: ItemWithRelations[],
  field: SortField,
  dir: SortDir,
): ItemWithRelations[] {
  const factor = dir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    let diff = 0;

    if (field === 'priority') {
      diff = (PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]) * factor;
    } else if (field === 'seq') {
      diff = (a.seq - b.seq) * factor;
    } else if (field === 'due_at') {
      const aTime = a.due_at ? Date.parse(a.due_at) : Number.NaN;
      const bTime = b.due_at ? Date.parse(b.due_at) : Number.NaN;
      const aValid = !Number.isNaN(aTime);
      const bValid = !Number.isNaN(bTime);
      if (aValid && bValid) {
        diff = (aTime - bTime) * factor;
      } else if (aValid !== bValid) {
        // 无截止日期的任务无论升/降序始终排在末尾，不干扰排期视野
        return aValid ? -1 : 1;
      }
    } else if (field === 'updated_at') {
      diff = a.updated_at.localeCompare(b.updated_at) * factor;
    }

    if (diff !== 0) return diff;
    // 次级兜底：优先按最近更新降序，再按编号降序保证确定性
    const uDiff = b.updated_at.localeCompare(a.updated_at);
    if (uDiff !== 0) return uDiff;
    return b.seq - a.seq;
  });
}

interface TableGroup {
  key: string;
  header: ReactNode;
  count: number;
  items: ItemWithRelations[];
  /** 是否使用 Cue 柔和暖琥珀轻托区 */
  isCueSurface?: boolean;
  defaultCollapsed?: boolean;
}

/** 可排序列头按钮（极简克制，悬停/激活清晰反馈方向箭头） */
function SortHeaderButton({
  label,
  field,
  activeField,
  activeDir,
  align = 'left',
  onToggle,
}: {
  label: string;
  field: SortField;
  activeField: SortField;
  activeDir: SortDir;
  align?: 'left' | 'right';
  onToggle: (field: SortField) => void;
}) {
  const isActive = activeField === field;

  return (
    <button
      type="button"
      onClick={() => onToggle(field)}
      aria-label={`按${label}排序${isActive ? (activeDir === 'asc' ? '（当前升序）' : '（当前降序）') : ''}`}
      className={cn(
        'group/sort inline-flex items-center gap-1 h-6 rounded px-1 -mx-1 text-[11.5px] font-medium transition-colors cursor-pointer select-none',
        align === 'right' && 'flex-row-reverse',
        isActive
          ? 'text-[var(--text-primary)]'
          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
      )}
    >
      <span>{label}</span>
      {isActive ? (
        activeDir === 'asc' ? (
          <ArrowUp size={11} strokeWidth={2.2} className="text-[var(--indigo-accent)] shrink-0" />
        ) : (
          <ArrowDown size={11} strokeWidth={2.2} className="text-[var(--indigo-accent)] shrink-0" />
        )
      ) : (
        <ArrowUpDown
          size={10.5}
          strokeWidth={1.85}
          className="opacity-0 group-hover/sort:opacity-55 transition-opacity shrink-0"
        />
      )}
    </button>
  );
}

/**
 * Linear 式高级简约、自解释列对齐表格视图
 * - 宽屏优雅居中（max-w-[1200px] mx-auto），7 列严格对齐：分级 / 编号 / 状态 / 任务 / 负责人 / 截止 / 更新
 * - 行内 1 秒直改分级、状态、负责人（Radix Portal 下拉，零误触抽屉，即时乐观更新）
 * - 支持按状态 / 按分级 / 按负责人 / 平铺 4 种分组模式 + 表头排序
 */
export function TodoListView({
  items,
  loading,
  isFiltered,
  groupBy,
  members,
  selectedSeq,
  actorMap,
  onSelectItem,
  onChangeStatus,
  onChangePriority,
  onChangeAssignee,
  onResetFilters,
  onSelectExample,
}: TodoListViewProps) {
  const [sortField, setSortField] = useState<SortField>('priority');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({
    'status:canceled': true,
  });

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      // 分级与截止时间默认升序（P0 最前、最早截止最前），编号与更新时间默认降序（最新在前）
      setSortDir(field === 'priority' || field === 'due_at' ? 'asc' : 'desc');
    }
  };

  const toggleGroupCollapsed = (groupKey: string, currentCollapsed: boolean) => {
    setCollapsedMap((prev) => ({ ...prev, [groupKey]: !currentCollapsed }));
  };

  const sortedFlatItems = useMemo(
    () => sortTableItems(items, sortField, sortDir),
    [items, sortField, sortDir],
  );

  // 根据当前分组模式组装有序分组（零任务分组自动隐藏，避免空占版面）
  const groups = useMemo<TableGroup[]>(() => {
    if (groupBy === 'none') return [];

    if (groupBy === 'status') {
      const result: TableGroup[] = [];
      for (const status of STATUS_GROUP_ORDER) {
        const subset = items.filter((it) => it.status === status);
        if (subset.length === 0) continue;
        const meta = STATUS_META[status];
        const sorted = sortTableItems(subset, sortField, sortDir);
        result.push({
          key: `status:${status}`,
          count: sorted.length,
          items: sorted,
          isCueSurface: status === 'cue',
          defaultCollapsed: status === 'canceled',
          header: (
            <span className="inline-flex items-center gap-2 min-w-0">
              <StatusIcon status={status} size={13} pulse={status === 'cue'} />
              <span
                className={cn(
                  'text-[12.5px] font-medium tracking-[-0.01em]',
                  status === 'cue'
                    ? 'text-[var(--cue-color)]'
                    : status === 'done' || status === 'canceled'
                      ? 'text-[var(--text-muted)]'
                      : 'text-[var(--text-primary)]',
                )}
              >
                {meta.groupLabel}
              </span>
            </span>
          ),
        });
      }
      return result;
    }

    if (groupBy === 'priority') {
      const result: TableGroup[] = [];
      for (const priority of ITEM_PRIORITIES) {
        const subset = items.filter((it) => it.priority === priority);
        if (subset.length === 0) continue;
        const meta = PRIORITY_META[priority];
        const sorted = sortTableItems(subset, sortField, sortDir);
        result.push({
          key: `priority:${priority}`,
          count: sorted.length,
          items: sorted,
          header: (
            <span className="inline-flex items-center gap-2 min-w-0">
              <PriorityIcon priority={priority} size={14} />
              <span
                className="text-[12.5px] font-medium tracking-[-0.01em] shrink-0"
                style={{
                  color:
                    priority === 'urgent' || priority === 'high'
                      ? meta.color
                      : 'var(--text-primary)',
                }}
              >
                {meta.groupTitle}
              </span>
              <span className="hidden sm:inline text-[11.5px] font-normal text-[var(--text-muted)] truncate">
                {meta.hint}
              </span>
            </span>
          ),
        });
      }
      return result;
    }

    // groupBy === 'assignee'：优先按空间成员顺序，再补历史负责人，最后未指派
    const bucketMap = new Map<string, { actor: ActorSummary | null; items: ItemWithRelations[] }>();
    const orderedKeys: string[] = [];

    for (const m of members) {
      bucketMap.set(m.actor_id, { actor: m.actor, items: [] });
      orderedKeys.push(m.actor_id);
    }

    const unassignedKey = '__unassigned__';
    bucketMap.set(unassignedKey, { actor: null, items: [] });

    for (const item of items) {
      const assigneeId = item.assignee_id;
      if (!assigneeId) {
        bucketMap.get(unassignedKey)?.items.push(item);
      } else {
        const existing = bucketMap.get(assigneeId);
        if (existing) {
          existing.items.push(item);
        } else {
          const fallbackActor = item.assignee ?? actorMap.get(assigneeId) ?? null;
          bucketMap.set(assigneeId, { actor: fallbackActor, items: [item] });
          orderedKeys.push(assigneeId);
        }
      }
    }
    orderedKeys.push(unassignedKey);

    const result: TableGroup[] = [];
    for (const key of orderedKeys) {
      const bucket = bucketMap.get(key);
      if (!bucket || bucket.items.length === 0) continue;
      const sorted = sortTableItems(bucket.items, sortField, sortDir);
      result.push({
        key: `assignee:${key}`,
        count: sorted.length,
        items: sorted,
        header: bucket.actor ? (
          <span className="inline-flex items-center gap-2 min-w-0">
            <ActorBadge actor={bucket.actor} actorMap={actorMap} size="xs" showHandle />
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-muted)]">
            <span className="inline-flex items-center justify-center size-[17px] rounded-full border border-dashed border-[var(--border-strong)]">
              <UserRound size={9.5} />
            </span>
            <span>未指派</span>
          </span>
        ),
      });
    }
    return result;
  }, [groupBy, items, members, actorMap, sortField, sortDir]);

  // 空态保持精致 SpaceEmptyState（含 P1 分级示例胶囊）
  if (!loading && items.length === 0) {
    return (
      <div className="pt-4">
        <SpaceEmptyState
          isFiltered={isFiltered}
          members={members}
          onResetFilters={onResetFilters}
          onSelectExample={onSelectExample}
        />
      </div>
    );
  }

  /** 渲染单行对齐表格项 */
  const renderRow = (item: ItemWithRelations, inCueGroup = false) => {
    const isSelected = selectedSeq === item.seq;
    const isCue = item.status === 'cue';
    const isDone = item.status === 'done';
    const isCanceled = item.status === 'canceled';
    const due = formatDueDate(item.due_at);
    const attCount = item.attachments?.length ?? item.snapshot.attachment_ids.length;
    const linkCount = item.snapshot.links.length;
    const cueTarget = isCue
      ? (item.cue_to ?? item.creator ?? (item.cue_to_id ? actorMap.get(item.cue_to_id) : undefined))
      : null;
    const showCueProgressLine = isCue && Boolean(cueTarget || item.snapshot.progress);

    return (
      <div
        key={item.id}
        role="row"
        data-item-seq={item.seq}
        onClick={() => onSelectItem(item)}
        className={cn(
          'group relative flex items-start gap-3 px-3 py-[9px] min-h-[42px] transition-colors cursor-pointer',
          isSelected
            ? 'bg-[var(--bg-active)]'
            : inCueGroup
              ? 'hover:bg-[var(--surface-card)]/75'
              : 'hover:bg-[var(--bg-hover)]',
        )}
      >
        {/* Cue 状态左侧极细 2px 暖琥珀引导线（不占布局宽度，保持各列零偏移） */}
        {isCue && (
          <span className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-[var(--cue-dot)]" />
        )}

        {/* 1. 分级列（固定 82px，1 秒行内直改） */}
        <div className={cn(COL_PRIORITY, 'h-[24px]')}>
          <PriorityQuickPicker
            priority={item.priority}
            onSelect={(next) => {
              void onChangePriority(item, next);
            }}
          />
        </div>

        {/* 2. 编号列（固定 66px，严格 tabular-nums） */}
        <div className={cn(COL_SEQ, 'h-[24px]')}>
          <span className="font-seq text-[12px] text-[var(--text-muted)] select-none leading-none">
            {formatSeq(item.seq)}
          </span>
        </div>

        {/* 3. 状态列（固定 104px，自解释中文微胶囊，1 秒行内直改） */}
        <div className={cn(COL_STATUS, 'h-[24px]')}>
          <StatusQuickPicker
            status={item.status}
            variant="pill"
            onSelect={(next) => {
              void onChangeStatus(item, next);
            }}
          />
        </div>

        {/* 4. 任务列（flex-1 min-w-0：主行锐利标题 + 最多2标签 + 链接/附件微标 + Cue通过按钮；Cue 次行暖琥珀进展） */}
        <div className={COL_TASK}>
          <div className="flex items-center gap-2 min-w-0 h-[24px]">
            {item.parent_seq && (
              <span
                title={`父任务 ${formatSeq(item.parent_seq)}`}
                className="font-seq text-[10.5px] px-1 py-[1px] rounded shrink-0 bg-[var(--bg-subtle)] text-[var(--text-muted)]"
              >
                ↳ {formatSeq(item.parent_seq)}
              </span>
            )}

            <span
              title={item.title}
              className={cn(
                'text-[13.5px] leading-[1.4] tracking-[-0.01em] truncate min-w-0 text-[var(--text-primary)]',
                isDone || isCanceled ? 'line-through opacity-50 font-normal' : 'font-medium',
              )}
            >
              {item.title}
            </span>

            {item.tags.slice(0, 2).map((tag) => (
              <Badge key={tag} variant="subtle" className="hidden lg:inline-flex">
                #{tag}
              </Badge>
            ))}
            {item.tags.length > 2 && (
              <Badge
                variant="subtle"
                title={item.tags.slice(2).map((t) => `#${t}`).join(' ')}
                className="hidden lg:inline-flex font-seq text-[10.5px]"
              >
                +{item.tags.length - 2}
              </Badge>
            )}

            {linkCount > 0 && (
              <span
                title={`${linkCount} 个产出链接`}
                className="hidden sm:inline-flex items-center gap-0.5 text-[11px] font-seq text-[var(--text-muted)] shrink-0"
              >
                <ExternalLink size={11} />
                {linkCount}
              </span>
            )}

            {attCount > 0 && (
              <span
                title={`${attCount} 个附件`}
                className="hidden sm:inline-flex items-center gap-0.5 text-[11px] font-seq text-[var(--text-muted)] shrink-0"
              >
                <Paperclip size={11} />
                {attCount}
              </span>
            )}

            {/* Cue 任务快捷通过按钮：容纳在任务列末端，绝不遮挡右侧三列对齐 */}
            {isCue && (
              <Button
                variant="success"
                size="xs"
                title="一键通过并流转至已完成"
                onClick={(e) => {
                  e.stopPropagation();
                  void onChangeStatus(item, 'done');
                }}
                className="ml-auto h-[22px] px-2 text-[11px] shrink-0"
              >
                <Check size={11} strokeWidth={2.6} />
                <span>通过</span>
              </Button>
            )}
          </div>

          {/* Cue 任务专属进展提示行（紧贴主行下方，克制柔和暖琥珀语义） */}
          {showCueProgressLine && (
            <div className="mt-1 flex items-center gap-1.5 min-w-0 text-[12px] leading-[1.4]">
              {cueTarget && (
                <span className="font-seq text-[11px] font-medium shrink-0 text-[var(--cue-color)]">
                  @{cueTarget.handle}
                </span>
              )}
              {cueTarget && item.snapshot.progress && (
                <span className="text-[var(--cue-color)]/55 shrink-0">·</span>
              )}
              {item.snapshot.progress && (
                <span className="truncate text-[var(--text-secondary)]">
                  {item.snapshot.progress}
                </span>
              )}
            </div>
          )}
        </div>

        {/* 5. 负责人列（固定 152px，1 秒行内直改，Agent 显示 Zed · CC 双徽章） */}
        <div className={cn(COL_ASSIGNEE, 'h-[24px]')}>
          <AssigneeQuickPicker
            assignee={item.assignee}
            members={members}
            actorMap={actorMap}
            onSelect={(nextActorId) => {
              void onChangeAssignee(item, nextActorId);
            }}
          />
        </div>

        {/* 6. 截止列（固定 90px，逾期柔和红 / 今明柔和琥珀 / 空值克制 —） */}
        <div className={cn(COL_DUE, 'h-[24px]')}>
          {due ? (
            <span
              title={`截止时间：${formatDateTime(item.due_at)}`}
              className="inline-flex items-center gap-1 font-seq text-[11.5px] whitespace-nowrap leading-none"
              style={{
                color:
                  isDone || isCanceled
                    ? 'var(--text-muted)'
                    : due.overdue
                      ? 'var(--priority-urgent-color)'
                      : due.soon
                        ? 'var(--cue-color)'
                        : 'var(--text-secondary)',
              }}
            >
              <Calendar size={11} strokeWidth={1.85} className="shrink-0 opacity-80" />
              <span>
                {isDone || isCanceled
                  ? new Date(item.due_at!).toLocaleDateString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                    })
                  : due.text}
              </span>
            </span>
          ) : (
            <span className="text-[12px] text-[var(--text-muted)]/60 select-none leading-none">
              —
            </span>
          )}
        </div>

        {/* 7. 更新列（固定 84px，右对齐相对时间） */}
        <div className={cn(COL_UPDATED, 'h-[24px]')}>
          <span
            title={`最近更新：${formatDateTime(item.updated_at)}`}
            className="font-seq text-[11.5px] text-[var(--text-muted)] whitespace-nowrap leading-none"
          >
            {formatRelativeTime(item.updated_at)}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-[1200px] mx-auto pb-36" role="table" aria-label="任务分列表格">
      {/* 固定 34px 对齐列头（仅在有任务时渲染） */}
      <div
        role="row"
        className="sticky top-0 z-10 h-[34px] flex items-center gap-3 px-3 bg-[var(--surface-workspace)]/95 backdrop-blur-xs border-b border-[var(--border-subtle)] select-none"
      >
        <div role="columnheader" className={COL_PRIORITY}>
          <SortHeaderButton
            label="分级"
            field="priority"
            activeField={sortField}
            activeDir={sortDir}
            onToggle={handleToggleSort}
          />
        </div>
        <div role="columnheader" className={COL_SEQ}>
          <SortHeaderButton
            label="编号"
            field="seq"
            activeField={sortField}
            activeDir={sortDir}
            onToggle={handleToggleSort}
          />
        </div>
        <div
          role="columnheader"
          className={cn(COL_STATUS, 'text-[11.5px] font-medium text-[var(--text-muted)]')}
        >
          状态
        </div>
        <div
          role="columnheader"
          className={cn(COL_TASK, 'text-[11.5px] font-medium text-[var(--text-muted)]')}
        >
          任务
        </div>
        <div
          role="columnheader"
          className={cn(COL_ASSIGNEE, 'text-[11.5px] font-medium text-[var(--text-muted)]')}
        >
          负责人
        </div>
        <div role="columnheader" className={COL_DUE}>
          <SortHeaderButton
            label="截止"
            field="due_at"
            activeField={sortField}
            activeDir={sortDir}
            onToggle={handleToggleSort}
          />
        </div>
        <div role="columnheader" className={COL_UPDATED}>
          <SortHeaderButton
            label="更新"
            field="updated_at"
            activeField={sortField}
            activeDir={sortDir}
            align="right"
            onToggle={handleToggleSort}
          />
        </div>
      </div>

      {/* 表格主体：平铺模式或分组模式 */}
      {groupBy === 'none' ? (
        <div className="divide-y divide-[var(--border-subtle)]">
          {sortedFlatItems.map((item) => renderRow(item, false))}
        </div>
      ) : (
        <div className="space-y-5 pt-3">
          {groups.map((group) => {
            const isCollapsed = collapsedMap[group.key] ?? group.defaultCollapsed ?? false;

            return (
              <section key={group.key}>
                {/* 精致可折叠分组栏 */}
                <button
                  type="button"
                  onClick={() => toggleGroupCollapsed(group.key, isCollapsed)}
                  aria-expanded={!isCollapsed}
                  className="group/sec flex items-center gap-2 w-full px-3 py-1.5 text-left rounded-md hover:bg-[var(--bg-hover)]/65 transition-colors cursor-pointer select-none"
                >
                  <span className="text-[var(--text-muted)] group-hover/sec:text-[var(--text-secondary)] transition-colors shrink-0">
                    {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </span>
                  {group.header}
                  <span className="font-seq text-[11.5px] text-[var(--text-muted)] shrink-0">
                    {group.count}
                  </span>
                </button>

                {/* 分组内容行：Cue 分组以 -mx-px 抵消 1px 细边，确保 7 列与表头 0px 严丝合缝对齐 */}
                {!isCollapsed &&
                  (group.isCueSurface ? (
                    <div className="mt-1 -mx-px rounded-xl overflow-hidden bg-[var(--cue-bg)] border border-[var(--cue-border)] divide-y divide-[var(--cue-border)]/65">
                      {group.items.map((item) => renderRow(item, true))}
                    </div>
                  ) : (
                    <div className="mt-0.5 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                      {group.items.map((item) => renderRow(item, false))}
                    </div>
                  ))}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
