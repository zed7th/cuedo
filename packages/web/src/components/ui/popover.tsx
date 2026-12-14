import type { ComponentProps } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from '@/lib/utils.ts';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

/** 基于 Radix Popover 的轻盈浮层原语（Portal 渲染防裁切） */
export function PopoverContent({
  className,
  align = 'end',
  sideOffset = 6,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'z-[75] w-72 max-w-[calc(100vw-24px)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-lg bg-[var(--bg-elevated)] p-4 text-[var(--text-primary)]',
          'border border-[var(--border-default)] shadow-[var(--shadow-md)] outline-none animate-popover-in',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
