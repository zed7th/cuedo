import { useState } from 'react';
import {
  formatSeq,
  PRIORITY_WEIGHT,
  type ActorSummary,
  type ItemStatus,
  type ItemWithRelations,
  type SpaceMember,
} from '@cuedo/shared';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Paperclip,
} from 'lucide-react';
import { formatDueDate } from '../../lib/format.ts';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { PriorityBadge } from '../ui/PriorityBadge.tsx';
import { StatusIcon, StatusQuickPicker } from '../ui/StatusBadge.tsx';
import { SpaceEmptyState } from './SpaceEmptyState.tsx';

interface TodoListViewProps {
  items: ItemWithRelations[];
  loading: boolean;
  isFiltered: boolean;
  members: SpaceMember[];
  selectedSeq: number | null;
  actorMap: Map<string, ActorSummary>;
  onSelectItem: (item: ItemWithRelations) => void;
  onChangeStatus: (item: ItemWithRelations, status: ItemStatus) => Promise<void>;
  onResetFilters: () => void;
  onSelectExample: (text: string) => void;
}

function sortItems(list: ItemWithRelations[]): ItemWithRelations[] {
  return [...list].sort((a, b) => {
    const pw = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
    if (pw !== 0) return pw;
    return b.updated_at.localeCompare(a.updated_at);
  });
}

/**
 * Things 3 / Linear My Issues 级极简 Todo 列表视图
 * - 宽屏优雅居中（max-w-[820px] mx-auto），无笨重外框盒子
 * - Cue 任务仅以左侧 2px 暖琥珀微线与柔和内联进展点题，克制高级
 */
