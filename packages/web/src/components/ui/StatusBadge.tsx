import { ITEM_STATUSES, type ItemStatus } from '@cuedo/shared';
import { Check } from 'lucide-react';
import { CanceledIcon, CueIcon, DoingIcon, DoneIcon, TodoIcon } from './WorkspaceIcons';
import { STATUS_META } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './dropdown-menu.tsx';

interface StatusIconProps {
  status: ItemStatus;
  size?: number;
}

const statusIcons = {
  todo: TodoIcon,
  doing: DoingIcon,
  cue: CueIcon,
  done: DoneIcon,
  canceled: CanceledIcon,
} satisfies Record<ItemStatus, typeof TodoIcon>;

export function StatusIcon({ status, size = 14 }: StatusIconProps) {
  const Icon = statusIcons[status];
  return <Icon size={size} className="shrink-0" color={STATUS_META[status].color} />;
}

interface StatusBadgeProps {
  status: ItemStatus;
  compact?: boolean;
  /** 是否使用中文自解释文案（Cue / 进行中 / 待办 / 已完成） */
  chinese?: boolean;
}

/** 任务状态微胶囊徽章 */
export function StatusBadge({ status, compact = false, chinese = false }: StatusBadgeProps) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full font-medium leading-none select-none whitespace-nowrap',
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
      )}
      style={{
        color: status === 'todo' ? 'var(--text-secondary)' : meta.color,
        backgroundColor: meta.bg,
        border: `1px solid ${meta.border}`,
      }}
    >
      <StatusIcon status={status} size={compact ? 11 : 12} />
      <span>{chinese ? meta.groupLabel : meta.label}</span>
    </span>
  );
}

interface StatusQuickPickerProps {
  status: ItemStatus;
  onSelect: (next: ItemStatus) => void;
  disabled?: boolean;
  includeCanceled?: boolean;
  size?: number;
  /** 行内属性同时显示图标和中文名称。 */
  variant?: 'icon' | 'inline';
}

/** 行内状态快切菜单（基于 shadcn/ui DropdownMenu + Radix Portal） */
export function StatusQuickPicker({
  status,
  onSelect,
  disabled = false,
  includeCanceled = true,
  size = 14,
  variant = 'icon',
}: StatusQuickPickerProps) {
  const options = includeCanceled ? ITEM_STATUSES : ITEM_STATUSES.filter((s) => s !== 'canceled');
  const currentMeta = STATUS_META[status];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          title={`状态：${currentMeta.groupLabel}（点击切换）`}
          aria-label={`切换状态，当前：${currentMeta.groupLabel}`}
          onClick={(e) => e.stopPropagation()}
          className="task-picker"
          style={{ color: status === 'todo' ? 'var(--text-secondary)' : currentMeta.color }}
        >
          <StatusIcon status={status} size={size} />
          {variant === 'inline' && <span>{currentMeta.cnLabel}</span>}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="w-[206px]" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuLabel>任务状态</DropdownMenuLabel>
        {options.map((s) => {
          const active = s === status;
          const m = STATUS_META[s];
          return (
            <DropdownMenuItem
              key={s}
              onSelect={() => {
                if (s !== status) onSelect(s);
              }}
              className={cn(active && 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium')}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <StatusIcon status={s} size={12.5} />
                <span className="text-[var(--text-primary)]">{m.groupLabel}</span>
                {m.label !== m.cnLabel && (
                  <span className="font-seq text-[10.5px] text-[var(--text-muted)]">{m.label}</span>
                )}
              </span>
              {active && <Check size={12} className="shrink-0 text-[var(--text-primary)]" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
