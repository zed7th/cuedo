import { useMemo, useState } from 'react';
import {
  BOARD_COLUMNS,
  formatSeq,
  PRIORITY_WEIGHT,
  type ActorSummary,
  type BoardColumn,
  type ItemStatus,
  type ItemWithRelations,
  type SpaceMember,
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
import { Calendar, Check, ExternalLink, Paperclip, Plus } from 'lucide-react';
import { formatDueDate, STATUS_META } from '../../lib/format.ts';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { PriorityBadge } from '../ui/PriorityBadge.tsx';
import { StatusIcon } from '../ui/StatusBadge.tsx';
import { SpaceEmptyState } from './SpaceEmptyState.tsx';

interface KanbanBoardViewProps {
  items: ItemWithRelations[];
  isFiltered: boolean;
  members: SpaceMember[];
  selectedSeq: number | null;
  actorMap: Map<string, ActorSummary>;
  onSelectItem: (item: ItemWithRelations) => void;
  onMoveStatus: (item: ItemWithRelations, status: ItemStatus) => Promise<void>;
  onResetFilters: () => void;
  onSelectExample: (text: string) => void;
  onQuickCreateInColumn: (column: BoardColumn) => void;
}

const COLUMN_PREFIX = 'col:';

interface CardProps {
  item: ItemWithRelations;
  selected: boolean;
  actorMap: Map<string, ActorSummary>;
  isCueColumn: boolean;
  isDraggingOverlay?: boolean;
  onClick?: () => void;
  onQuickDone?: () => void;
}

/**
 * Linear 级极简看板卡片
 * - 纯净表面 + 头发丝细边 + 极细腻阴影，hover 微提亮
 * - Cue 卡片以左侧 2px 暖琥珀 accent bar + 极柔和 1~2 行进展提示 + hover 显现柔和通过微按钮点题
 */
function KanbanCardSurface({
  item,
  selected,
  actorMap,
  isCueColumn,
  isDraggingOverlay = false,
  onClick,
  onQuickDone,
}: CardProps) {
  const due = formatDueDate(item.due_at);
  const attCount = item.attachments?.length ?? item.snapshot.attachment_ids.length;
  const linkCount = item.snapshot.links.length;
  const cueTarget =
    item.status === 'cue'
      ? (item.cue_to ?? item.creator ?? (item.cue_to_id ? actorMap.get(item.cue_to_id) : undefined))
      : null;

  return (
    <div
      onClick={onClick}
      className="group relative rounded-[10px] px-3.5 py-3 transition-all duration-150 select-none overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: selected
          ? '1px solid var(--border-strong)'
          : '1px solid var(--border-default)',
        boxShadow: isDraggingOverlay
          ? 'var(--shadow-md)'
          : selected
            ? 'var(--shadow-sm)'
            : 'var(--shadow-xs)',
      }}
      onMouseEnter={(e) => {
        if (!isDraggingOverlay && !selected) {
          e.currentTarget.style.borderColor = 'var(--border-strong)';
          e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
        }
      }}
      onMouseLeave={(e) => {
        if (!isDraggingOverlay && !selected) {
          e.currentTarget.style.borderColor = 'var(--border-default)';
          e.currentTarget.style.boxShadow = 'var(--shadow-xs)';
        }
      }}
    >
      {/* Cue 卡片左侧极细 2px 暖琥珀 accent bar */}
      {isCueColumn && (
        <span
          className="absolute left-0 top-2.5 bottom-2.5 w-[2px] rounded-full"
          style={{ backgroundColor: 'var(--cue-dot)' }}
        />
      )}

      {/* 标题行（Cue 卡片右上角 hover 显现柔和通过微按钮） */}
      <div className="flex items-start justify-between gap-2">
        <div
          className={`text-[13px] font-medium leading-[1.45] tracking-[-0.01em] line-clamp-2 flex-1 ${
            item.status === 'done' ? 'line-through opacity-50 font-normal' : ''
          }`}
          style={{ color: 'var(--text-primary)' }}
        >
          {item.title}
        </div>

        {isCueColumn && onQuickDone && (
          <button
            type="button"
            title="一键通过 Done"
            onClick={(e) => {
              e.stopPropagation();
              onQuickDone();
            }}
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-opacity cursor-pointer shrink-0"
            style={{
              backgroundColor: 'var(--done-bg)',
              color: 'var(--done-color)',
              border: '1px solid var(--done-border)',
            }}
          >
            <Check size={10} strokeWidth={2.75} />
            <span>通过</span>
          </button>
        )}
      </div>

      {/* Cue 卡片内嵌极柔和 1~2 行进展提示 */}
      {isCueColumn && (cueTarget || item.snapshot.progress) && (
        <div
          className="mt-2 rounded-md px-2 py-1.5 text-[11.5px] leading-[1.45]"
          style={{
            backgroundColor: 'var(--cue-bg)',
            color: 'var(--text-secondary)',
          }}
        >
          {cueTarget && (
            <span className="font-seq text-[10.5px] mr-1.5" style={{ color: 'var(--cue-color)' }}>
              @{cueTarget.handle}
            </span>
          )}
          {item.snapshot.progress && (
            <span className="line-clamp-2">{item.snapshot.progress}</span>
          )}
        </div>
      )}

      {/* 非 Cue 卡片若有最新进展，轻度展示一行 */}
      {!isCueColumn && item.snapshot.progress && (
        <p
          className="mt-1.5 text-[11.5px] line-clamp-1 leading-snug m-0"
          style={{ color: 'var(--text-muted)' }}
        >
          {item.snapshot.progress}
        </p>
      )}

      {/* 独立轻量标签行（保证每个标签完整可读，绝不被元数据压成 #a…） */}
      {item.tags.length > 0 && (
        <div className="flex items-center flex-wrap gap-1.5 mt-2.5">
          {item.tags.slice(0, 3).map((tag) => (
            <span
              key={tag}
              className="rounded px-1.5 py-[2px] text-[10.5px] leading-none shrink-0"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              #{tag}
            </span>
          ))}
          {item.tags.length > 3 && (
            <span
              title={item.tags.slice(3).map((t) => `#${t}`).join(' ')}
              className="font-seq rounded px-1.5 py-[2px] text-[10px] leading-none shrink-0"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              +{item.tags.length - 3}
            </span>
          )}
        </div>
      )}

      {/* 底部极简一行元数据：左 #seq + 优先级点，右 链接/附件 + 截止日期 + 负责人徽章 */}
      <div className="flex items-center justify-between gap-2 mt-2.5">
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className="font-seq text-[11px] select-none"
            style={{ color: 'var(--text-muted)' }}
          >
            {formatSeq(item.seq)}
          </span>
          <PriorityBadge priority={item.priority} dotOnly />
        </div>

        <div className="flex items-center gap-2 min-w-0">
          {linkCount > 0 && (
            <span
              title={`${linkCount} 个产出链接`}
              className="inline-flex items-center gap-0.5 font-seq text-[10.5px] shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              <ExternalLink size={10} />
              {linkCount}
            </span>
          )}
          {attCount > 0 && (
            <span
              title={`${attCount} 个附件`}
              className="inline-flex items-center gap-0.5 font-seq text-[10.5px] shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              <Paperclip size={10} />
              {attCount}
            </span>
          )}
          {due && item.status !== 'done' && (
            <span
              className="inline-flex items-center gap-0.5 text-[10.5px] shrink-0"
              style={{
                color: due.overdue
                  ? 'var(--urgent-color)'
                  : due.soon
                    ? 'var(--cue-color)'
                    : 'var(--text-muted)',
              }}
            >
              <Calendar size={10} />
              {due.text}
            </span>
          )}
          <ActorBadge actor={item.assignee} actorMap={actorMap} size="xs" />
        </div>
      </div>
    </div>
  );
}

