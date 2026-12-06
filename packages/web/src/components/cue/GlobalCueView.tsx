import { useState } from 'react';
import { formatSeq, type ActorSummary, type ItemWithRelations } from '@cuedo/shared';
import {
  Check,
  CheckCircle2,
  CircleDot,
  ExternalLink,
  Menu,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import { formatDueDate, formatRelativeTime } from '../../lib/format.ts';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { PriorityBadge } from '../ui/PriorityBadge.tsx';

interface GlobalCueViewProps {
  cueItems: ItemWithRelations[];
  doingItems: ItemWithRelations[];
  loading: boolean;
  actorMap: Map<string, ActorSummary>;
  onOpenMobileSidebar: () => void;
  onRefresh: () => void;
  onOpenItem: (spaceIdOrSlug: string, seq: number) => void;
  onNavigateSpace: (slug: string) => void;
  onApproveDone: (item: ItemWithRelations) => Promise<void>;
  onReturnTodo: (item: ItemWithRelations) => Promise<void>;
}

/** 全局 ⚡ Cue 我的聚合工作台：跨 Space 收口待我验收的 Cue 与我正在推进的 Doing */
export function GlobalCueView({
  cueItems,
  doingItems,
  loading,
  actorMap,
  onOpenMobileSidebar,
  onRefresh,
  onOpenItem,
  onNavigateSpace,
  onApproveDone,
  onReturnTodo,
}: GlobalCueViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const runAction = async (itemId: string, fn: () => Promise<void>) => {
    setBusyId(itemId);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col h-full min-w-0">
      {/* 顶栏 */}
      <header
        className="flex items-center justify-between gap-3 px-4 md:px-7 h-13 shrink-0"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="md:hidden rounded-md p-1.5 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="打开导航栏"
          >
            <Menu size={17} />
          </button>
          <Zap
            size={16}
            className="shrink-0"
            style={{ color: 'var(--cue-dot)', fill: 'var(--cue-dot)' }}
          />
          <h1 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Cue 我的
          </h1>
          <span className="hidden sm:inline text-xs" style={{ color: 'var(--text-muted)' }}>
            跨所有 Space 聚合待我过目与进行中的事项
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span className="font-seq" style={{ color: cueItems.length > 0 ? 'var(--cue-color)' : undefined }}>
              {cueItems.length} 待验收
            </span>
            <span>·</span>
            <span className="font-seq">{doingItems.length} 推进中</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title="刷新"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-secondary)',
            }}
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </div>
      </header>

      {/* 主滚动工作区 */}
      <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
        <div className="max-w-4xl mx-auto space-y-8">
          {/* 上区：正在 Cue 我 */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full cue-dot-pulse"
                  style={{ backgroundColor: 'var(--cue-dot)' }}
                />
                <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  正在 Cue 我
                </h2>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  待过目 / 验收 / 拍板
                </span>
                <span
                  className="font-seq text-[11px] font-medium px-1.5 py-0.5 rounded-full"
                  style={{
                    backgroundColor: cueItems.length > 0 ? 'var(--cue-bg)' : 'var(--bg-subtle)',
                    color: cueItems.length > 0 ? 'var(--cue-color)' : 'var(--text-muted)',
                    border: `1px solid ${cueItems.length > 0 ? 'var(--cue-border)' : 'var(--border-subtle)'}`,
                  }}
                >
                  {cueItems.length}
                </span>
              </div>
            </div>

            {cueItems.length === 0 ? (
              <div
                className="rounded-xl px-6 py-9 text-center"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px dashed var(--border-default)',
                }}
              >
                <div
                  className="mx-auto w-9 h-9 rounded-full flex items-center justify-center mb-2.5"
                  style={{ backgroundColor: 'var(--done-bg)', color: 'var(--done-color)' }}
                >
                  <Sparkles size={16} />
                </div>
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  暂无等待你接球的 Cue 事项
                </p>
                <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                  当外部 Agent 或协作成员完成任务待验收、或遇阻需要你拍板时，会第一时间出现在这里。
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {cueItems.map((item) => {
                  const spaceKey = item.space_slug ?? item.space_id;
                  const due = formatDueDate(item.due_at);
                  const isBusy = busyId === item.id;
                  const attCount = item.attachments?.length ?? item.snapshot.attachment_ids.length;

                  return (
                    <div
                      key={item.id}
                      onClick={() => onOpenItem(spaceKey, item.seq)}
                      className="group relative rounded-xl p-4 transition-all cursor-pointer overflow-hidden"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--cue-border)',
                        boxShadow: 'var(--shadow-xs)',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.boxShadow = 'var(--shadow-xs)';
                      }}
                    >
                      {/* 左侧琥珀金信号细条 */}
                      <div
                        className="absolute left-0 top-0 bottom-0 w-[3px]"
                        style={{ backgroundColor: 'var(--cue-dot)' }}
                      />

                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pl-1">
                        <div className="min-w-0 flex-1 space-y-2">
                          {/* 元数据首行 */}
                          <div className="flex items-center flex-wrap gap-2">
                            {item.space_name && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (item.space_slug) onNavigateSpace(item.space_slug);
                                }}
                                className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  border: '1px solid var(--border-default)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {item.space_name}
                              </button>
                            )}
                            <span
                              className="font-seq text-xs font-medium"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {formatSeq(item.seq)}
                            </span>
                            <PriorityBadge priority={item.priority} compact />
                            {item.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="rounded px-1.5 py-0.5 text-[11px]"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>

                          {/* 任务标题 */}
                          <h3
                            className="text-[14px] font-semibold leading-snug"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {item.title}
                          </h3>

                          {/* 最新一句话进展 / Cue 说明 */}
                          {item.snapshot.progress && (
                            <div
                              className="rounded-lg px-3 py-2 text-xs leading-relaxed"
                              style={{
                                backgroundColor: 'var(--cue-bg)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--cue-border)',
                              }}
                            >
                              <span className="font-semibold mr-1.5" style={{ color: 'var(--cue-color)' }}>
                                Cue 说明:
                              </span>
                              <span>{item.snapshot.progress}</span>
                            </div>
                          )}

                          {/* 底部协作者与时间 */}
                          <div className="flex items-center flex-wrap gap-x-4 gap-y-1.5 pt-0.5 text-xs">
                            <ActorBadge
                              actor={item.assignee ?? item.creator}
                              actorMap={actorMap}
                              size="xs"
                            />
                            {item.snapshot.links.length > 0 && (
                              <span
                                className="inline-flex items-center gap-1 text-[11px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <ExternalLink size={11} />
                                {item.snapshot.links.length} 个产出
                              </span>
                            )}
                            {attCount > 0 && (
                              <span
                                className="inline-flex items-center gap-1 text-[11px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <Paperclip size={11} />
                                {attCount}
                              </span>
                            )}
                            {due && (
                              <span
                                className="text-[11px]"
                                style={{
                                  color: due.overdue
                                    ? 'var(--urgent-color)'
                                    : due.soon
                                      ? 'var(--cue-color)'
                                      : 'var(--text-muted)',
                                }}
                              >
                                {due.text}
                              </span>
                            )}
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              更新于 {formatRelativeTime(item.updated_at)}
                            </span>
                          </div>
                        </div>

                        {/* 一键决策操作按钮 */}
                        <div
                          className="flex sm:flex-col items-center sm:items-stretch gap-2 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => runAction(item.id, () => onApproveDone(item))}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-opacity cursor-pointer disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--done-bg)',
                              color: 'var(--done-color)',
                              border: '1px solid var(--done-border)',
                            }}
                          >
                            <Check size={13} strokeWidth={2.5} />
                            <span>通过 Done</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => runAction(item.id, () => onReturnTodo(item))}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-secondary)',
                              border: '1px solid var(--border-default)',
                            }}
                          >
                            <RotateCcw size={12} />
                            <span>退回 Todo</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 下区：我正在推进（Doing） */}
          <section>
            <div className="flex items-center gap-2 mb-3">
              <CircleDot size={14} style={{ color: 'var(--doing-color)' }} />
              <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                我正在推进
              </h2>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Doing
              </span>
              <span
                className="font-seq text-[11px] font-medium px-1.5 py-0.5 rounded-full"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-muted)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                {doingItems.length}
              </span>
            </div>

            {doingItems.length === 0 ? (
              <div
                className="rounded-xl px-5 py-6 text-center text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                目前没有处于 Doing 状态的任务。进入任意 Space 认领或推进任务即可显示于此。
              </div>
            ) : (
              <div
                className="rounded-xl overflow-hidden divide-y"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-default)',
                  borderColor: 'var(--border-default)',
                }}
              >
                {doingItems.map((item) => {
                  const spaceKey = item.space_slug ?? item.space_id;
                  const due = formatDueDate(item.due_at);
                  const isBusy = busyId === item.id;

                  return (
                    <div
                      key={item.id}
                      onClick={() => onOpenItem(spaceKey, item.seq)}
                      className="flex items-center justify-between gap-3 px-4 py-3 transition-colors cursor-pointer"
                      style={{ borderColor: 'var(--border-subtle)' }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {item.space_name && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (item.space_slug) onNavigateSpace(item.space_slug);
                              }}
                              className="rounded px-1.5 py-0.5 text-[11px] font-medium cursor-pointer"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              {item.space_name}
                            </button>
                          )}
                          <span className="font-seq text-xs" style={{ color: 'var(--text-muted)' }}>
                            {formatSeq(item.seq)}
                          </span>
                          <PriorityBadge priority={item.priority} compact />
                          <span
                            className="text-sm font-medium truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {item.title}
                          </span>
                        </div>
                        {item.snapshot.progress && (
                          <p
                            className="text-xs truncate mt-1"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {item.snapshot.progress}
                          </p>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-2 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {due && (
                          <span
                            className="hidden sm:inline text-[11px]"
                            style={{
                              color: due.overdue
                                ? 'var(--urgent-color)'
                                : due.soon
                                  ? 'var(--cue-color)'
                                  : 'var(--text-muted)',
                            }}
                          >
                            {due.text}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          title="标记完成 Done"
                          onClick={() => runAction(item.id, () => onApproveDone(item))}
                          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--done-bg)',
                            color: 'var(--done-color)',
                            border: '1px solid var(--done-border)',
                          }}
                        >
                          <CheckCircle2 size={12} />
                          <span>Done</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          title="退回 Todo"
                          onClick={() => runAction(item.id, () => onReturnTodo(item))}
                          className="rounded-md p-1.5 cursor-pointer disabled:opacity-50"
                          style={{
                            color: 'var(--text-muted)',
                            border: '1px solid var(--border-default)',
                          }}
                        >
                          <RotateCcw size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
