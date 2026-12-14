import { MarkdownInline } from '../ui/MarkdownView';
import { useState } from 'react';
import type { ActorSummary, ItemWithRelations } from '@cuedo/shared';
import { Check, ExternalLink, RefreshCw, RotateCcw } from 'lucide-react';
import { AddIcon, AttachmentIcon, CueIcon, MyTasksIcon } from '@/components/ui/WorkspaceIcons';
import { formatDueDate, formatRelativeTime } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { NavigationButton } from '../layout/Sidebar';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { PriorityBadge } from '../ui/PriorityBadge.tsx';
import { StatusIcon } from '../ui/StatusBadge.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip.tsx';

interface GlobalCueViewProps {
  cueItems: ItemWithRelations[];
  doingItems: ItemWithRelations[];
  todoItems: ItemWithRelations[];
  onStart: (item: ItemWithRelations) => Promise<void>;
  loading: boolean;
  actorMap: Map<string, ActorSummary>;
  onOpenMenu: () => void;
  onCreateTask: () => void;
  onRefresh: () => void;
  onOpenItem: (spaceIdOrSlug: string, seq: number) => void;
  onNavigateSpace: (slug: string) => void;
  onApproveDone: (item: ItemWithRelations) => Promise<void>;
  onReturnTodo: (item: ItemWithRelations) => Promise<void>;
}

