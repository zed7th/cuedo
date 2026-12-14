import type { ComponentProps } from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils.ts';

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;
export const DropdownMenuGroup = DropdownMenuPrimitive.Group;
export const DropdownMenuPortal = DropdownMenuPrimitive.Portal;

export function DropdownMenuContent({
  className,
  sideOffset = 5,
  align = 'start',
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        data-cuedo-portal-menu="true"
        sideOffset={sideOffset}
        align={align}
        className={cn(
          'z-[85] min-w-[9rem] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto rounded-lg p-1',
          'bg-[var(--bg-elevated)] text-[var(--text-primary)]',
          'border border-[var(--border-default)] shadow-[var(--shadow-md)] outline-none animate-popover-in',
          className,
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({
  className,
  inset,
  variant = 'default',
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
}) {
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(
        'relative flex cursor-pointer select-none items-center justify-between gap-2 min-h-8 rounded-sm px-2 py-1.5 text-[13px] outline-none transition-colors',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        variant === 'destructive'
          ? 'text-[var(--danger-color)] data-[highlighted]:bg-[var(--danger-bg)]'
          : 'text-[var(--text-secondary)] data-[highlighted]:bg-[var(--bg-hover)] data-[highlighted]:text-[var(--text-primary)]',
        inset && 'pl-7',
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>) {
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      checked={checked}
      className={cn(
        'relative flex cursor-pointer select-none items-center gap-2 min-h-8 rounded-sm py-1.5 pl-7 pr-2 text-[13px] text-[var(--text-secondary)] outline-none transition-colors',
        'data-[highlighted]:bg-[var(--bg-hover)] data-[highlighted]:text-[var(--text-primary)]',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        className,
      )}
      {...props}
    >
      <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
        <DropdownMenuPrimitive.ItemIndicator>
          <Check size={12} strokeWidth={2.4} />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.CheckboxItem>
  );
}

export function DropdownMenuLabel({
  className,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return (
    <DropdownMenuPrimitive.Label
      data-slot="dropdown-menu-label"
      className={cn('px-2 py-1 text-xs font-medium text-[var(--text-muted)]', className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn('-mx-1 my-1 h-px bg-[var(--border-subtle)]', className)}
      {...props}
    />
  );
}