export function TodoListView({
  items,
  loading,
  isFiltered,
  members,
  selectedSeq,
  actorMap,
  onSelectItem,
  onChangeStatus,
  onResetFilters,
  onSelectExample,
}: TodoListViewProps) {
  const [doneCollapsed, setDoneCollapsed] = useState(false);
  const [canceledCollapsed, setCanceledCollapsed] = useState(true);

  const cueItems = sortItems(items.filter((i) => i.status === 'cue'));
  const doingItems = sortItems(items.filter((i) => i.status === 'doing'));
  const todoItems = sortItems(items.filter((i) => i.status === 'todo'));
  const doneItems = [...items.filter((i) => i.status === 'done')].sort((a, b) =>
    b.updated_at.localeCompare(a.updated_at),
  );
  const canceledItems = items.filter((i) => i.status === 'canceled');

  if (!loading && items.length === 0) {
    return (
      <SpaceEmptyState
        isFiltered={isFiltered}
        members={members}
        onResetFilters={onResetFilters}
        onSelectExample={onSelectExample}
      />
    );
  }

  const renderRow = (item: ItemWithRelations, highlightCue = false) => {
    const isSelected = selectedSeq === item.seq;
    const isDone = item.status === 'done';
    const isCanceled = item.status === 'canceled';
    const due = formatDueDate(item.due_at);
    const attCount = item.attachments?.length ?? item.snapshot.attachment_ids.length;
    const linkCount = item.snapshot.links.length;
    const cueTarget =
      item.status === 'cue'
        ? (item.cue_to ?? item.creator ?? (item.cue_to_id ? actorMap.get(item.cue_to_id) : undefined))
        : null;

    return (
      <div
        key={item.id}
        onClick={() => onSelectItem(item)}
        className="group relative flex items-start sm:items-center gap-2.5 px-3 py-2.5 rounded-lg transition-colors cursor-pointer"
        style={{
          backgroundColor: isSelected ? 'var(--bg-active)' : 'transparent',
        }}
        onMouseEnter={(e) => {
          if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
        }}
        onMouseLeave={(e) => {
          if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
        }}
      >
        {/* Cue 行左侧极细 2px 暖琥珀信号条 */}
        {highlightCue && (
          <span
            className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full"
            style={{ backgroundColor: 'var(--cue-dot)' }}
          />
        )}

        {/* Things 3 风格精致圆角勾选控件 */}
        <button
          type="button"
          title={isDone ? '重新打开为 Todo' : '一键勾选完成 Done'}
          onClick={(e) => {
            e.stopPropagation();
            void onChangeStatus(item, isDone ? 'todo' : 'done');
          }}
          className="mt-[2px] sm:mt-0 w-[15px] h-[15px] rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer"
          style={{
            backgroundColor: isDone ? 'var(--done-color)' : 'transparent',
            border: isDone ? '1.5px solid var(--done-color)' : '1.5px solid var(--border-strong)',
            color: '#ffffff',
          }}
        >
          {isDone && <Check size={9.5} strokeWidth={3.2} />}
        </button>

        {/* 状态小圆点快切 */}
        <div className="shrink-0">
          <StatusQuickPicker
            status={item.status}
            size={13.5}
            onSelect={(next) => {
              void onChangeStatus(item, next);
            }}
          />
        </div>

        {/* 等宽任务短号 */}
        <span
          className="font-seq text-[11.5px] shrink-0 w-9 text-right select-none"
          style={{ color: 'var(--text-muted)' }}
        >
          {formatSeq(item.seq)}
        </span>

        {/* 标题 + 内联轻进展 */}
        <div className="min-w-0 flex-1 pl-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            {item.parent_seq && (
              <span
                title={`父任务 ${formatSeq(item.parent_seq)}`}
                className="font-seq text-[10.5px] px-1 py-[1px] rounded shrink-0"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                ↳ {formatSeq(item.parent_seq)}
              </span>
            )}
            <span
              className={`text-[13.5px] leading-[1.45] tracking-[-0.01em] ${
                isDone || isCanceled ? 'line-through opacity-50 font-normal' : 'font-medium'
              }`}
              style={{ color: 'var(--text-primary)' }}
            >
              {item.title}
            </span>
            <PriorityBadge priority={item.priority} compact />
            {item.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded px-1.5 py-[2px] text-[11px] leading-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                #{tag}
              </span>
            ))}
          </div>

          {/* Cue 行或 Doing 行若有最新进展，以极柔和内联提示呈现 */}
          {(highlightCue || item.status === 'doing') && item.snapshot.progress && (
            <div
              className="mt-1 text-[12px] truncate flex items-center gap-1.5"
              style={{ color: highlightCue ? 'var(--text-secondary)' : 'var(--text-muted)' }}
            >
              {highlightCue && cueTarget && (
                <span className="font-seq text-[11px] shrink-0" style={{ color: 'var(--cue-color)' }}>
                  @{cueTarget.handle}
                </span>
              )}
              <span className="truncate">{item.snapshot.progress}</span>
            </div>
          )}
        </div>

        {/* 右侧极简元信息区 */}
        <div className="flex items-center gap-2.5 shrink-0">
          {linkCount > 0 && (
            <span
              title={`${linkCount} 个产出链接`}
              className="hidden sm:inline-flex items-center gap-0.5 text-[11px] font-seq"
              style={{ color: 'var(--text-muted)' }}
            >
              <ExternalLink size={11} />
              {linkCount}
            </span>
          )}

          {attCount > 0 && (
            <span
              title={`${attCount} 个附件`}
              className="hidden sm:inline-flex items-center gap-0.5 text-[11px] font-seq"
              style={{ color: 'var(--text-muted)' }}
            >
              <Paperclip size={11} />
              {attCount}
            </span>
          )}

          {due && !isDone && !isCanceled && (
            <span
              className="hidden md:inline-flex items-center gap-1 text-[11.5px] shrink-0"
              style={{
                color: due.overdue
                  ? 'var(--urgent-color)'
                  : due.soon
                    ? 'var(--cue-color)'
                    : 'var(--text-muted)',
              }}
            >
              <Calendar size={11} />
              {due.text}
            </span>
          )}

          <div className="hidden sm:flex items-center">
            <ActorBadge actor={item.assignee} actorMap={actorMap} size="xs" />
          </div>

          {highlightCue && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onChangeStatus(item, 'done');
              }}
              className="opacity-80 group-hover:opacity-100 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-all cursor-pointer shrink-0"
              style={{
                backgroundColor: 'var(--done-bg)',
                color: 'var(--done-color)',
                border: '1px solid var(--done-border)',
              }}
            >
              <Check size={11} strokeWidth={2.6} />
              <span>通过</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-[820px] mx-auto space-y-7 pt-1 pb-36">
      {/* 1. Cue 待接球分组（克制琥珀微光点，无浊黄底块） */}
      {cueItems.length > 0 && (
        <section>
          <div className="flex items-center gap-2 px-3 pb-2">
            <StatusIcon status="cue" size={13} />
            <h2
              className="text-[12px] font-medium tracking-[-0.01em]"
              style={{ color: 'var(--cue-color)' }}
            >
              Cue 待接球
            </h2>
            <span className="font-seq text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {cueItems.length}
            </span>
          </div>
          <div
            className="space-y-0.5 rounded-xl p-1"
            style={{
              backgroundColor: 'var(--cue-bg)',
              border: '1px solid var(--cue-border)',
            }}
          >
            {cueItems.map((item) => renderRow(item, true))}
          </div>
        </section>
      )}

      {/* 2. 进行中 Doing */}
      {doingItems.length > 0 && (
        <section>
          <div className="flex items-center gap-2 px-3 pb-1.5">
            <StatusIcon status="doing" size={13} pulse={false} />
            <h2
              className="text-[12px] font-medium tracking-[-0.01em]"
              style={{ color: 'var(--text-secondary)' }}
            >
              进行中
            </h2>
            <span className="font-seq text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {doingItems.length}
            </span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {doingItems.map((item) => (
              <div key={item.id} style={{ borderColor: 'var(--border-subtle)' }}>
                {renderRow(item, false)}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. 待办 Todo */}
      {todoItems.length > 0 && (
        <section>
          <div className="flex items-center gap-2 px-3 pb-1.5">
            <StatusIcon status="todo" size={13} pulse={false} />
            <h2
              className="text-[12px] font-medium tracking-[-0.01em]"
              style={{ color: 'var(--text-secondary)' }}
            >
              待办
            </h2>
            <span className="font-seq text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {todoItems.length}
            </span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {todoItems.map((item) => (
              <div key={item.id} style={{ borderColor: 'var(--border-subtle)' }}>
                {renderRow(item, false)}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4. 已完成 Done（可轻盈折叠） */}
      {doneItems.length > 0 && (
        <section>
          <button
            type="button"
            onClick={() => setDoneCollapsed((v) => !v)}
            className="flex items-center gap-1.5 px-3 pb-1.5 text-[12px] font-medium transition-colors cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            {doneCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            <StatusIcon status="done" size={12.5} pulse={false} />
            <span>已完成</span>
            <span className="font-seq text-[11.5px] ml-0.5">{doneItems.length}</span>
          </button>
          {!doneCollapsed && (
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {doneItems.map((item) => (
                <div key={item.id} style={{ borderColor: 'var(--border-subtle)' }}>
                  {renderRow(item, false)}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 5. 已取消 Canceled（仅当开启筛选时呈现） */}
      {canceledItems.length > 0 && (
        <section>
          <button
            type="button"
            onClick={() => setCanceledCollapsed((v) => !v)}
            className="flex items-center gap-1.5 px-3 pb-1.5 text-[12px] font-medium transition-colors cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            {canceledCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            <span>已取消归档</span>
            <span className="font-seq text-[11.5px] ml-0.5">{canceledItems.length}</span>
          </button>
          {!canceledCollapsed && (
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {canceledItems.map((item) => (
                <div key={item.id} style={{ borderColor: 'var(--border-subtle)' }}>
                  {renderRow(item, false)}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
