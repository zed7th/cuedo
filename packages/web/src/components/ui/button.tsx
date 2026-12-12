import type { ComponentProps } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils.ts';

/**
 * CueDo Linear 密度标准按钮变体（默认 h-8 32px，sm h-7 28px，圆角 rounded-md）
 */
const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[12.5px] font-medium',
    'transition-[background-color,border-color,color,box-shadow,opacity,transform] duration-150 select-none cursor-pointer',
    'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)] focus-visible:border-[var(--ring-border)]',
    'disabled:pointer-events-none disabled:opacity-45',
    'active:scale-[0.99] [&_svg]:pointer-events-none [&_svg]:shrink-0',
  ].join(' '),
  {
    variants: {
      variant: {
        default:
          'bg-[var(--accent-bg)] text-[var(--accent-fg)] shadow-[var(--shadow-xs)] hover:bg-[var(--accent-bg-hover)]',
        secondary:
          'bg-[var(--surface-card)] text-[var(--text-secondary)] border border-[var(--border-default)] shadow-[var(--shadow-xs)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
        outline:
          'bg-transparent text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
        ghost:
          'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
        subtle:
          'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
        destructive:
          'bg-[var(--danger-bg)] text-[var(--danger-color)] border border-[var(--danger-border)] hover:brightness-95',
        'destructive-solid':
          'bg-[#dc2626] text-white shadow-[var(--shadow-xs)] hover:bg-[#b91c1c]',
        success:
          'bg-[var(--done-bg)] text-[var(--done-color)] border border-[var(--done-border)] hover:brightness-95',
        cue:
          'bg-[var(--cue-bg)] text-[var(--cue-color)] border border-[var(--cue-border)] hover:bg-[var(--cue-bg-strong)]',
        link:
          'bg-transparent text-[var(--doing-color)] underline-offset-4 hover:underline p-0 h-auto',
      },
      size: {
        default: 'h-8 px-3',
        sm: 'h-7 px-2.5 text-[12px]',
        xs: 'h-6 px-2 text-[11.5px] rounded-[5px]',
        lg: 'h-9 px-4 text-[13px] rounded-lg',
        icon: 'size-8 p-0',
        'icon-sm': 'size-7 p-0',
        'icon-xs': 'size-6 p-0 rounded-[5px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = 'button',
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { buttonVariants };