/** 可拖拽排序的单张看板卡片 */
function SortableKanbanCard({
  item,
  selected,
  actorMap,
  isCueColumn,
  onSelect,
  onQuickDone,
}: {
  item: ItemWithRelations;
  selected: boolean;
  actorMap: Map<string, ActorSummary>;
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
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <KanbanCardSurface
        item={item}
        selected={selected}
        actorMap={actorMap}
        isCueColumn={isCueColumn}
        onClick={onSelect}
        onQuickDone={isCueColumn ? onQuickDone : undefined}
      />
    </div>
  );
}

/** Linear 级极轻通透单列容器（无厚重灰底盒、无静态虚线框，仅 isOver 拖拽悬停时亮起接收区） */
function KanbanColumn({
  column,
  items,
  selectedSeq,
  actorMap,
  onSelectItem,
  onQuickDone,
  onQuickCreate,
}: {
  column: BoardColumn;
  items: ItemWithRelations[];
  selectedSeq: number | null;
  actorMap: Map<string, ActorSummary>;
  onSelectItem: (item: ItemWithRelations) => void;
  onQuickDone: (item: ItemWithRelations) => void;
  onQuickCreate: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `${COLUMN_PREFIX}${column}`,
    data: { status: column },
  });

  const isCue = column === 'cue';
  const hasCueItems = isCue && items.length > 0;
  const meta = STATUS_META[column];

  return (
    <div className="group/col flex flex-col min-w-[260px] h-full">
      {/* 极轻列头：精致状态图标 + 名称 + 极淡数字 + hover 显现 + 快捷新建按钮 */}
      <div className="flex items-center justify-between px-1.5 pb-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <StatusIcon status={column} size={13} pulse={hasCueItems} />
          <span
            className="text-[12.5px] font-medium tracking-[-0.01em]"
            style={{ color: hasCueItems ? 'var(--cue-color)' : 'var(--text-primary)' }}
          >
            {meta.label}
          </span>
          <span
            className="font-seq text-[11.5px] select-none"
            style={{ color: 'var(--text-muted)' }}
          >
            {items.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onQuickCreate}
          title={`在 ${meta.label} 中快速新建`}
          aria-label={`在 ${meta.label} 中快速新建`}
          className="cuedo-icon-btn w-6 h-6 opacity-0 group-hover/col:opacity-100 focus:opacity-100 transition-opacity"
        >
          <Plus size={13.5} />
        </button>
      </div>

      {/* 通透列体：空列极净留白，仅在拖拽悬停 isOver 时呈现柔和接收区 */}
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className="flex-1 rounded-xl p-1.5 -mx-1.5 space-y-2.5 transition-all duration-150 min-h-[260px]"
          style={{
            backgroundColor: isOver
              ? isCue
                ? 'var(--cue-bg)'
                : 'var(--bg-subtle)'
              : 'transparent',
            border: isOver
              ? `1px dashed ${isCue ? 'var(--cue-border)' : 'var(--border-strong)'}`
              : '1px solid transparent',
          }}
        >
          {items.map((item) => (
            <SortableKanbanCard
              key={item.id}
              item={item}
              selected={selectedSeq === item.seq}
              actorMap={actorMap}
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
  members,
  selectedSeq,
  actorMap,
  onSelectItem,
  onMoveStatus,
  onResetFilters,
  onSelectExample,
  onQuickCreateInColumn,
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
        members={members}
        onResetFilters={onResetFilters}
        onSelectExample={onSelectExample}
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
    <div className="min-h-full flex flex-col pb-36">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch">
          {BOARD_COLUMNS.map((col) => (
            <KanbanColumn
              key={col}
              column={col}
              items={grouped[col]}
              selectedSeq={selectedSeq}
              actorMap={actorMap}
              onSelectItem={onSelectItem}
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
                actorMap={actorMap}
                isCueColumn={activeItem.status === 'cue'}
                isDraggingOverlay
              />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {/* 开启显示已取消时在看板底部轻度展示 */}
      {canceledItems.length > 0 && (
        <div
          className="mt-6 pt-4"
          style={{ borderTop: '1px solid var(--border-subtle)' }}
        >
          <div className="text-[11.5px] font-medium mb-2.5" style={{ color: 'var(--text-muted)' }}>
            已取消归档 ({canceledItems.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {canceledItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] cursor-pointer line-through opacity-65 hover:opacity-100 transition-opacity"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span className="font-seq text-[11px]">{formatSeq(item.seq)}</span>
                <span>{item.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