/** 跨空间聚合待验收、进行中和待办任务。 */
export function GlobalCueView({
  cueItems,
  doingItems,
  todoItems,
  onStart,
  loading,
  actorMap,
  onOpenMenu,
  onCreateTask,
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
      <header className="space-header cue-header flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <NavigationButton onClick={onOpenMenu} />
          <MyTasksIcon size={17} className="shrink-0 text-[var(--text-secondary)]" />
          <h1 className="text-[15px] font-semibold truncate text-[var(--text-primary)]">我的任务</h1>
          {(cueItems.length > 0 || doingItems.length > 0 || todoItems.length > 0) && (
            <span className="hidden sm:inline-flex items-center gap-1.5 ml-1 text-[12px] text-[var(--text-muted)]">
              <span className={cn('font-seq', cueItems.length > 0 && 'text-[var(--cue-color)]')}>
                {cueItems.length} 项 Cue
              </span>
              <span>·</span>
              <span className="font-seq">{doingItems.length} 进行中</span>
              <span>·</span>
              <span>{todoItems.length} 待办</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={onRefresh}
                disabled={loading}
                aria-label="刷新我的任务"
              >
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                刷新
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">刷新我的任务</TooltipContent>
          </Tooltip>
          <Button size="sm" onClick={onCreateTask} title="新建任务（C）">
            <AddIcon size={15} />
            新建任务
          </Button>
        </div>
      </header>

      {/* 主滚动工作区 */}
      <div className="space-scroll flex-1 overflow-y-auto pt-4 pb-12">
        <div className="space-content space-y-6">
          {/* 上区：Cue · 待我验收或决策 */}
          <section>
            <div className="flex items-center gap-2 px-1 mb-3">
              <StatusIcon status="cue" size={13} />
              <h2
                className={cn(
                  'text-sm font-semibold tracking-[-0.01em]',
                  cueItems.length > 0 ? 'text-[var(--cue-color)]' : 'text-[var(--text-secondary)]',
                )}
              >
                Cue · 待我验收或决策
              </h2>
              <span className="font-seq text-xs text-[var(--text-muted)]">{cueItems.length}</span>
            </div>

            {cueItems.length === 0 ? (
              <div className="cuedo-card rounded-lg flex items-start gap-3 px-4 py-5">
                <CueIcon size={17} className="mt-0.5 text-[var(--cue-color)] shrink-0" />
                <div>
                  <p className="text-sm font-medium">暂时没有需要你处理的请求</p>
                  <p className="text-[13px] mt-1 text-[var(--text-muted)]">
                    成员或 Agent 发起 Cue 后，你可以在这里验收成果或决定下一步。
                  </p>
                </div>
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
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.target === e.currentTarget)
                          onOpenItem(spaceKey, item.seq);
                      }}
                      onClick={() => onOpenItem(spaceKey, item.seq)}
                      className="cuedo-card group relative rounded-lg p-4 cursor-pointer overflow-hidden"
                    >
                      {/* 左侧极细 2px 暖琥珀信号引导线 */}
                      <div className="absolute left-0 top-3 bottom-3 w-[2px] rounded-full bg-[var(--cue-dot)]" />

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
                                className="inline-flex items-center rounded-md px-1.5 py-[2px] text-[11px] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                              >
                                {item.space_name}
                              </button>
                            )}
                            <span className="font-seq text-xs text-[var(--text-muted)]">
                              {item.seq}
                            </span>
                            <PriorityBadge priority={item.priority} variant="pill" compact />
                            {item.tags.slice(0, 3).map((tag) => (
                              <Badge key={tag} variant="subtle">
                                {tag}
                              </Badge>
                            ))}
                          </div>

                          {/* 任务标题 */}
                          <h3 className="text-[14px] font-medium leading-snug tracking-[-0.015em] text-[var(--text-primary)]">
                            <MarkdownInline content={item.title} />
                          </h3>

                          {/* 柔和内联 Cue 说明 */}
                          {item.snapshot.progress && (
                            <div className="rounded-lg px-3 py-2 text-[12px] leading-relaxed bg-[var(--cue-bg)] border border-[var(--cue-border)] text-[var(--text-secondary)]">
                              <span className="font-medium mr-1.5 text-[var(--cue-color)]">进展</span>
                              <span>
                                <MarkdownInline content={item.snapshot.progress} />
                              </span>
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
                              <span className="inline-flex items-center gap-1 font-seq text-[11px] text-[var(--text-muted)]">
                                <ExternalLink size={11} />
                                {item.snapshot.links.length}
                              </span>
                            )}
                            {attCount > 0 && (
                              <span className="inline-flex items-center gap-1 font-seq text-[11px] text-[var(--text-muted)]">
                                <AttachmentIcon size={11} />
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
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {formatRelativeTime(item.updated_at)}
                            </span>
                          </div>
                        </div>

                        {/* 克制的一键决策按钮 */}
                        <div
                          className="flex sm:flex-col items-center sm:items-stretch gap-1.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            variant="success"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => runAction(item.id, () => onApproveDone(item))}
                          >
                            <Check size={12} strokeWidth={2.5} />
                            <span>验收通过</span>
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => runAction(item.id, () => onReturnTodo(item))}
                          >
                            <RotateCcw size={11} />
                            <span>退回待办</span>
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {(['doing', 'todo'] as const).map((status) => {
            const list = status === 'doing' ? doingItems : todoItems;
            return (
              <section key={status}>
                <div className="flex items-center gap-2 px-1 mb-2.5">
                  <StatusIcon status={status} size={13} />
                  <h2 className="text-sm font-semibold tracking-[-0.01em] text-[var(--text-secondary)]">
                    {status === 'doing' ? '我负责的进行中任务' : '我负责的待办'}
                  </h2>
                  <span className="font-seq text-xs text-[var(--text-muted)]">{list.length}</span>
                </div>

                {list.length === 0 ? (
                  <div className="rounded-xl px-5 py-5 text-center text-sm bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                    {status === 'doing'
                      ? '暂无进行中的任务。'
                      : '暂无待办。在这里新建任务，默认指派给自己。'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {list.map((item) => {
                      const spaceKey = item.space_slug ?? item.space_id;
                      const due = formatDueDate(item.due_at);
                      const isBusy = busyId === item.id;

                      return (
                        <div
                          key={item.id}
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && e.target === e.currentTarget)
                              onOpenItem(spaceKey, item.seq);
                          }}
                          onClick={() => onOpenItem(spaceKey, item.seq)}
                          className="group flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 rounded-xl hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 flex-1 basis-52">
                            <div className="flex items-center gap-2 flex-wrap">
                              {item.space_name && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (item.space_slug) onNavigateSpace(item.space_slug);
                                  }}
                                  className="rounded px-1.5 py-[2px] text-[11px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] cursor-pointer hover:text-[var(--text-primary)]"
                                >
                                  {item.space_name}
                                </button>
                              )}
                              <span className="font-seq text-xs text-[var(--text-muted)]">
                                {item.seq}
                              </span>
                              <PriorityBadge priority={item.priority} variant="code" compact />
                              <span className="text-sm font-medium truncate tracking-[-0.01em] text-[var(--text-primary)]">
                                <MarkdownInline content={item.title} />
                              </span>
                            </div>
                            {item.snapshot.progress && (
                              <p className="text-[12px] truncate mt-1 m-0 text-[var(--text-muted)]">
                                <MarkdownInline content={item.snapshot.progress} />
                              </p>
                            )}
                          </div>

                          <div
                            className="flex items-center gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {due && (
                              <span
                                className="hidden sm:inline text-xs mr-1"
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
                            <Button
                              variant="success"
                              size="xs"
                              disabled={isBusy}
                              title="标记完成"
                              onClick={() => runAction(item.id, () => onApproveDone(item))}
                            >
                              <Check size={11.5} strokeWidth={2.5} />
                              <span>完成</span>
                            </Button>
                            {status === 'todo' ? (
                              <Button
                                size="xs"
                                variant="secondary"
                                disabled={isBusy}
                                onClick={() => runAction(item.id, () => onStart(item))}
                              >
                                开始处理
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="xs"
                                disabled={isBusy}
                                title="退回待办"
                                aria-label="退回待办"
                                onClick={() => runAction(item.id, () => onReturnTodo(item))}
                              >
                                <RotateCcw size={12} />
                                退回待办
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
