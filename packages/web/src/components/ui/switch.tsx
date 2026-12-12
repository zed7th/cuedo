import type { ComponentProps } from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '@/lib/utils.ts';

/** 基于 Radix Switch 的紧凑 Linear 拨动开关 */
export function Switch({
  className,
  ...props
}: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'peer inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full border border-transparent px-[2px]',
        'bg-[var(--border-strong)] transition-colors duration-150 cursor-pointer',
        'data-[state=checked]:bg-[var(--accent-bg)]',
        'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          'pointer-events-none block size-[14px] rounded-full bg-[var(--surface-card)] shadow-[var(--shadow-xs)]',
          'transition-transform duration-150 data-[state=checked]:translate-x-[14px] data-[state=unchecked]:translate-x-0',
          'dark:data-[state=checked]:bg-[var(--accent-fg)]',
        )}
      />
    </SwitchPrimitive.Root>
  );
}
