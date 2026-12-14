import { MarkdownInline } from '../ui/MarkdownView';
import { useMemo, useState } from 'react';
import {
  BOARD_COLUMNS,
  PRIORITY_WEIGHT,
  type BoardColumn,
  type ItemStatus,
  type ItemWithRelations,
} from '@cuedo/shared';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, ExternalLink } from 'lucide-react';
import { AddIcon, AttachmentIcon, DateIcon } from '@/components/ui/WorkspaceIcons';
import { formatDueDate, STATUS_META } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { AssigneeQuickPicker } from '../ui/ActorBadge.tsx';
import { Badge, TaskTag } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { PriorityQuickPicker } from '../ui/PriorityBadge.tsx';
import { StatusIcon } from '../ui/StatusBadge.tsx';
import { SpaceEmptyState } from './SpaceEmptyState.tsx';
import type { TodoListViewProps } from './TodoListView';

type CardEditing = Pick<
  TodoListViewProps,
  'members' | 'actorMap' | 'onChangePriority' | 'onChangeAssignee'
>;

interface KanbanBoardViewProps extends CardEditing {
  items: ItemWithRelations[];
  isFiltered: boolean;
  selectedSeq: number | null;
  onSelectItem: (item: ItemWithRelations, order: ItemWithRelations[]) => void;
  onMoveStatus: (item: ItemWithRelations, status: ItemStatus) => Promise<void>;
  onResetFilters: () => void;
  onCreateTask: () => void;
  onQuickCreateInColumn: (column: BoardColumn) => void;
}

const COLUMN_PREFIX = 'col:';

interface CardProps {
  item: ItemWithRelations;
  selected: boolean;
  editing: CardEditing;
  isCueColumn: boolean;
  isDraggingOverlay?: boolean;
  onClick?: () => void;
  onQuickDone?: () => void;
}

/** 看板卡片在标题下显示进展，底部保留优先级和负责人快选。 */
function KanbanCardSurface({
  item,
  selected,
  editing,
  isCueColumn,
  isDraggingOverlay = false,
  onClick,
  onQuickDone,
}: CardProps) {
  const { actorMap, members, onChangePriority, onChangeAssignee } = editing;
  const due = item.status === 'done' ? null : formatDueDate(item.due_at);
  const attCount = item.attachments?.length ?? item.snapshot.attachment_ids.length;
  const linkCount = item.snapshot.links.length;
  const cueTarget =
    item.status === 'cue'
      ? (item.cue_to ?? item.creator ?? (item.cue_to_id ? actorMap.get(item.cue_to_id) : undefined))
      : null;

  return (
    <div
      onClick={onClick}
      className={cn(
        'board-card group relative rounded-lg px-2.5 pt-2 pb-1.5 transition-all duration-150 select-none overflow-hidden bg-[var(--surface-card)]',
        isDraggingOverlay
          ? 'shadow-[var(--shadow-md)] ring-1 ring-[var(--border-strong)]'
          : selected
            ? 'shadow-[var(--shadow-card-hover)] ring-1 ring-[var(--ring-border)]'
            : 'cuedo-card',
      )}
    >
      {/* Cue 卡片左侧极细 2px 暖琥珀引导线 */}
      {isCueColumn && (
        <span className="absolute left-0 top-2.5 bottom-2.5 w-[2px] rounded-full bg-[var(--cue-dot)]" />
      )}

      <div className="flex items-start gap-2">
        <span className="font-seq text-xs leading-5 text-[var(--text-muted)]">{item.seq}</span>
        <div
          title={item.title}
          className={cn(
            'text-[13px] font-medium leading-5 tracking-[-0.01em] line-clamp-2 [overflow-wrap:anywhere] min-w-0 flex-1 text-[var(--text-primary)]',
            item.status === 'done' && 'line-through opacity-50 font-normal',
          )}
        >
          <MarkdownInline content={item.title} />
        </div>

        {isCueColumn && onQuickDone && (
          <Button
            variant="success"
            size="xs"
            title="验收通过并标记完成"
            onClick={(e) => {
              e.stopPropagation();
              onQuickDone();
            }}
            className="px-1.5 text-[11px] shrink-0"
          >
            <Check size={10} strokeWidth={2.75} />
            <span>通过</span>
          </Button>
        )}
      </div>

      {/* Cue 卡片保留接收人和最多两行进展。 */}
      {isCueColumn && (cueTarget || item.snapshot.progress) && (
        <div className="board-cue mt-1 rounded-sm px-1.5 py-1 text-xs leading-4 bg-[var(--cue-bg)] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
          {cueTarget && (
            <span className="font-seq text-[11px] mr-1.5 text-[var(--cue-color)]">
              待 @{cueTarget.handle} 确认
            </span>
          )}
          {item.snapshot.progress && (
            <span className="line-clamp-2">
              <MarkdownInline content={item.snapshot.progress} />
            </span>
          )}
        </div>
      )}

      {/* 非 Cue 卡片若有最新进展，轻度展示一行 */}
      {!isCueColumn && item.snapshot.progress && (
        <p className="mt-1 text-xs line-clamp-1 leading-snug text-[var(--text-muted)]">
          <MarkdownInline content={item.snapshot.progress} />
        </p>
      )}

      {/* 标签、链接和日期共用一行，空间不足时换行。 */}
      {(item.tags.length > 0 || linkCount > 0 || attCount > 0 || due) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {item.tags.slice(0, 3).map((tag) => (
            <TaskTag key={tag} name={tag} className="max-w-full" />
          ))}
          {item.tags.length > 3 && (
            <Badge variant="tag" title={item.tags.slice(3).join(' ')} className="font-seq">
              +{item.tags.length - 3}
            </Badge>
          )}
          {linkCount > 0 && (
            <span
              title={`${linkCount} 个产出链接`}
              className="inline-flex items-center gap-0.5 font-seq text-[11px] shrink-0 text-[var(--text-muted)]"
            >
              <ExternalLink size={10} />
              {linkCount}
            </span>
          )}
          {attCount > 0 && (
            <span
              title={`${attCount} 个附件`}
              className="inline-flex items-center gap-0.5 font-seq text-[11px] shrink-0 text-[var(--text-muted)]"
            >
              <AttachmentIcon size={10} />
              {attCount}
            </span>
          )}
          {due && (
            <span
              className="inline-flex items-center gap-0.5 text-[11px] shrink-0"
              style={{
                color: due.overdue
                  ? 'var(--urgent-color)'
                  : due.soon
                    ? 'var(--cue-color)'
                    : 'var(--text-muted)',
              }}
            >
              <DateIcon size={10} />
              {due.text}
            </span>
          )}
        </div>
      )}

      <div className="board-footer mt-1 flex items-center justify-between gap-2">
        <PriorityQuickPicker
          priority={item.priority}
          onSelect={(priority) => void onChangePriority(item, priority)}
        />
        <AssigneeQuickPicker
          className="w-auto -mr-1.5 ml-0"
          assignee={item.assignee}
          members={members}
          actorMap={actorMap}
          onSelect={(id) => void onChangeAssignee(item, id)}
        />
      </div>
    </div>
  );
}

