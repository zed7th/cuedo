import { useId } from 'react';
import { cn } from '@/lib/utils.ts';
import { Checkbox } from './checkbox.tsx';

interface CustomCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  shape?: 'rounded' | 'circle';
  className?: string;
}

/**
 * 全站统一极简勾选控件（底层基于 shadcn/ui Checkbox + Radix）
 * - 支持圆角方形（设置/筛选开关）与圆形（任务勾选）
 */
export function CustomCheckbox({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  shape = 'rounded',
  className = '',
}: CustomCheckboxProps) {
  const id = useId();

  return (
    <div
      className={cn(
        'inline-flex items-start gap-2 text-left select-none',
        disabled && 'opacity-50',
        className,
      )}
    >
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        shape={shape}
        onCheckedChange={(state) => onChange(state === true)}
        className="mt-[2px]"
      />
      {(label || description) && (
        <label
          htmlFor={id}
          className={cn(
            'min-w-0 leading-snug',
            disabled ? 'cursor-not-allowed' : 'cursor-pointer',
          )}
        >
          {label && (
            <span className="block text-[12.5px] text-[var(--text-primary)]">{label}</span>
          )}
          {description && (
            <span className="block text-[11px] mt-0.5 text-[var(--text-muted)]">
              {description}
            </span>
          )}
        </label>
      )}
    </div>
  );
}
