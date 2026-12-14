import { MarkdownInline } from '../ui/MarkdownView';
import { useMemo, useState, type ReactNode } from 'react';
import {
  ITEM_PRIORITIES,
  PRIORITY_WEIGHT,
  type ActorSummary,
  type BoardColumn,
  type ItemPriority,
  type ItemStatus,
  type ItemWithRelations,
  type SpaceMember,
} from '@cuedo/shared';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  UserRound,
} from 'lucide-react';
import { AddIcon, AttachmentIcon, DateIcon } from '@/components/ui/WorkspaceIcons';
import {
  formatDateTime,
  formatDueDate,
  formatRelativeTime,
  PRIORITY_META,
  STATUS_META,
  STATUS_GROUP_ORDER,
} from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { ActorBadge, AssigneeQuickPicker } from '../ui/ActorBadge.tsx';
import { Badge, TaskTag } from '../ui/badge.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Button } from '../ui/button.tsx';
import { PriorityIcon, PriorityQuickPicker } from '../ui/PriorityBadge.tsx';
import { StatusIcon, StatusQuickPicker } from '../ui/StatusBadge.tsx';
import { SpaceEmptyState } from './SpaceEmptyState.tsx';
import type { ListGroupBy } from './SpaceHeader.tsx';

type SortField = 'priority' | 'seq' | 'due_at' | 'updated_at';
type SortDir = 'asc' | 'desc';

export interface TodoListViewProps {
  items: ItemWithRelations[];
  loading: boolean;
  isFiltered: boolean;
  groupBy: ListGroupBy;
  listSort: ReturnType<typeof useListSort>;
  onQuickCreateInGroup?: (status: BoardColumn) => void;
  members: SpaceMember[];
  selectedSeq: number | null;
  actorMap: Map<string, ActorSummary>;
  onSelectItem: (item: ItemWithRelations, order: ItemWithRelations[]) => void;
  onChangeStatus: (item: ItemWithRelations, status: ItemStatus) => Promise<void>;
  onChangePriority: (item: ItemWithRelations, priority: ItemPriority) => Promise<void>;
  onChangeAssignee: (item: ItemWithRelations, assigneeId: string | null) => Promise<void>;
  onResetFilters: () => void;
  onCreateTask: () => void;
}

/** 表头和数据行共用列宽，按工作区实际宽度收起辅助字段。 */
const COL_PRIORITY = 'task-priority w-[76px] shrink-0 flex items-center';
const COL_SEQ = 'task-seq w-[54px] shrink-0 flex items-center';
const COL_STATUS = 'task-status w-[72px] shrink-0 flex items-center';
const COL_TASK = 'task-title flex-1 min-w-0';
const COL_ASSIGNEE = 'task-assignee flex w-[128px] shrink-0 items-center';
const COL_DUE = 'task-due flex w-[90px] shrink-0 items-center';
const COL_UPDATED = 'task-updated flex w-[86px] shrink-0 items-center justify-end';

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

export function useListSort() {
  const [sortField, setSortField] = useState<SortField>('priority');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      // 分级与截止时间默认升序（P0 最前、最早截止最前），编号与更新时间默认降序（最新在前）
      setSortDir(field === 'priority' || field === 'due_at' ? 'asc' : 'desc');
    }
  };

  return { sortField, sortDir, handleToggleSort };
}

const sortLabels = { priority: '优先级', seq: '编号', due_at: '截止日期', updated_at: '更新时间' };