/** 可拖拽排序的单张看板卡片 */
function SortableKanbanCard({
  item,
  selected,
  editing,
  isCueColumn,
  onSelect,
  onQuickDone,
}: {
  item: ItemWithRelations;
  selected: boolean;
  editing: CardEditing;
  isCueColumn: boolean;
  onSelect: () => void;
  onQuickDone: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    data: { status: item.status, item },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.32 : 1,
    cursor: isDragging ? 'grabbing' : 'pointer',
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      onPointerDown={(event) => {
        // 快捷操作和菜单不触发拖拽，卡片其余区域仍可拖动。
        if (event.target instanceof Element && event.target.closest('button, [role="menu"]')) return;
        listeners?.onPointerDown?.(event);
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget) listeners?.onKeyDown?.(event);
      }}
    >
      <KanbanCardSurface
        item={item}
        selected={selected}
        editing={editing}
        isCueColumn={isCueColumn}
        onClick={onSelect}
        onQuickDone={isCueColumn ? onQuickDone : undefined}
      />
    </div>
  );
}

/** 暖灰色列容器，拖拽悬停时突出接收区 */
function KanbanColumn({
  column,
  items,
  selectedSeq,
  editing,
  onSelectItem,
  onQuickDone,
  onQuickCreate,
}: {
  column: BoardColumn;
  items: ItemWithRelations[];
  selectedSeq: number | null;
  editing: CardEditing;
  onSelectItem: (item: ItemWithRelations) => void;
  onQuickDone: (item: ItemWithRelations) => void;
  onQuickCreate: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `${COLUMN_PREFIX}${column}`,
    data: { status: column },
  });

  const isCue = column === 'cue';
  const meta = STATUS_META[column];

  return (
    <div className="board-column group/col flex flex-col min-w-0 h-full rounded-lg bg-[var(--surface-shell)] p-2">
      {/* 极轻列头：精致状态图标 + 名称 + 极淡数字 + 常驻 + 快捷新建按钮 */}
      <div className="board-heading flex items-center justify-between px-1.5 pb-1.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <StatusIcon status={column} />
          <span
            title={meta.groupLabel}
            style={{ color: column === 'todo' ? 'var(--text-secondary)' : meta.color }}
            className="text-[13px] font-medium"
          >
            {meta.cnLabel}
          </span>
          <span className="font-seq text-xs select-none text-[var(--text-muted)]">
            {items.length}<span className="sr-only"> 项</span>
          </span>
        </div>

        <Button
          variant="ghost"
          size="xs"
          onClick={onQuickCreate}
          title={`在 ${meta.groupLabel} 中快速新建`}
          aria-label={`在 ${meta.groupLabel} 中快速新建`}
          className="px-1.5 text-xs h-7 text-[var(--text-muted)]"
        >
          <AddIcon size={15} />
        </Button>
      </div>

      {/* 通透列体：空列极净留白，仅在拖拽悬停 isOver 时呈现柔和接收区 */}
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={cn(
            'flex-1 rounded-lg px-1.5 pb-1 -mx-1.5 space-y-2 transition-all duration-150 min-h-[92px] lg:min-h-[180px] border',
            isOver
              ? isCue
                ? 'bg-[var(--cue-bg)] border-dashed border-[var(--cue-border)]'
                : 'bg-[var(--bg-subtle)]/80 border-dashed border-[var(--ring-border)]'
              : 'bg-transparent border-transparent',
          )}
        >
          {items.length === 0 && (
            <p className="py-6 text-xs text-center text-[var(--text-muted)]">
              {isOver ? '松开更改状态' : '暂无任务'}
            </p>
          )}
          {items.map((item) => (
            <SortableKanbanCard
              key={item.id}
              item={item}
              selected={selectedSeq === item.seq}
              editing={editing}
              isCueColumn={isCue}
              onSelect={() => onSelectItem(item)}
              onQuickDone={() => onQuickDone(item)}
            />
          ))}
        </div>
      </SortableContext>
    </div>
  );
}

