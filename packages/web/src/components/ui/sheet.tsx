import type { ComponentProps } from 'react';
import * as SheetPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils.ts';

export const Sheet = SheetPrimitive.Root;
export const SheetTrigger = SheetPrimitive.Trigger;
export const SheetClose = SheetPrimitive.Close;
export const SheetPortal = SheetPrimitive.Portal;

export function SheetOverlay({
  className,
  ...props
}: ComponentProps<typeof SheetPrimitive.Overlay>) {
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      className={cn('fixed inset-0 z-40 bg-[var(--bg-overlay)] backdrop-blur-[6px]', className)}
      {...props}
    />
  );
}

export function SheetContent({
  className,
  children,
  side = 'right',
  showOverlay = true,
  showCloseButton = false,
  ...props
}: ComponentProps<typeof SheetPrimitive.Content> & {
  side?: 'left' | 'right';
  showOverlay?: boolean;
  showCloseButton?: boolean;
}) {
  return (
    <SheetPortal>
      {showOverlay && <SheetOverlay />}
      <SheetPrimitive.Content
        data-slot="sheet-content"
        className={cn(
          'fixed z-40 flex flex-col bg-[var(--surface-card)] text-[var(--text-primary)] outline-none',
          side === 'right' &&
            'inset-y-0 right-0 w-full sm:w-[490px] lg:w-[520px] border-l border-[var(--border-subtle)] shadow-[var(--shadow-drawer)] animate-drawer-in',
          side === 'left' &&
            'inset-y-0 left-0 w-[min(280px,90vw)] rounded-r-2xl border-r border-[var(--border-subtle)] shadow-[var(--shadow-md)]',
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close
            aria-label="关闭抽屉"
            className={cn(
              'absolute top-3 right-3 inline-flex size-7 items-center justify-center rounded-md',
              'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer',
            )}
          >
            <X size={15} />
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPortal>
  );
}

export function SheetHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-header"
      className={cn(
        'flex items-center justify-between gap-2 px-5 h-[52px] shrink-0 border-b border-[var(--border-subtle)]',
        className,
      )}
      {...props}
    />
  );
}

export function SheetTitle({
  className,
  ...props
}: ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn('text-[14px] font-medium text-[var(--text-primary)]', className)}
      {...props}
    />
  );
}

export function SheetDescription({
  className,
  ...props
}: ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn('text-[12px] text-[var(--text-muted)]', className)}
      {...props}
    />
  );
}
