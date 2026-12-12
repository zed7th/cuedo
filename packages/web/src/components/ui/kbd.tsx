import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils.ts';

/** 精致键盘快捷键键帽（严格 tabular-nums 等宽） */
export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'font-seq inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] px-1.5 text-[10.5px] font-medium leading-none select-none',
        'bg-[var(--bg-subtle)] text-[var(--text-muted)] border border-[var(--border-default)] shadow-[0_1px_0_var(--border-subtle)]',
        className,
      )}
      {...props}
    />
  );
}
