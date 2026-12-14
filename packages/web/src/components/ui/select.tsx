import type { ComponentProps } from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils.ts';

export const Select = SelectPrimitive.Root;
export const SelectGroup = SelectPrimitive.Group;
export const SelectValue = SelectPrimitive.Value;

export function SelectTrigger({
  className,
  children,
  variant = 'default',
  ...props
}: ComponentProps<typeof SelectPrimitive.Trigger> & {
  variant?: 'default' | 'ghost';
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        'w-full inline-flex items-center justify-between gap-2 text-left text-[13px] select-none transition-[border-color,box-shadow,background-color] duration-150 cursor-pointer',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'focus-visible:outline-none focus-visible:border-[var(--ring-border)] focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]',
        variant === 'ghost'
          ? 'h-7 rounded-md px-2 bg-transparent border border-transparent hover:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)]'
          : 'h-8 rounded-md px-2.5 bg-[var(--bg-input)] border border-[var(--control-border)] shadow-[var(--shadow-xs)] hover:not-disabled:border-[var(--border-strong)] data-[state=open]:border-[var(--ring-border)] data-[state=open]:ring-[3px] data-[state=open]:ring-[var(--ring-focus)]',
        className,
      )}
      {...props}
    >
      <span className="flex items-center gap-1.5 min-w-0 flex-1 truncate">{children}</span>
      <SelectPrimitive.Icon asChild>
        <ChevronDown
          size={13}
          className="shrink-0 text-[var(--text-muted)] transition-transform duration-150"
        />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

export function SelectScrollUpButton({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton
      data-slot="select-scroll-up-button"
      className={cn(
        'flex cursor-default items-center justify-center py-1 text-[var(--text-muted)]',
        className,
      )}
      {...props}
    >
      <ChevronUp size={13} />
    </SelectPrimitive.ScrollUpButton>
  );
}

export function SelectScrollDownButton({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton
      data-slot="select-scroll-down-button"
      className={cn(
        'flex cursor-default items-center justify-center py-1 text-[var(--text-muted)]',
        className,
      )}
      {...props}
    >
      <ChevronDown size={13} />
    </SelectPrimitive.ScrollDownButton>
  );
}

export function SelectContent({
  className,
  children,
  position = 'popper',
  align = 'start',
  sideOffset = 5,
  ...props
}: ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        data-cuedo-portal-menu="true"
        position={position}
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'relative z-[90] max-h-64 min-w-[10rem] overflow-hidden rounded-lg',
          'bg-[var(--bg-elevated)] text-[var(--text-primary)]',
          'border border-[var(--control-border)] shadow-[var(--shadow-md)] animate-popover-in',
          position === 'popper' && 'max-w-[calc(100vw-24px)]',
          className,
        )}
        {...props}
      >
        <SelectScrollUpButton />
        <SelectPrimitive.Viewport
          className={cn(
            'p-1',
            position === 'popper' && 'w-full min-w-[var(--radix-select-trigger-width)]',
          )}
        >
          {children}
        </SelectPrimitive.Viewport>
        <SelectScrollDownButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

export function SelectLabel({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      data-slot="select-label"
      className={cn('px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]', className)}
      {...props}
    />
  );
}

export function SelectItem({
  className,
  children,
  ...props
}: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        'relative flex w-full min-h-8 cursor-pointer select-none items-center justify-between gap-2 rounded-sm py-1.5 pl-2.5 pr-7 text-[13px] text-[var(--text-secondary)] outline-none transition-colors',
        'data-[highlighted]:bg-[var(--bg-hover)] data-[highlighted]:text-[var(--text-primary)]',
        'data-[state=checked]:text-[var(--text-primary)] data-[state=checked]:font-medium',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText asChild>
        <span className="flex items-center gap-2 min-w-0 flex-1">{children}</span>
      </SelectPrimitive.ItemText>
      <span className="pointer-events-none absolute right-2 flex size-3.5 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <Check size={13} strokeWidth={2.2} className="text-[var(--text-primary)]" />
        </SelectPrimitive.ItemIndicator>
      </span>
    </SelectPrimitive.Item>
  );
}

export function SelectSeparator({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn('-mx-1 my-1 h-px bg-[var(--border-subtle)]', className)}
      {...props}
    />
  );
}
