import type { ReactNode } from 'react';
import { cn } from '@/lib/utils.ts';
import { Select, SelectContent, SelectItem, SelectTrigger } from './select.tsx';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  sublabel?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface CustomSelectProps<T extends string = string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  /** 样式变体：default 带极细边框；ghost 无边框轻量行内态（适用于抽屉属性行） */
  variant?: 'default' | 'ghost';
  /** 下拉面板水平对齐 */
  align?: 'left' | 'right';
  /** 下拉面板最小宽度（px） */
  minMenuWidth?: number;
  /** 兼容历史宽度 class（用于估算最小宽度） */
  menuWidthClass?: string;
  className?: string;
  ariaLabel?: string;
}

/** Radix Select 禁止 SelectItem 使用空字符串 value，因此通过哨兵值做双向映射 */
const EMPTY_SENTINEL = '__cuedo_empty__';

/**
 * 全站统一极简自定义下拉菜单（基于 shadcn/ui Select + Radix Portal）
 * - 自动通过哨兵值兼容空字符串筛选选项（如 "全部负责人" / "未指派"）
 * - Radix Portal 渲染至 body，彻底杜绝 Modal / 抽屉内任何 overflow-hidden 裁切
 * - 完整键盘导航、无障碍 ARIA 支持与 Linear Indigo 柔光聚焦
 */
export function CustomSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = '请选择…',
  disabled = false,
  variant = 'default',
  align = 'left',
  minMenuWidth,
  menuWidthClass,
  className = '',
  ariaLabel,
}: CustomSelectProps<T>) {
  const hasEmptyOption = options.some((o) => o.value === '');
  const selectedOption = options.find((o) => o.value === value);

  const encodeValue = (v: string): string => {
    if (v === '') {
      return hasEmptyOption ? EMPTY_SENTINEL : '';
    }
    return v;
  };

  const decodeValue = (v: string): T => {
    return (v === EMPTY_SENTINEL ? '' : v) as T;
  };

  const resolvedMinWidth = (() => {
    if (typeof minMenuWidth === 'number') return minMenuWidth;
    if (menuWidthClass) {
      const m = menuWidthClass.match(/min-w-\[(\d+)px\]/);
      if (m?.[1]) return Number.parseInt(m[1], 10);
    }
    return undefined;
  })();

  const radixValue = encodeValue(value);

  return (
    <div className={cn('relative', className)}>
      <Select
        value={radixValue}
        disabled={disabled}
        onValueChange={(next) => onChange(decodeValue(next))}
      >
        <SelectTrigger
          variant={variant}
          aria-label={ariaLabel}
          className={cn(
            selectedOption ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]',
          )}
        >
          {selectedOption ? (
            <span className="flex items-center gap-1.5 min-w-0 flex-1">
              {selectedOption.icon && (
                <span className="shrink-0 flex items-center">{selectedOption.icon}</span>
              )}
              <span className="truncate font-normal">{selectedOption.label}</span>
            </span>
          ) : (
            <span className="truncate text-[var(--text-muted)]">{placeholder}</span>
          )}
        </SelectTrigger>

        <SelectContent
          align={align === 'right' ? 'end' : 'start'}
          style={resolvedMinWidth ? { minWidth: resolvedMinWidth } : undefined}
        >
          {options.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-center text-[var(--text-muted)]">
              暂无可选项
            </div>
          ) : (
            options.map((opt, idx) => {
              const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value;
              return (
                <SelectItem
                  key={`${itemVal}-${idx}`}
                  value={itemVal}
                  disabled={opt.disabled}
                >
                  {opt.icon && <span className="shrink-0 flex items-center">{opt.icon}</span>}
                  <span className="truncate">{opt.label}</span>
                  {opt.sublabel && (
                    <span
                      className={cn(
                        'text-[11px] truncate text-[var(--text-muted)]',
                        opt.sublabel.startsWith('@') && 'font-seq',
                      )}
                    >
                      {opt.sublabel}
                    </span>
                  )}
                </SelectItem>
              );
            })
          )}
        </SelectContent>
      </Select>
    </div>
  );
}
