import { ITEM_STATUSES, type ItemStatus } from '@cuedo/shared';
import { Ban, Check, Circle, CircleDot } from 'lucide-react';
import { STATUS_META } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './dropdown-menu.tsx';

interface StatusIconProps {
  status: ItemStatus;
  size?: number;
  pulse?: boolean;
}

/** 任务状态极简符号（Cue 采用温润琥珀信号微光点） */
export function StatusIcon({ status, size = 14, pulse = true }: StatusIconProps) {
  if (status === 'cue') {
    const dotSize = Math.max(6, Math.round(size * 0.54));
    return (
      <span
        className="relative inline-flex items-center justify-center shrink-0"
        style={{ width: size, height: size }}
      >
        <span
          className={cn('inline-block rounded-full', pulse && 'cue-dot-pulse')}
          style={{
            width: dotSize,
            height: dotSize,
            backgroundColor: 'var(--cue-dot)',
          }}
        />
      </span>
    );
  }
  if (status === 'doing') {
    return (
      <CircleDot
        size={size}
        strokeWidth={1.9}
        className="shrink-0"
        style={{ color: 'var(--doing-color)' }}
      />
    );
  }
  if (status === 'done') {
    return (
      <span
        className="inline-flex items-center justify-center rounded-full shrink-0"
        style={{
          width: size,
          height: size,
          backgroundColor: 'var(--done-color)',
          color: '#ffffff',
        }}
      >
        <Check size={Math.max(8, size - 5)} strokeWidth={3} />
      </span>
    );
  }
  if (status === 'canceled') {
    return (
      <Ban
        size={size}
        strokeWidth={1.75}
        className="shrink-0"
        style={{ color: 'var(--canceled-color)' }}
      />
    );
  }
  return (
    <Circle
      size={size}
      strokeWidth={1.75}
      className="shrink-0"
      style={{ color: 'var(--todo-color)' }}
    />
  );
}

interface StatusBadgeProps {
  status: ItemStatus;
  compact?: boolean;
}

/** 任务状态微胶囊徽章 */
export function StatusBadge({ status, compact = false }: StatusBadgeProps) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full font-medium leading-none select-none',
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
      )}
      style={{
        color: meta.color,
        backgroundColor: meta.bg,
        border: `1px solid ${meta.border}`,
      }}
    >
      <StatusIcon status={status} size={compact ? 11 : 12} pulse={status === 'cue'} />
      <span>{meta.label}</span>
    </span>
  );
}

interface StatusQuickPickerProps {
  status: ItemStatus;
  onSelect: (next: ItemStatus) => void;
  disabled?: boolean;
  includeCanceled?: boolean;
  size?: number;
}

/** 行内状态小圆点快切菜单（基于 shadcn/ui DropdownMenu + Radix Portal） */
export function StatusQuickPicker({
  status,
  onSelect,
  disabled = false,
  includeCanceled = true,
  size = 14,
}: StatusQuickPickerProps) {
  const options = includeCanceled
    ? ITEM_STATUSES
    : ITEM_STATUSES.filter((s) => s !== 'canceled');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          title={`状态：${STATUS_META[status].label}（点击切换）`}
          aria-label={`切换状态，当前：${STATUS_META[status].label}`}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'inline-flex items-center justify-center rounded-md p-1 transition-colors cursor-pointer',
            'hover:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)]',
            'focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-[var(--ring-focus)]',
            'disabled:opacity-50 disabled:cursor-not-allowed',
          )}
        >
          <StatusIcon status={status} size={size} />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        className="w-36"
        onClick={(e) => e.stopPropagation()}
      >
        {options.map((s) => {
          const active = s === status;
          return (
            <DropdownMenuItem
              key={s}
              onSelect={() => {
                if (s !== status) onSelect(s);
              }}
              className={cn(active && 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium')}
            >
              <span className="inline-flex items-center gap-2">
                <StatusIcon status={s} size={12} pulse={false} />
                <span>{STATUS_META[s].label}</span>
              </span>
              {active && <Check size={12} className="text-[var(--text-primary)]" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
