import type { ItemPriority } from '@cuedo/shared';
import { PRIORITY_META } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';

interface PriorityBadgeProps {
  priority: ItemPriority;
  showNormal?: boolean;
  compact?: boolean;
  /** 纯圆点极简模式（用于高密度看板卡片元数据行） */
  dotOnly?: boolean;
}

/** 任务优先级极简标识（默认在列表中仅突出 urgent 与 low，保持克制清净） */
export function PriorityBadge({
  priority,
  showNormal = false,
  compact = false,
  dotOnly = false,
}: PriorityBadgeProps) {
  if (priority === 'normal' && !showNormal) return null;
  const meta = PRIORITY_META[priority];

  const dotColor =
    priority === 'urgent'
      ? 'var(--urgent-color)'
      : priority === 'low'
        ? 'var(--text-muted)'
        : 'var(--text-secondary)';

  if (dotOnly) {
    return (
      <span
        title={`优先级：${meta.label}`}
        className="inline-flex items-center justify-center shrink-0"
      >
        <span
          className="size-[6px] rounded-full"
          style={{ backgroundColor: dotColor }}
        />
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md font-medium leading-none select-none shrink-0',
        compact ? 'px-1.5 py-[3px] text-[10.5px]' : 'px-2 py-0.5 text-[11.5px]',
      )}
      style={{
        color: meta.color,
        backgroundColor: meta.bg,
        border: `1px solid ${meta.border}`,
      }}
    >
      <span
        className="size-[5px] rounded-full shrink-0"
        style={{ backgroundColor: dotColor }}
      />
      <span>{meta.label}</span>
    </span>
  );
}
