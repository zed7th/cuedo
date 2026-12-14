import { MarkdownInline } from '../ui/MarkdownView';
import { useState } from 'react';
import type { ActorSummary, ItemWithRelations } from '@cuedo/shared';
import { Check, ExternalLink, RefreshCw, RotateCcw } from 'lucide-react';
import { AddIcon, AttachmentIcon, DateIcon } from '@/components/ui/WorkspaceIcons';
import { formatDueDate, formatRelativeTime } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { NavigationButton } from '../layout/Sidebar';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { TaskTag } from '../ui/badge.tsx';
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

  const sections = [
    {
      status: 'cue',
      label: 'Cue · 待我验收或决策',
      items: cueItems,
      empty: '暂时没有待处理的请求',
    },
    { status: 'doing', label: '我负责的进行中任务', items: doingItems, empty: '暂无进行中的任务' },
    { status: 'todo', label: '我负责的待办', items: todoItems, empty: '暂无待办' },
  ] as const;

  return (
    <div className="flex flex-col h-full min-w-0">
      <header className="space-header cue-header flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <NavigationButton onClick={onOpenMenu} />
          <h1 className="text-[15px] font-semibold truncate">我的任务</h1>
          <span className="project-count">
            {cueItems.length + doingItems.length + todoItems.length} 项
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onRefresh}
                disabled={loading}
                aria-label="刷新我的任务"
              >
                <RefreshCw
                  size={15}
                  className={loading ? 'animate-spin' : 'text-[var(--text-muted)]'}
                />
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
      <div className="space-scroll flex-1 overflow-y-auto">
        <div className="personal-list space-content" aria-busy={loading}>
          {sections.map(({ status, label, items, empty }) => (
            <section key={status}>
              <h2 className={cn('personal-heading', status === 'cue' && 'text-[var(--cue-color)]')}>
                <StatusIcon status={status} size={15} />
                {label}
                <span className="font-seq text-xs font-normal text-[var(--text-muted)]">
                  {items.length}
                </span>
              </h2>
              {!items.length && (
                <p className="px-4 py-3 text-xs text-[var(--text-muted)]">
                  {loading ? '加载中…' : empty}
                </p>
              )}
              {items.map((item) => {
                const open = () => onOpenItem(item.space_slug ?? item.space_id, item.seq);
                const due = formatDueDate(item.due_at);
                const files = item.attachments?.length ?? item.snapshot.attachment_ids.length;
                const links = item.snapshot.links.length;
                const isCue = status === 'cue';
                const isBusy = busyId === item.id;
                return (
                  <article
                    key={item.id}
                    tabIndex={0}
                    data-status={status}
                    className="personal-row"
                    onClick={open}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && event.target === event.currentTarget) open();
                    }}
                  >
                    <div className="personal-origin">
                      {item.space_slug ? (
                        <button
                          type="button"
                          className="truncate hover:underline cursor-pointer"
                          onClick={(event) => {
                            event.stopPropagation();
                            onNavigateSpace(item.space_slug!);
                          }}
                        >
                          {item.space_name || item.space_slug}
                        </button>
                      ) : (
                        <span className="truncate">{item.space_name}</span>
                      )}
                      <span className="font-seq">{item.seq}</span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <h3 className="truncate text-[13px] font-medium">
                          <MarkdownInline content={item.title} />
                        </h3>
                        {item.tags.slice(0, 2).map((tag) => (
                          <TaskTag key={tag} name={tag} className="personal-tag max-w-[20%]" />
                        ))}
                      </div>
                      {item.snapshot.progress && (
                        <p
                          className={cn(
                            'text-xs text-[var(--text-muted)] mt-0.5',
                            isCue ? 'line-clamp-2' : 'truncate',
                          )}
                        >
                          <MarkdownInline content={item.snapshot.progress} />
                        </p>
                      )}
                    </div>
                    <div className="personal-meta">
                      {isCue && (
                        <ActorBadge
                          actor={item.assignee ?? item.creator}
                          actorMap={actorMap}
                          size="xs"
                          inline
                        />
                      )}
                      {links > 0 && (
                        <span title={`${links} 个链接`}>
                          <ExternalLink size={12} />
                          {links}
                        </span>
                      )}
                      {files > 0 && (
                        <span title={`${files} 个附件`}>
                          <AttachmentIcon size={13} />
                          {files}
                        </span>
                      )}
                      {due && (
                        <span
                          style={{
                            color: due.overdue
                              ? 'var(--urgent-color)'
                              : due.soon
                                ? 'var(--cue-color)'
                                : undefined,
                          }}
                        >
                          <DateIcon size={13} />
                          {due.text}
                        </span>
                      )}
                      {isCue && (
                        <time dateTime={item.updated_at}>
                          {formatRelativeTime(item.updated_at)}
                        </time>
                      )}
                      <PriorityBadge priority={item.priority} variant="code" />
                    </div>
                    {!isCue && (
                      <time className="personal-time" dateTime={item.updated_at}>
                        {formatRelativeTime(item.updated_at)}
                      </time>
                    )}
                    <div className="personal-actions" onClick={(e) => e.stopPropagation()}>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-[var(--done-color)] hover:bg-[var(--done-bg)]"
                        disabled={isBusy}
                        onClick={() => runAction(item.id, () => onApproveDone(item))}
                      >
                        <Check size={13} />
                        {isCue ? '验收通过' : '完成'}
                      </Button>
                      {status === 'todo' ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-[var(--accent-bg)]"
                          disabled={isBusy}
                          onClick={() => runAction(item.id, () => onStart(item))}
                        >
                          开始处理
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-[var(--text-muted)]"
                          disabled={isBusy}
                          onClick={() => runAction(item.id, () => onReturnTodo(item))}
                        >
                          <RotateCcw size={12} />
                          退回待办
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