/** 4 列 Nano 看板（Todo / Doing / Cue / Done），支持 @dnd-kit 跨列平滑拖拽 */
export function KanbanBoardView({
  items,
  isFiltered,
  selectedSeq,
  onSelectItem,
  onMoveStatus,
  onResetFilters,
  onCreateTask,
  onQuickCreateInColumn,
  ...editing
}: KanbanBoardViewProps) {
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const grouped = useMemo(() => {
    const map: Record<BoardColumn, ItemWithRelations[]> = {
      todo: [],
      doing: [],
      cue: [],
      done: [],
    };
    for (const item of items) {
      if (item.status === 'canceled') continue;
      map[item.status].push(item);
    }
    for (const col of BOARD_COLUMNS) {
      map[col].sort((a, b) => {
        if (col !== 'done') {
          const pw = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
          if (pw !== 0) return pw;
        }
        return b.updated_at.localeCompare(a.updated_at);
      });
    }
    return map;
  }, [items]);

  const openCard = (item: ItemWithRelations) =>
    onSelectItem(item, [...BOARD_COLUMNS.flatMap((col) => grouped[col]), ...canceledItems]);

  const itemById = useMemo(() => {
    const m = new Map<string, ItemWithRelations>();
    for (const it of items) m.set(it.id, it);
    return m;
  }, [items]);

  const activeItem = activeId ? (itemById.get(activeId) ?? null) : null;
  const canceledItems = items.filter((i) => i.status === 'canceled');

  // 空间 0 任务（或筛选无结果）时直接呈现统一极简空态，绝不出现 4 个虚线框
  if (items.length === 0) {
    return (
      <SpaceEmptyState
        isFiltered={isFiltered}
        members={editing.members}
        onResetFilters={onResetFilters}
        onCreateTask={onCreateTask}
      />
    );
  }

  const resolveColumnFromOverId = (overId: string): BoardColumn | null => {
    if (overId.startsWith(COLUMN_PREFIX)) {
      const col = overId.slice(COLUMN_PREFIX.length) as BoardColumn;
      return BOARD_COLUMNS.includes(col) ? col : null;
    }
    const overItem = itemById.get(overId);
    if (overItem && overItem.status !== 'canceled') {
      return overItem.status;
    }
    return null;
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;
    const dragged = itemById.get(String(active.id));
    if (!dragged) return;
    const targetCol = resolveColumnFromOverId(String(over.id));
    if (!targetCol || targetCol === dragged.status) return;
    void onMoveStatus(dragged, targetCol);
  };

  return (
    <div className="board-wrap flex flex-col pt-2 pb-6">
      <p className="sr-only">
        拖动卡片可更改状态，点击标题查看任务详情。
      </p>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="flex-1 board-grid grid gap-2 items-stretch">
          {BOARD_COLUMNS.map((col) => (
            <KanbanColumn
              key={col}
              column={col}
              items={grouped[col]}
              selectedSeq={selectedSeq}
              editing={editing}
              onSelectItem={openCard}
              onQuickDone={(item) => {
                void onMoveStatus(item, 'done');
              }}
              onQuickCreate={() => onQuickCreateInColumn(col)}
            />
          ))}
        </div>

        <DragOverlay dropAnimation={null}>
          {activeItem && (
            <div className="w-[280px] rotate-[0.8deg]">
              <KanbanCardSurface
                item={activeItem}
                selected={false}
                editing={editing}
                isCueColumn={activeItem.status === 'cue'}
                isDraggingOverlay
              />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {/* 开启显示已取消时在看板底部轻度展示 */}
      {canceledItems.length > 0 && (
        <div className="mt-6 pt-4 border-t border-[var(--border-subtle)]">
          <div className="text-xs font-medium mb-2.5 text-[var(--text-muted)]">
            已取消归档 ({canceledItems.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {canceledItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openCard(item)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] cursor-pointer line-through opacity-65 hover:opacity-100 transition-opacity bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
              >
                <span className="font-seq text-[11px]">{item.seq}</span>
                <span>
                  <MarkdownInline content={item.title} />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
