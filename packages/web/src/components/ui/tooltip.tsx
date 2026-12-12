import type { ComponentProps } from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { cn } from '@/lib/utils.ts';

export function TooltipProvider({
  delayDuration = 320,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  );
}

export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({
  className,
  sideOffset = 6,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          'z-[75] overflow-hidden rounded-md px-2 py-1 text-[11px] font-medium select-none',
          'bg-[var(--accent-bg)] text-[var(--accent-fg)] shadow-[var(--shadow-sm)] animate-popover-in',
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}
