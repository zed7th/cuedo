import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils.ts';

export type TextareaProps = ComponentProps<'textarea'>;

/** CueDo 标准多行文本域（统一描边与 Linear Indigo 柔光聚焦） */
export function Textarea({ className, ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'flex w-full rounded-md bg-[var(--bg-input)] border border-[var(--border-default)] px-3 py-2 text-[12.5px] text-[var(--text-primary)]',
        'placeholder:text-[var(--text-muted)] shadow-[var(--shadow-xs)] leading-relaxed',
        'transition-[border-color,box-shadow,background-color] duration-150',
        'hover:not-disabled:border-[var(--border-strong)]',
        'focus-visible:outline-none focus-visible:border-[var(--ring-border)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
        'disabled:cursor-not-allowed disabled:opacity-55',
        className,
      )}
      {...props}
    />
  );
}
