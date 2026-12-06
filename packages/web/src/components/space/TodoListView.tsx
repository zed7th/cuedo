import { useState } from 'react';
import {
  formatSeq,
  PRIORITY_WEIGHT,
  type ActorSummary,
  type ItemStatus,
  type ItemWithRelations,
} from '@cuedo/shared';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Paperclip,
  Sparkles,
  Zap,
} from 'lucide-react';
import { formatDueDate } from '../../lib/format.ts';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { PriorityBadge } from '../ui/PriorityBadge.tsx';
import { StatusQuickPicker } from '../ui/StatusBadge.tsx';

interface TodoListViewProps {
  items: ItemWithRelations[];
  loading: boolean;
  selectedSeq: number | null;
  actorMap: Map<string, ActorSummary>;
  onSelectItem: (item: ItemWithRelations) => void;
  onChangeStatus: (item: ItemWithRelations, status: ItemStatus) => Promise<void>;
}

function sortItems(list: ItemWithRelations[]): ItemWithRelations[] {
  return [...list].sort((a, b) => {
    const pw = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
    if (pw !== 0) return pw;
    return b.updated_at.localeCompare(a.updated_at);
  });
}

/** 极简高效 Todo List 视图（顶部聚合 Cue 聚焦块，行内支持一键勾选与状态快切） */
export function TodoListView({
  items,
  loading,
  selectedSeq,
  actorMap,
  onSelectItem,
  onChangeStatus,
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
      <div className="max-w-3xl mx-auto pt-16 px-4 text-center">
        <div
          className="mx-auto w-11 h-11 rounded-xl flex items-center justify-center mb-3.5"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-default)',
            color: 'var(--text-muted)',
          }}
        >
          <Sparkles size={18} />
        </div>
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          这个空间还很安静
        </h3>
        <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          按 <kbd className="font-seq px-1.5 py-0.5 rounded border text-[11px]" style={{ borderColor: 'var(--border-default)' }}>⌘K</kbd> 或直接点击底部万能输入框，用一句话建单或 <span className="font-seq">Cmd+V</span> 粘贴截图即可开始。
        </p>
      </div>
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
        className="group flex items-start sm:items-center gap-2.5 px-3.5 py-2.5 transition-colors cursor-pointer"
        style={{
          backgroundColor: isSelected
            ? 'var(--bg-active)'
            : highlightCue
              ? 'transparent'
              : 'transparent',
          borderBottom: '1px solid var(--border-subtle)',
        }}
        onMouseEnter={(e) => {
          if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
        }}
        onMouseLeave={(e) => {
          if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
        }}
      >
        {/* 一键勾选完成 */}
        <button
          type="button"
          title={isDone ? '重新打开为 Todo' : '一键勾选完成 Done'}
          onClick={(e) => {
            e.stopPropagation();
            void onChangeStatus(item, isDone ? 'todo' : 'done');
          }}
          className="mt-0.5 sm:mt-0 w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          style={{
            backgroundColor: isDone ? 'var(--done-color)' : 'transparent',
            border: `1.5px solid ${isDone ? 'var(--done-color)' : 'var(--border-strong)'}`,
            color: '#ffffff',
          }}
        >
          {isDone && <Check size={11} strokeWidth={3} />}
        </button>

        {/* 状态小圆点快切 */}
        <div className="shrink-0">
          <StatusQuickPicker
            status={item.status}
            size={14}
            onSelect={(next) => {
              void onChangeStatus(item, next);
            }}
          />
        </div>

        {/* 任务短号 */}
        <span
          className="font-seq text-xs shrink-0 w-10 text-right pr-0.5 select-none"
          style={{ color: 'var(--text-muted)' }}
        >
          {formatSeq(item.seq)}
        </span>

        {/* 标题 + 进展摘要 */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            {item.parent_seq && (
              <span
                title={`父任务 ${formatSeq(item.parent_seq)}`}
                className="font-seq text-[10px] px-1 py-0.5 rounded shrink-0"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                ↳ {formatSeq(item.parent_seq)}
              </span>
            )}
            <span
              className={`text-[13.5px] leading-snug ${isDone || isCanceled ? 'line-through opacity-60' : 'font-medium'}`}
              style={{ color: 'var(--text-primary)' }}
            >
              {item.title}
            </span>
            <PriorityBadge priority={item.priority} compact />
            {item.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded px-1.5 py-0.5 text-[11px] leading-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                #{tag}
              </span>
            ))}
          </div>

          {/* Cue 行或有最新 progress 时展现一句紧凑说明 */}
          {(highlightCue || item.status === 'doing') && item.snapshot.progress && (
            <div
              className="mt-1 text-xs truncate flex items-center gap-1.5"
              style={{ color: highlightCue ? 'var(--cue-color)' : 'var(--text-secondary)' }}
            >
              {highlightCue && cueTarget && (
                <span className="font-medium shrink-0">@{cueTarget.handle}:</span>
              )}
              <span className="truncate">{item.snapshot.progress}</span>
            </div>
          )}
        </div>

        {/* 右侧元信息：附件/产出、截止日期、负责人双徽章、Cue 快捷通过 */}
        <div className="flex items-center gap-2.5 shrink-0">
          {linkCount > 0 && (
            <span
              title={`${linkCount} 个产出链接`}
              className="hidden sm:inline-flex items-center gap-1 text-[11px] font-seq"
              style={{ color: 'var(--text-muted)' }}
            >
              <ExternalLink size={11} />
              {linkCount}
            </span>
          )}

          {attCount > 0 && (
            <span
              title={`${attCount} 个附件`}
              className="hidden sm:inline-flex items-center gap-1 text-[11px] font-seq"
              style={{ color: 'var(--text-muted)' }}
            >
              <Paperclip size={11} />
              {attCount}
            </span>
          )}

          {due && !isDone && !isCanceled && (
            <span
              className="hidden md:inline-flex items-center gap-1 text-[11px] shrink-0"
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
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer shrink-0"
              style={{
                backgroundColor: 'var(--done-bg)',
                color: 'var(--done-color)',
                border: '1px solid var(--done-border)',
              }}
            >
              <Check size={11} strokeWidth={2.5} />
              <span>通过</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  const activeRows = [...doingItems, ...todoItems];

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-40">
      {/* 1. 顶部突出聚合 Cue 聚焦块 */}
      {cueItems.length > 0 && (
        <section
          className="rounded-xl overflow-hidden"
          style={{
            backgroundColor: 'var(--cue-bg)',
            border: '1px solid var(--cue-border)',
          }}
        >
          <div
            className="flex items-center justify-between px-4 py-2.5"
            style={{ borderBottom: '1px solid var(--cue-border)' }}
          >
            <div className="flex items-center gap-2">
              <Zap
                size={13}
                style={{ color: 'var(--cue-dot)', fill: 'var(--cue-dot)' }}
              />
              <span className="text-xs font-semibold" style={{ color: 'var(--cue-color)' }}>
                Cue 待接球 ({cueItems.length})
              </span>
              <span className="text-[11px] hidden sm:inline" style={{ color: 'var(--text-secondary)' }}>
                需要过目、验收或拍板的事项
              </span>
            </div>
          </div>

          <div style={{ backgroundColor: 'var(--bg-surface)' }}>
            {cueItems.map((item) => renderRow(item, true))}
          </div>
        </section>
      )}

      {/* 2. 活跃任务列表（Doing + Todo） */}
      {activeRows.length > 0 && (
        <section
          className="rounded-xl overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-xs)',
          }}
        >
          <div
            className="flex items-center justify-between px-4 py-2 text-xs"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderBottom: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <span className="font-medium">
              进行中与待办 ({activeRows.length})
            </span>
            <span className="font-seq text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Doing {doingItems.length} · Todo {todoItems.length}
            </span>
          </div>
          <div>{activeRows.map((item) => renderRow(item, false))}</div>
        </section>
      )}

      {/* 3. 已完成 Done（可折叠） */}
      {doneItems.length > 0 && (
        <section
          className="rounded-xl overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => setDoneCollapsed((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-2 text-xs cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-muted)',
              borderBottom: doneCollapsed ? 'none' : '1px solid var(--border-subtle)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              {doneCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              已完成 Done ({doneItems.length})
            </span>
          </button>
          {!doneCollapsed && <div>{doneItems.map((item) => renderRow(item, false))}</div>}
        </section>
      )}

      {/* 4. 已取消 Canceled（仅当用户开启显示已取消且存在数据时呈现） */}
      {canceledItems.length > 0 && (
        <section
          className="rounded-xl overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => setCanceledCollapsed((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-2 text-xs cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-muted)',
              borderBottom: canceledCollapsed ? 'none' : '1px solid var(--border-subtle)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              {canceledCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              已取消归档 ({canceledItems.length})
            </span>
          </button>
          {!canceledCollapsed && <div>{canceledItems.map((item) => renderRow(item, false))}</div>}
        </section>
      )}
    </div>
  );
}
