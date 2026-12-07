import { useEffect, useRef, useState } from 'react';
import { ITEM_STATUSES, type ItemStatus } from '@cuedo/shared';
import { Ban, Check, Circle, CircleDot } from 'lucide-react';
import { STATUS_META } from '../../lib/format.ts';

interface StatusIconProps {
  status: ItemStatus;
  size?: number;
  pulse?: boolean;
}

/** 任务状态极简符号（Cue 采用精致琥珀信号微光点） */
export function StatusIcon({ status, size = 14, pulse = true }: StatusIconProps) {
  if (status === 'cue') {
    const dotSize = Math.max(6, Math.round(size * 0.54));
    return (
      <span
        className="relative inline-flex items-center justify-center shrink-0"
        style={{ width: size, height: size }}
      >
        <span
          className={`inline-block rounded-full ${pulse ? 'cue-dot-pulse' : ''}`}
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
      className={`inline-flex items-center gap-1.5 rounded-full font-medium leading-none select-none ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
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

/** 行内状态小圆点快切菜单 */
export function StatusQuickPicker({
  status,
  onSelect,
  disabled = false,
  includeCanceled = true,
  size = 14,
}: StatusQuickPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const options = includeCanceled
    ? ITEM_STATUSES
    : ITEM_STATUSES.filter((s) => s !== 'canceled');

  return (
    <div ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        disabled={disabled}
        title={`状态：${STATUS_META[status].label}（点击切换）`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="inline-flex items-center justify-center rounded-md p-1 transition-colors cursor-pointer disabled:opacity-50"
        style={{ backgroundColor: open ? 'var(--bg-hover)' : 'transparent' }}
        onMouseEnter={(e) => {
          if (!open) e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
        }}
        onMouseLeave={(e) => {
          if (!open) e.currentTarget.style.backgroundColor = 'transparent';
        }}
      >
        <StatusIcon status={status} size={size} />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full mt-1 z-40 w-36 rounded-xl p-1 animate-popover-in"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-md)',
          }}
        >
          {options.map((s) => {
            const active = s === status;
            return (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (s !== status) onSelect(s);
                }}
                className="w-full flex items-center justify-between rounded-lg px-2 py-1.5 text-[12px] text-left transition-colors cursor-pointer"
                style={{
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  backgroundColor: active ? 'var(--bg-hover)' : 'transparent',
                  fontWeight: active ? 500 : 400,
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = active
                    ? 'var(--bg-hover)'
                    : 'transparent';
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <StatusIcon status={s} size={12} pulse={false} />
                  <span>{STATUS_META[s].label}</span>
                </span>
                {active && <Check size={12} style={{ color: 'var(--text-primary)' }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
