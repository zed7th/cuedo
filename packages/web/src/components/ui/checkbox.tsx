import type { ComponentProps } from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils.ts';

export type CheckboxProps = ComponentProps<typeof CheckboxPrimitive.Root> & {
  shape?: 'rounded' | 'circle';
};

/** 基于 Radix Checkbox 的标准勾选框原语（彻底替代原生 checkbox） */
export function Checkbox({
  className,
  shape = 'rounded',
  ...props
}: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'peer inline-flex size-[15px] shrink-0 items-center justify-center border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--accent-fg)] shadow-[var(--shadow-xs)]',
        'transition-[background-color,border-color,box-shadow] duration-150 cursor-pointer',
        'hover:border-[var(--text-secondary)]',
        'focus-visible:outline-none focus-visible:border-[var(--ring-border)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
        'data-[state=checked]:bg-[var(--accent-bg)] data-[state=checked]:border-[var(--accent-bg)]',
        'disabled:cursor-not-allowed disabled:opacity-50',
        shape === 'circle' ? 'rounded-full' : 'rounded-[4px]',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current"
      >
        <Check size={10} strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
