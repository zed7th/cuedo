import { useState } from 'react';
import { ITEM_PRIORITIES, type ItemPriority } from '@cuedo/shared';
import { Check } from 'lucide-react';
import { PRIORITY_META } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './dropdown-menu.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.tsx';

interface PriorityIconProps {
  priority: ItemPriority;
  size?: number;
  className?: string;
}

/** 箭头表示优先级方向，双箭头表示紧急。 */
const priorityLines = {
  urgent: 'm5 9 5-4 5 4 M5 15l5-4 5 4',
  high: 'm4.5 12 5.5-4.5 5.5 4.5',
  normal: 'M4.5 8h11m-11 4h11',
  low: 'm4.5 8 5.5 4.5 5.5-4.5',
} satisfies Record<ItemPriority, string>;

export function PriorityIcon({ priority, size = 14, className }: PriorityIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke={PRIORITY_META[priority].color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <path d={priorityLines[priority]} />
    </svg>
  );
}

interface PriorityBadgeProps {
  priority: ItemPriority;
  /** 是否显示默认级别 normal（P2），默认显示以保证 4 级体系自解释 */
  showNormal?: boolean;
  /**
   * 展示形态：
   * - code: 极紧凑自解释 `[图标] P0`（看板卡片、紧凑列表）
   * - pill: 带柔和微底与细边 `[图标] P0 紧急`（聚合页、详情页）
   * - icon: 仅显示 优先级图标 + Tooltip
   */
  variant?: 'code' | 'pill' | 'icon';
  compact?: boolean;
  /** 兼容旧调用，等价于 variant="icon" */
  dotOnly?: boolean;
  /** 是否启用悬浮 Tooltip 完整释义 */
  withTooltip?: boolean;
  className?: string;
}

/** 四级问题分级自解释徽章（方向图标 + P0~P3 等宽代号 + 悬浮释义） */
export function PriorityBadge({
  priority,
  showNormal = true,
  variant = 'pill',
  compact = false,
  dotOnly = false,
  withTooltip = true,
  className,
}: PriorityBadgeProps) {
  if (priority === 'normal' && !showNormal) return null;
  const meta = PRIORITY_META[priority];
  const resolvedVariant = dotOnly ? 'icon' : variant;

  const badgeNode = (() => {
    if (resolvedVariant === 'icon') {
      return (
        <span
          aria-label={meta.tooltip}
          className={cn('inline-flex items-center justify-center shrink-0', className)}
        >
          <PriorityIcon priority={priority} size={compact ? 12.5 : 13.5} />
        </span>
      );
    }

    if (resolvedVariant === 'code') {
      return (
        <span
          aria-label={meta.tooltip}
          className={cn(
            'inline-flex items-center gap-1 rounded-[5px] leading-none select-none shrink-0',
            compact ? 'px-1 py-[2px] text-[10.5px]' : 'px-1.5 py-[3px] text-[11.5px]',
            priority === 'urgent' && 'bg-[var(--priority-urgent-bg)]',
            className,
          )}
          style={{ color: meta.color }}
        >
          <PriorityIcon priority={priority} size={compact ? 11.5 : 13} />
          <span className="font-seq font-medium tracking-[-0.01em]">{meta.shortLabel}</span>
        </span>
      );
    }

    return (
      <span
        aria-label={meta.tooltip}
        className={cn(
          'inline-flex items-center gap-1 rounded-md font-medium leading-none select-none shrink-0',
          compact ? 'px-1.5 py-[3px] text-[10.5px]' : 'px-2 py-0.5 text-[11.5px]',
          className,
        )}
        style={{
          color: meta.color,
          backgroundColor: meta.bg,
          border: `1px solid ${meta.border}`,
        }}
      >
        <PriorityIcon priority={priority} size={compact ? 11.5 : 12.5} />
        <span className="font-seq">{meta.shortLabel}</span>
      </span>
    );
  })();

  if (!withTooltip) return badgeNode;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{badgeNode}</TooltipTrigger>
      <TooltipContent side="top">{meta.tooltip}</TooltipContent>
    </Tooltip>
  );
}

interface PriorityQuickPickerProps {
  priority: ItemPriority;
  onSelect: (next: ItemPriority) => void;
  disabled?: boolean;
  align?: 'start' | 'end' | 'center';
  className?: string;
}

/**
 * 表格行内 1 秒直改问题分级快选器（shadcn DropdownMenu + Tooltip）
 * - 触发态呈现精致紧凑的 `[方向图标] P0/P1/P2/P3`（等宽 tabular-nums），Hover 展示完整释义
 * - 展开后逐项清晰呈现 `[图标] P0 紧急` + 极简一行中文释义，非研发同学也能 0 学习成本上手
 */
export function PriorityQuickPicker({
  priority,
  onSelect,
  disabled = false,
  align = 'start',
  className,
}: PriorityQuickPickerProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const meta = PRIORITY_META[priority];

  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <Tooltip open={menuOpen ? false : undefined}>
        <DropdownMenuTrigger asChild disabled={disabled}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`修改优先级，当前：${meta.shortLabel}`}
              onClick={(e) => e.stopPropagation()}
              className={cn(
                'inline-flex items-center gap-1 h-6 px-1.5 border border-[var(--border-default)] rounded-md select-none cursor-pointer transition-colors',
                priority === 'urgent'
                  ? 'bg-[var(--priority-urgent-bg)] hover:brightness-95'
                  : 'hover:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)]',
                'focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-[var(--ring-focus)]',
                'disabled:opacity-50 disabled:cursor-not-allowed',
                className,
              )}
              style={{ color: meta.color }}
            >
              <PriorityIcon priority={priority} size={13.5} />
              <span className="font-seq text-[12px] font-medium tracking-[-0.01em] leading-none">
                {meta.shortLabel}
              </span>
            </button>
          </TooltipTrigger>
        </DropdownMenuTrigger>

        <TooltipContent side="top">{meta.tooltip}</TooltipContent>
      </Tooltip>

      <DropdownMenuContent align={align} className="w-[236px]" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuLabel>优先级</DropdownMenuLabel>
        {ITEM_PRIORITIES.map((p) => {
          const itemMeta = PRIORITY_META[p];
          const active = p === priority;
          return (
            <DropdownMenuItem
              key={p}
              onSelect={() => {
                if (p !== priority) onSelect(p);
              }}
              className={cn(
                'py-1.5 items-center',
                active && 'bg-[var(--bg-hover)] text-[var(--text-primary)]',
              )}
            >
              <span className="flex items-start gap-2.5 min-w-0">
                <span className="mt-[2px] shrink-0">
                  <PriorityIcon priority={p} size={14} />
                </span>
                <span className="flex flex-col min-w-0">
                  <span className="flex items-center gap-1.5 leading-tight">
                    <span
                      className="font-seq text-[11.5px] font-medium"
                      style={{ color: itemMeta.color }}
                    >
                      {itemMeta.code}
                    </span>
                    <span className="text-[12px] font-medium text-[var(--text-primary)]">
                      {itemMeta.label}
                    </span>
                  </span>
                  <span className="text-[11px] leading-snug mt-0.5 text-[var(--text-muted)]">
                    {itemMeta.hint}
                  </span>
                </span>
              </span>
              {active && <Check size={13} className="shrink-0 text-[var(--text-primary)]" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
