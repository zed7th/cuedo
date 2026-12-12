import { createContext, useContext, type ComponentProps } from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '@/lib/utils.ts';

type TabsVariant = 'segmented' | 'underline';

const TabsVariantContext = createContext<TabsVariant>('segmented');

export function Tabs({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn('flex flex-col', className)}
      {...props}
    />
  );
}

export function TabsList({
  className,
  variant = 'segmented',
  ...props
}: ComponentProps<typeof TabsPrimitive.List> & {
  variant?: TabsVariant;
}) {
  return (
    <TabsVariantContext.Provider value={variant}>
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={variant}
        className={cn(
          variant === 'underline'
            ? 'flex items-center gap-1 border-b border-[var(--border-subtle)] px-5 pt-1 overflow-x-auto shrink-0'
            : 'inline-flex items-center h-7 rounded-[7px] bg-[var(--bg-subtle)] p-[2px] border border-[var(--border-subtle)] text-[12px]',
          className,
        )}
        {...props}
      />
    </TabsVariantContext.Provider>
  );
}

export function TabsTrigger({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger>) {
  const variant = useContext(TabsVariantContext);

  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium select-none cursor-pointer transition-all',
        'focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-[var(--ring-focus)]',
        'disabled:pointer-events-none disabled:opacity-45',
        variant === 'underline'
          ? [
              'px-3 py-2 text-[12.5px] -mb-px border-b-[1.5px] border-transparent text-[var(--text-muted)]',
              'hover:text-[var(--text-secondary)]',
              'data-[state=active]:border-[var(--text-primary)] data-[state=active]:text-[var(--text-primary)]',
            ].join(' ')
          : [
              'h-full rounded-[5px] px-2.5 text-[12px] text-[var(--text-muted)]',
              'hover:text-[var(--text-secondary)]',
              'data-[state=active]:bg-[var(--surface-card)] data-[state=active]:text-[var(--text-primary)] data-[state=active]:shadow-[var(--shadow-card)]',
            ].join(' '),
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('outline-none', className)}
      {...props}
    />
  );
}
