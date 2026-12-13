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

/**
 * Linear 经典 4 级问题分级矢量图标（16×16 像素网格对齐，双主题自适应）
 * - urgent (P0)：柔和正红圆角实心方框 + 高对比度镂空感叹号
 * - high   (P1)：温润琥珀橙 3 格满格递增信号柱
 * - normal (P2)：沉静冷灰 3 格信号柱（2 格亮 + 1 格浅）
 * - low    (P3)：柔和淡灰 3 格信号柱（1 格亮 + 2 格极浅）
 */
export function PriorityIcon({ priority, size = 14, className }: PriorityIconProps) {
  if (priority === 'urgent') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className={cn('shrink-0', className)}
      >
        <rect
          x="1.5"
          y="1.5"
          width="13"
          height="13"
          rx="3"
          fill="var(--priority-urgent-color)"
        />
        <rect
          x="7.1"
          y="4.1"
          width="1.8"
          height="5.2"
          rx="0.9"
          fill="var(--surface-card)"
        />
        <circle cx="8" cy="11.4" r="1.05" fill="var(--surface-card)" />
      </svg>
    );
  }

  const bar1Fill =
    priority === 'high'
      ? 'var(--priority-high-color)'
      : priority === 'normal'
        ? 'var(--priority-normal-color)'
        : 'var(--priority-low-color)';

  const bar2Fill =
    priority === 'high'
      ? 'var(--priority-high-color)'
      : priority === 'normal'
        ? 'var(--priority-normal-color)'
        : 'var(--priority-bar-faint)';

  const bar3Fill =
    priority === 'high'
      ? 'var(--priority-high-color)'
      : priority === 'normal'
        ? 'var(--priority-bar-muted)'
        : 'var(--priority-bar-faint)';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <rect x="2.1" y="9.6" width="2.75" height="4.4" rx="0.85" fill={bar1Fill} />
      <rect x="6.625" y="6.2" width="2.75" height="7.8" rx="0.85" fill={bar2Fill} />
      <rect x="11.15" y="2.8" width="2.75" height="11.2" rx="0.85" fill={bar3Fill} />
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
   * - icon: 仅显示 Linear 信号图标 + Tooltip
   */
  variant?: 'code' | 'pill' | 'icon';
  compact?: boolean;
  /** 兼容旧调用，等价于 variant="icon" */
  dotOnly?: boolean;
  /** 是否启用悬浮 Tooltip 完整释义 */
  withTooltip?: boolean;
  className?: string;
}

/** 四级问题分级自解释徽章（Linear 图标 + P0~P3 等宽代号 + 悬浮释义） */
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
          <span className="font-seq font-medium tracking-[-0.01em]">{meta.code}</span>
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
        <span className="font-seq">{meta.code}</span>
        {!compact && <span>{meta.label}</span>}
        {compact && (priority === 'urgent' || priority === 'high') && (
          <span>{meta.label}</span>
        )}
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
 * - 触发态呈现精致紧凑的 `[信号图标] P0/P1/P2/P3`（等宽 tabular-nums），Hover 展示完整释义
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
              aria-label={`修改问题分级，当前：${meta.shortLabel}`}
              onClick={(e) => e.stopPropagation()}
              className={cn(
                'inline-flex items-center gap-1.5 h-[26px] px-1.5 -ml-1.5 rounded-md select-none cursor-pointer transition-colors',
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
                {meta.code}
              </span>
            </button>
          </TooltipTrigger>
        </DropdownMenuTrigger>

        <TooltipContent side="top">{meta.tooltip}</TooltipContent>
      </Tooltip>

      <DropdownMenuContent
        align={align}
        className="w-[236px]"
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenuLabel>问题分级</DropdownMenuLabel>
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
