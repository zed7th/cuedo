import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils.ts';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md px-1.5 py-[2px] text-[11px] font-medium leading-none select-none transition-colors shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-[var(--accent-bg)] text-[var(--accent-fg)]',
        secondary:
          'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
        subtle: 'bg-[var(--bg-subtle)] text-[var(--text-muted)]',
        outline:
          'bg-[var(--surface-card)] text-[var(--text-secondary)] border border-[var(--border-default)]',
        cue: 'bg-[var(--cue-bg)] text-[var(--cue-color)] border border-[var(--cue-border)]',
        'cue-strong': 'bg-[var(--cue-bg-strong)] text-[var(--cue-color)]',
        doing: 'bg-[var(--doing-bg)] text-[var(--doing-color)] border border-[var(--doing-border)]',
        done: 'bg-[var(--done-bg)] text-[var(--done-color)] border border-[var(--done-border)]',
        destructive:
          'bg-[var(--danger-bg)] text-[var(--danger-color)] border border-[var(--danger-border)]',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  },
);

export type BadgeProps = ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

/** CueDo 克制徽章组件（拒绝高饱和视觉轰炸） */
export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { badgeVariants };
