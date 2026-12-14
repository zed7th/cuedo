import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils.ts';

const inputVariants = cva(
  [
    'flex w-full rounded-md bg-[var(--bg-input)] border border-[var(--control-border)] text-[var(--text-primary)]',
    'placeholder:text-[var(--text-muted)] shadow-[var(--shadow-xs)]',
    'transition-[border-color,box-shadow,background-color] duration-150',
    'hover:not-disabled:border-[var(--border-strong)]',
    'focus-visible:outline-none focus-visible:border-[var(--ring-border)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
    'aria-invalid:border-[var(--danger-color)] disabled:cursor-not-allowed disabled:opacity-55',
  ].join(' '),
  {
    variants: {
      inputSize: {
        default: 'h-8 px-2.5 text-[13px]',
        sm: 'h-7 px-2 text-[12px]',
        lg: 'h-9 px-3 text-sm rounded-md',
      },
    },
    defaultVariants: {
      inputSize: 'default',
    },
  },
);

export type InputProps = ComponentProps<'input'> & VariantProps<typeof inputVariants>;

/** CueDo 标准极简输入框（蓝色焦点环） */
export function Input({ className, inputSize, type = 'text', ...props }: InputProps) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(inputVariants({ inputSize }), className)}
      {...props}
    />
  );
}
