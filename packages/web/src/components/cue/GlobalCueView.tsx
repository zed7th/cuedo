import { useState } from 'react';
import { formatSeq, type ActorSummary, type ItemWithRelations } from '@cuedo/shared';
import {
  Check,
  ExternalLink,
  Menu,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import { formatDueDate, formatRelativeTime } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { PriorityBadge } from '../ui/PriorityBadge.tsx';
import { StatusIcon } from '../ui/StatusBadge.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip.tsx';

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

/** 全局 Cue 我的极简聚合工作台（Linear Light-First，与 Space 列表保持一致的 max-w-[820px] 居中视觉轴线） */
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
      {/* 唯一一行 52px 极简顶栏 */}
      <header className="flex items-center justify-between gap-3 px-4 md:px-6 h-[52px] shrink-0 bg-[var(--surface-workspace)] border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 min-w-0">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onOpenMobileSidebar}
            className="md:hidden shrink-0"
            aria-label="打开导航栏"
          >
            <Menu size={16} />
          </Button>
          <Zap
            size={14}
            strokeWidth={1.9}
            className="shrink-0"
            style={{
              color: cueItems.length > 0 ? 'var(--cue-dot)' : 'var(--text-muted)',
              fill: cueItems.length > 0 ? 'var(--cue-dot)' : 'none',
            }}
          />
          <h1 className="text-[14px] font-medium tracking-[-0.015em] text-[var(--text-primary)]">
            Cue 我的
          </h1>
          {(cueItems.length > 0 || doingItems.length > 0) && (
            <span className="hidden sm:inline-flex items-center gap-1.5 ml-1 text-[12px] text-[var(--text-muted)]">
              <span
                className={cn('font-seq', cueItems.length > 0 && 'text-[var(--cue-color)]')}
              >
                {cueItems.length} 待验收
              </span>
              <span>·</span>
              <span className="font-seq">{doingItems.length} 推进中</span>
            </span>
          )}
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onRefresh}
              disabled={loading}
              aria-label="刷新聚合视图"
            >
              <RefreshCw size={13.5} className={loading ? 'animate-spin' : ''} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">刷新聚合视图</TooltipContent>
        </Tooltip>
      </header>

      {/* 主滚动工作区 */}
      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-7">
        <div className="max-w-[820px] mx-auto space-y-9">
          {/* 上区：正在 Cue 我 */}
          <section>
            <div className="flex items-center gap-2 px-1 mb-3">
              <StatusIcon status="cue" size={13} pulse={cueItems.length > 0} />
              <h2
                className={cn(
                  'text-[12.5px] font-medium tracking-[-0.01em]',
                  cueItems.length > 0 ? 'text-[var(--cue-color)]' : 'text-[var(--text-secondary)]',
                )}
              >
                正在 Cue 我
              </h2>
              <span className="font-seq text-[11.5px] text-[var(--text-muted)]">
                {cueItems.length}
              </span>
            </div>

            {cueItems.length === 0 ? (
              <div className="rounded-xl px-6 py-11 text-center bg-[var(--bg-subtle)]/70 border border-[var(--border-subtle)]">
                <div className="mx-auto size-9 rounded-xl flex items-center justify-center mb-3 bg-[var(--surface-card)] shadow-[var(--shadow-card)] text-[var(--text-muted)]">
                  <Sparkles size={15} strokeWidth={1.7} />
                </div>
                <p className="text-[13.5px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
                  暂无等待接球的事项
                </p>
                <p className="text-[12px] mt-1 leading-relaxed text-[var(--text-muted)]">
                  当 Agent 或协作成员完成任务待验收、或遇阻需要你拍板时，会第一时间出现在这里。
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
                      className="linear-card group relative rounded-xl px-4 py-3.5 cursor-pointer overflow-hidden"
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
                            <span className="font-seq text-[11.5px] text-[var(--text-muted)]">
                              {formatSeq(item.seq)}
                            </span>
                            <PriorityBadge priority={item.priority} variant="pill" compact />
                            {item.tags.slice(0, 3).map((tag) => (
                              <Badge key={tag} variant="subtle">
                                #{tag}
                              </Badge>
                            ))}
                          </div>

                          {/* 任务标题 */}
                          <h3 className="text-[14px] font-medium leading-snug tracking-[-0.015em] text-[var(--text-primary)]">
                            {item.title}
                          </h3>

                          {/* 柔和内联 Cue 说明 */}
                          {item.snapshot.progress && (
                            <div className="rounded-lg px-3 py-2 text-[12px] leading-relaxed bg-[var(--cue-bg)] border border-[var(--cue-border)] text-[var(--text-secondary)]">
                              <span className="font-medium mr-1.5 text-[var(--cue-color)]">
                                进展
                              </span>
                              <span>{item.snapshot.progress}</span>
                            </div>
                          )}

                          {/* 底部协作者与时间 */}
                          <div className="flex items-center flex-wrap gap-x-4 gap-y-1.5 pt-0.5 text-[11.5px]">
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
                            <span>通过</span>
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => runAction(item.id, () => onReturnTodo(item))}
                          >
                            <RotateCcw size={11} />
                            <span>退回</span>
                          </Button>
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
            <div className="flex items-center gap-2 px-1 mb-2.5">
              <StatusIcon status="doing" size={13} pulse={false} />
              <h2 className="text-[12.5px] font-medium tracking-[-0.01em] text-[var(--text-secondary)]">
                我正在推进
              </h2>
              <span className="font-seq text-[11.5px] text-[var(--text-muted)]">
                {doingItems.length}
              </span>
            </div>

            {doingItems.length === 0 ? (
              <div className="rounded-xl px-5 py-7 text-center text-[12.5px] bg-[var(--bg-subtle)]/70 border border-[var(--border-subtle)] text-[var(--text-muted)]">
                目前没有处于 Doing 状态的任务。进入任意 Space 认领或推进任务即可显示于此。
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {doingItems.map((item) => {
                  const spaceKey = item.space_slug ?? item.space_id;
                  const due = formatDueDate(item.due_at);
                  const isBusy = busyId === item.id;

                  return (
                    <div
                      key={item.id}
                      onClick={() => onOpenItem(spaceKey, item.seq)}
                      className="group flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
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
                              className="rounded px-1.5 py-[2px] text-[11px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] cursor-pointer hover:text-[var(--text-primary)]"
                            >
                              {item.space_name}
                            </button>
                          )}
                          <span className="font-seq text-[11.5px] text-[var(--text-muted)]">
                            {formatSeq(item.seq)}
                          </span>
                          <PriorityBadge priority={item.priority} variant="code" compact />
                          <span className="text-[13.5px] font-medium truncate tracking-[-0.01em] text-[var(--text-primary)]">
                            {item.title}
                          </span>
                        </div>
                        {item.snapshot.progress && (
                          <p className="text-[12px] truncate mt-1 m-0 text-[var(--text-muted)]">
                            {item.snapshot.progress}
                          </p>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-1.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {due && (
                          <span
                            className="hidden sm:inline text-[11.5px] mr-1"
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
                          title="标记完成 Done"
                          onClick={() => runAction(item.id, () => onApproveDone(item))}
                        >
                          <Check size={11.5} strokeWidth={2.5} />
                          <span>完成</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={isBusy}
                          title="退回 Todo"
                          aria-label="退回 Todo"
                          onClick={() => runAction(item.id, () => onReturnTodo(item))}
                        >
                          <RotateCcw size={12} />
                        </Button>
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