export function ListSortMenu({
  sortField,
  sortDir,
  handleToggleSort,
}: ReturnType<typeof useListSort>) {
  const direction = sortDir === 'asc' ? '升序' : '降序';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="list-sort gap-1 px-2"
          aria-label={`列表排序，当前按${sortLabels[sortField]}${direction}`}
          title="选择排序字段，再次选择切换方向"
        >
          {sortDir === 'asc' ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
          {sortLabels[sortField]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {(Object.keys(sortLabels) as SortField[]).map((field) => (
          <DropdownMenuItem key={field} onSelect={() => handleToggleSort(field)}>
            按{sortLabels[field]}排序
            {sortField === field &&
              (sortDir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface TableGroup {
  key: string;
  header: ReactNode;
  count: number;
  items: ItemWithRelations[];
  /** 是否使用 Cue 柔和暖琥珀轻托区 */
  isCueSurface?: boolean;
  defaultCollapsed?: boolean;
  createStatus?: BoardColumn;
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
        'group/sort inline-flex whitespace-nowrap items-center gap-1 h-6 rounded px-1 -mx-1 text-xs font-medium transition-colors cursor-pointer select-none',
        align === 'right' && 'flex-row-reverse',
        isActive
          ? 'text-[var(--text-primary)]'
          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
      )}
    >
      <span>{label}</span>
      {isActive ? (
        activeDir === 'asc' ? (
          <ArrowUp size={11} strokeWidth={2.2} className="text-[var(--ring)] shrink-0" />
        ) : (
          <ArrowDown size={11} strokeWidth={2.2} className="text-[var(--ring)] shrink-0" />
        )
      ) : (
        <ArrowUpDown
          size={10.5}
          strokeWidth={1.85}
          className="opacity-0 group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100 transition-opacity shrink-0"
        />
      )}
    </button>
  );
}

/**
 * 空间任务分组表格
 * 列表与表头共享列宽。状态、优先级与负责人可行内修改。
 */
export function TodoListView({
  items,
  loading,
  isFiltered,
  groupBy,
  listSort,
  onQuickCreateInGroup,
  members,
  selectedSeq,
  actorMap,
  onSelectItem,
  onChangeStatus,
  onChangePriority,
  onChangeAssignee,
  onResetFilters,
  onCreateTask,
}: TodoListViewProps) {
  const { sortField, sortDir, handleToggleSort } = listSort;
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({
    'status:canceled': true,
  });

  const toggleGroupCollapsed = (groupKey: string, currentCollapsed: boolean) => {
    setCollapsedMap((prev) => ({ ...prev, [groupKey]: !currentCollapsed }));
  };

  const sortedFlatItems = useMemo(
    () => (groupBy === 'none' ? sortTableItems(items, sortField, sortDir) : []),
    [groupBy, items, sortField, sortDir],
  );

  // 隐藏无任务的分组。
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
          createStatus: status === 'canceled' ? undefined : status,
          header: (
            <span className="inline-flex items-center gap-2 min-w-0">
              <StatusIcon status={status} size={15} />
              <span
                className={cn(
                  'text-[13px] font-semibold tracking-[-0.01em]',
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
                className="text-[13px] font-semibold tracking-[-0.01em] shrink-0"
                style={{
                  color:
                    priority === 'urgent' || priority === 'high'
                      ? meta.color
                      : 'var(--text-primary)',
                }}
              >
                {meta.groupTitle}
              </span>
              <span className="hidden sm:inline text-xs font-normal text-[var(--text-muted)] truncate">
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
            <ActorBadge actor={bucket.actor} actorMap={actorMap} size="xs" inline showHandle />
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-muted)]">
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
          onCreateTask={onCreateTask}
        />
      </div>
    );
  }

  /** 渲染单行对齐表格项 */
  const visibleItems =
    groupBy === 'none'
      ? sortedFlatItems
      : groups.flatMap((group) =>
          (collapsedMap[group.key] ?? group.defaultCollapsed) ? [] : group.items,
        );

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
        aria-selected={isSelected}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.target === event.currentTarget)
            onSelectItem(item, visibleItems);
        }}
        onClick={() => onSelectItem(item, visibleItems)}
        className={cn(
          'task-line group relative flex items-center gap-2 py-1 transition-colors cursor-pointer',
          isSelected
            ? 'bg-[var(--bg-active)]'
            : inCueGroup
              ? 'hover:bg-[var(--surface-card)]/75'
              : 'hover:bg-[var(--surface-shell)]',
        )}
      >
        {/* Cue 状态左侧极细 2px 暖琥珀引导线（不占布局宽度，保持各列零偏移） */}
        {isCue && (
          <span className="cue-stripe absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-[var(--cue-dot)]" />
        )}

        <div className={cn(COL_SEQ, 'h-[24px]')}>
          <span className="font-seq text-[12px] text-[var(--text-muted)] select-none leading-none">
            {item.seq}
          </span>
        </div>

        <div className={COL_TASK}>
          <div className="flex items-center gap-2 min-w-0 h-[24px]">
            {item.parent_seq && (
              <span
                title={`父任务 ${item.parent_seq}`}
                className="font-seq task-parent max-w-16 truncate text-[10.5px] px-1 py-[1px] rounded shrink-0 bg-[var(--bg-subtle)] text-[var(--text-muted)]"
              >
                父任务 {item.parent_seq}
              </span>
            )}

            <span
              title={`查看任务详情 · ${item.title}`}
              className={cn(
                'task-copy text-[13px] leading-[1.4] tracking-[-0.01em] truncate min-w-0 text-[var(--text-primary)]',
                isDone || isCanceled ? 'line-through opacity-50 font-normal' : 'font-medium',
              )}
            >
              <MarkdownInline content={item.title} />
            </span>

            {item.tags.slice(0, 2).map((tag) => (
              <TaskTag
                key={tag}
                name={tag}
                className="task-tag hidden lg:inline-flex max-w-[16%]"
              />
            ))}
            {item.tags.length > 2 && (
              <Badge
                variant="tag"
                title={item.tags.slice(2).join(' ')}
                className="task-tag hidden lg:inline-flex max-w-[16%] truncate font-seq text-[10.5px]"
              >
                +{item.tags.length - 2}
              </Badge>
            )}

            {linkCount > 0 && (
              <span
                title={`${linkCount} 个产出链接`}
                className="task-attachment hidden sm:inline-flex items-center gap-0.5 text-[11px] font-seq text-[var(--text-muted)] shrink-0"
              >
                <ExternalLink size={11} />
                {linkCount}
              </span>
            )}

            {attCount > 0 && (
              <span
                title={`${attCount} 个附件`}
                className="task-attachment hidden sm:inline-flex items-center gap-0.5 text-[11px] font-seq text-[var(--text-muted)] shrink-0"
              >
                <AttachmentIcon size={11} />
                {attCount}
              </span>
            )}

            {/* Cue 任务快捷通过按钮：容纳在任务列末端，绝不遮挡右侧三列对齐 */}
            {isCue && (
              <Button
                variant="success"
                size="xs"
                aria-label="验收通过"
                title="验收通过并标记为已完成"
                onClick={(e) => {
                  e.stopPropagation();
                  void onChangeStatus(item, 'done');
                }}
                className="task-approve ml-auto h-6 px-2 text-xs shrink-0"
              >
                <Check size={11} strokeWidth={2.6} />
                <span>验收通过</span>
              </Button>
            )}
          </div>

          {/* Cue 任务专属进展提示行（紧贴主行下方，克制柔和暖琥珀语义） */}
          {showCueProgressLine && (
            <div className="cue-progress mt-0.5 flex items-center gap-1.5 min-w-0 text-xs leading-[1.4]">
              {cueTarget && (
                <span className="font-seq text-xs shrink-0 font-medium max-w-[42%] truncate text-[var(--cue-color)]">
                  待 @{cueTarget.handle} 确认
                </span>
              )}
              {cueTarget && item.snapshot.progress && (
                <span className="text-[var(--cue-color)]/55 shrink-0">·</span>
              )}
              {item.snapshot.progress && (
                <span title={item.snapshot.progress} className="truncate text-[var(--cue-color)]">
                  <MarkdownInline content={item.snapshot.progress} />
                </span>
              )}
            </div>
          )}
        </div>

        <div className={cn(COL_STATUS, 'h-[24px]')}>
          <StatusQuickPicker
            status={item.status}
            size={16}
            variant="inline"
            onSelect={(next) => {
              void onChangeStatus(item, next);
            }}
          />
        </div>

        <div className={cn(COL_PRIORITY, 'h-[24px]')}>
          <PriorityQuickPicker
            priority={item.priority}
            onSelect={(next) => {
              void onChangePriority(item, next);
            }}
          />
        </div>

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

        <div className={cn(COL_DUE, 'h-[24px]')}>
          {due ? (
            <span
              title={`截止时间：${formatDateTime(item.due_at)}`}
              className="inline-flex items-center gap-1 font-seq text-xs whitespace-nowrap leading-none"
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
              <DateIcon size={11} className="shrink-0 opacity-80" />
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
            <span className="empty-date text-xs text-[var(--text-muted)] select-none leading-none">
              —
            </span>
          )}
        </div>

        <div className={cn(COL_UPDATED, 'h-[24px]')}>
          <span
            title={`最近更新：${formatDateTime(item.updated_at)}`}
            className="font-seq text-xs text-[var(--text-muted)] whitespace-nowrap leading-none"
          >
            {formatRelativeTime(item.updated_at)}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="task-list pb-6" data-group={groupBy} role="table" aria-label="任务分列表格">
      {/* 固定对齐列头（仅在有任务时渲染） */}
      <div
        role="row"
        className="list-heading sticky top-0 z-10 h-8 flex items-center gap-2 bg-[var(--surface-workspace)] select-none"
      >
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
          className={cn(COL_TASK, 'text-xs font-medium text-[var(--text-muted)]')}
        >
          任务
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="xs"
                variant="ghost"
                aria-label="日期排序"
                className="compact-sort ml-1 hidden px-1 text-[11px]"
              >
                <ArrowUpDown size={12} />
                日期排序
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {(['due_at', 'updated_at'] as const).map((field) => (
                <DropdownMenuItem key={field} onSelect={() => handleToggleSort(field)}>
                  {field === 'due_at' ? '按截止日期排序' : '按更新时间排序'}
                  {sortField === field &&
                    (sortDir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div
          role="columnheader"
          className={cn(COL_STATUS, 'text-xs font-medium text-[var(--text-muted)]')}
        >
          状态
        </div>
        <div role="columnheader" className={COL_PRIORITY}>
          <SortHeaderButton
            label="优先级"
            field="priority"
            activeField={sortField}
            activeDir={sortDir}
            onToggle={handleToggleSort}
          />
        </div>
        <div
          role="columnheader"
          className={cn(COL_ASSIGNEE, 'text-xs font-medium text-[var(--text-muted)]')}
        >
          负责人
        </div>
        <div role="columnheader" className={COL_DUE}>
          <SortHeaderButton
            label="截止日期"
            field="due_at"
            activeField={sortField}
            activeDir={sortDir}
            onToggle={handleToggleSort}
          />
        </div>
        <div role="columnheader" className={COL_UPDATED}>
          <SortHeaderButton
            label="更新时间"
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
        sortedFlatItems.map((item) => renderRow(item))
      ) : (
        <div>
          {groups.map((group) => {
            const isCollapsed = collapsedMap[group.key] ?? group.defaultCollapsed ?? false;
            const { createStatus } = group;

            return (
              <section key={group.key} className="task-section">
                <div className="task-section-heading">
                  <button
                    type="button"
                    onClick={() => toggleGroupCollapsed(group.key, isCollapsed)}
                    aria-expanded={!isCollapsed}
                    className="task-group group/sec flex items-center gap-2 w-full py-1 text-left transition-colors cursor-pointer select-none"
                  >
                    <span className="text-[var(--text-muted)] group-hover/sec:text-[var(--text-secondary)] transition-colors shrink-0">
                      {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </span>
                    {group.header}
                    <span className="group-count font-seq text-xs text-[var(--text-muted)] shrink-0">
                      {group.count}
                      <span className="sr-only"> 项</span>
                    </span>
                  </button>
                  {createStatus && onQuickCreateInGroup && (
                    <Button
                      className="group-create hidden"
                      variant="ghost"
                      size="icon-xs"
                      title={`在${STATUS_META[createStatus].cnLabel}分组新建任务`}
                      aria-label={`在${STATUS_META[createStatus].cnLabel}分组新建任务`}
                      onClick={() => onQuickCreateInGroup(createStatus)}
                    >
                      <AddIcon size={14} />
                    </Button>
                  )}
                </div>

                {/* 分组共用列宽，待验收行单独标色 */}
                {!isCollapsed && (
                  <div
                    className={cn('section-rows', group.isCueSurface && 'bg-[var(--cue-bg)]/50')}
                  >
                    {group.items.map((item) => renderRow(item, group.isCueSurface))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
