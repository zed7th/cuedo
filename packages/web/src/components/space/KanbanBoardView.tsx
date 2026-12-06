import { useMemo, useState } from 'react';
import {
  BOARD_COLUMNS,
  formatSeq,
  PRIORITY_WEIGHT,
  type ActorSummary,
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
import { Calendar, Check, ExternalLink, Paperclip, Zap } from 'lucide-react';
import { formatDueDate, STATUS_META } from '../../lib/format.ts';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { PriorityBadge } from '../ui/PriorityBadge.tsx';
import { StatusIcon } from '../ui/StatusBadge.tsx';

interface KanbanBoardViewProps {
  items: ItemWithRelations[];
  selectedSeq: number | null;
  actorMap: Map<string, ActorSummary>;
  onSelectItem: (item: ItemWithRelations) => void;
  onMoveStatus: (item: ItemWithRelations, status: ItemStatus) => Promise<void>;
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

/** 看板卡片内容（可复用于列内卡片与 DragOverlay 跟手浮卡） */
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
      className="group rounded-xl p-3 transition-all select-none"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: selected
          ? '1px solid var(--text-secondary)'
          : isCueColumn
            ? '1px solid var(--cue-border)'
            : '1px solid var(--border-default)',
        boxShadow: isDraggingOverlay ? 'var(--shadow-md)' : 'var(--shadow-xs)',
      }}
    >
      {/* 顶行：短号 + 优先级 + Cue 一键通过 */}
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-seq text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            {formatSeq(item.seq)}
          </span>
          <PriorityBadge priority={item.priority} compact />
        </div>

        {isCueColumn && onQuickDone && (
          <button
            type="button"
            title="一键通过 Done"
            onClick={(e) => {
              e.stopPropagation();
              onQuickDone();
            }}
            className="opacity-85 group-hover:opacity-100 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium cursor-pointer"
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

      {/* 标题 */}
      <div
        className={`text-[13px] font-medium leading-snug line-clamp-2 ${item.status === 'done' ? 'line-through opacity-65' : ''}`}
        style={{ color: 'var(--text-primary)' }}
      >
        {item.title}
      </div>

      {/* Cue 列醒目展示呼叫对象与最新一句话进展 */}
      {isCueColumn && (cueTarget || item.snapshot.progress) && (
        <div
          className="mt-2 rounded-lg px-2.5 py-1.5 text-[11.5px] leading-relaxed"
          style={{
            backgroundColor: 'var(--cue-bg)',
            border: '1px solid var(--cue-border)',
            color: 'var(--text-primary)',
          }}
        >
          {cueTarget && (
            <div className="font-medium text-[11px] mb-0.5" style={{ color: 'var(--cue-color)' }}>
              Cue → @{cueTarget.handle}
            </div>
          )}
          {item.snapshot.progress && (
            <p className="line-clamp-2 m-0" style={{ color: 'var(--text-secondary)' }}>
              {item.snapshot.progress}
            </p>
          )}
        </div>
      )}

      {/* 非 Cue 列若有最新进展，轻度展示一行 */}
      {!isCueColumn && item.snapshot.progress && (
        <p
          className="mt-1.5 text-[11.5px] line-clamp-2 leading-snug"
          style={{ color: 'var(--text-muted)' }}
        >
          {item.snapshot.progress}
        </p>
      )}

      {/* 标签 */}
      {item.tags.length > 0 && (
        <div className="flex items-center flex-wrap gap-1 mt-2">
          {item.tags.slice(0, 3).map((tag) => (
            <span
              key={tag}
              className="rounded px-1.5 py-0.5 text-[10px] leading-none"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* 底行：负责人双徽章 + 产出/附件/截止 */}
      <div className="flex items-center justify-between gap-2 mt-2.5 pt-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
        <div className="min-w-0">
          <ActorBadge actor={item.assignee} actorMap={actorMap} size="xs" placeholder="未指派" />
        </div>
        <div className="flex items-center gap-2 shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {linkCount > 0 && (
            <span className="inline-flex items-center gap-0.5 font-seq">
              <ExternalLink size={10} />
              {linkCount}
            </span>
          )}
          {attCount > 0 && (
            <span className="inline-flex items-center gap-0.5 font-seq">
              <Paperclip size={10} />
              {attCount}
            </span>
          )}
          {due && item.status !== 'done' && (
            <span
              className="inline-flex items-center gap-0.5"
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
    opacity: isDragging ? 0.35 : 1,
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

/** 单列 Droppable 容器 */
function KanbanColumn({
  column,
  items,
  selectedSeq,
  actorMap,
  onSelectItem,
  onQuickDone,
}: {
  column: BoardColumn;
  items: ItemWithRelations[];
  selectedSeq: number | null;
  actorMap: Map<string, ActorSummary>;
  onSelectItem: (item: ItemWithRelations) => void;
  onQuickDone: (item: ItemWithRelations) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `${COLUMN_PREFIX}${column}`,
    data: { status: column },
  });

  const isCue = column === 'cue';
  const meta = STATUS_META[column];

  return (
    <div
      ref={setNodeRef}
      className="flex flex-col rounded-xl min-w-[264px] w-full h-fit max-h-full transition-colors overflow-hidden"
      style={{
        backgroundColor: isOver
          ? isCue
            ? 'var(--cue-bg-strong)'
            : 'var(--bg-hover)'
          : isCue
            ? 'var(--cue-bg)'
            : 'var(--bg-subtle)',
        border: isOver
          ? `1px solid ${isCue ? 'var(--cue-dot)' : 'var(--border-strong)'}`
          : isCue
            ? '1px solid var(--cue-border)'
            : '1px solid var(--border-subtle)',
      }}
    >
      {/* Cue 列顶部醒目琥珀金细信号条 */}
      {isCue && (
        <div
          className="h-[2.5px] w-full shrink-0"
          style={{ backgroundColor: 'var(--cue-dot)' }}
        />
      )}

      {/* 列头 */}
      <div className="flex items-center justify-between px-3 py-2.5 shrink-0">
        <div className="flex items-center gap-2">
          {isCue ? (
            <Zap size={13} style={{ color: 'var(--cue-dot)', fill: 'var(--cue-dot)' }} />
          ) : (
            <StatusIcon status={column} size={13} pulse={false} />
          )}
          <span
            className="text-xs font-semibold tracking-wide"
            style={{ color: isCue ? 'var(--cue-color)' : 'var(--text-primary)' }}
          >
            {meta.label}
          </span>
        </div>
        <span
          className="font-seq text-[11px] font-medium px-1.5 py-0.5 rounded-full"
          style={{
            backgroundColor: isCue ? 'var(--bg-surface)' : 'var(--bg-surface)',
            color: isCue ? 'var(--cue-color)' : 'var(--text-muted)',
            border: `1px solid ${isCue ? 'var(--cue-border)' : 'var(--border-subtle)'}`,
          }}
        >
          {items.length}
        </span>
      </div>

      {/* 卡片列表 */}
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className="px-2.5 pb-3 space-y-2 min-h-[140px]">
          {items.length === 0 ? (
            <div
              className="rounded-lg py-7 px-3 text-center text-[11px]"
              style={{
                color: 'var(--text-muted)',
                border: '1px dashed var(--border-default)',
              }}
            >
              拖拽任务到此列
            </div>
          ) : (
            items.map((item) => (
              <SortableKanbanCard
                key={item.id}
                item={item}
                selected={selectedSeq === item.seq}
                actorMap={actorMap}
                isCueColumn={isCue}
                onSelect={() => onSelectItem(item)}
                onQuickDone={() => onQuickDone(item)}
              />
            ))
          )}
        </div>
      </SortableContext>
    </div>
  );
}

/** 4 列 Nano 看板（Todo / Doing / Cue / Done），支持 @dnd-kit 跨列平滑拖拽 */
export function KanbanBoardView({
  items,
  selectedSeq,
  actorMap,
  onSelectItem,
  onMoveStatus,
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
    <div className="pb-40">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-start">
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
            />
          ))}
        </div>

        <DragOverlay dropAnimation={null}>
          {activeItem && (
            <div className="w-[280px] rotate-[1deg]">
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
          className="mt-5 rounded-xl px-4 py-3"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div className="text-xs font-medium mb-2" style={{ color: 'var(--text-muted)' }}>
            已取消归档 ({canceledItems.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {canceledItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs cursor-pointer line-through opacity-75"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span className="font-seq">{formatSeq(item.seq)}</span>
                <span>{item.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
