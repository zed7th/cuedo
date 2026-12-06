import type { ItemPriority } from '@cuedo/shared';
import { ArrowDown, Flame, Minus } from 'lucide-react';
import { PRIORITY_META } from '../../lib/format.ts';

interface PriorityBadgeProps {
  priority: ItemPriority;
  showNormal?: boolean;
  compact?: boolean;
}

/** 任务优先级极简标识（默认在列表中仅突出 urgent 与 low，保持界面干净克制） */
export function PriorityBadge({
  priority,
  showNormal = false,
  compact = false,
}: PriorityBadgeProps) {
  if (priority === 'normal' && !showNormal) return null;
  const meta = PRIORITY_META[priority];

  return (
    <span
      className={`inline-flex items-center gap-1 rounded font-medium leading-none select-none shrink-0 ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
      }`}
      style={{
        color: meta.color,
        backgroundColor: meta.bg,
        border: `1px solid ${meta.border}`,
      }}
    >
      {priority === 'urgent' ? (
        <Flame size={compact ? 10 : 11} className="shrink-0" />
      ) : priority === 'low' ? (
        <ArrowDown size={compact ? 10 : 11} className="shrink-0" />
      ) : (
        <Minus size={compact ? 10 : 11} className="shrink-0" />
      )}
      <span>{meta.label}</span>
    </span>
  );
}
