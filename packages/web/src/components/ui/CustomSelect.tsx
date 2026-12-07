import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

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

interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
}

/**
 * 全站统一极简自定义下拉菜单（彻底替代浏览器原生 <select>）
 * - 使用 createPortal(..., document.body) + position: fixed 定位，彻底根治任何 Modal/卡片 overflow-hidden 裁切
 * - 基于触发按钮 getBoundingClientRect() 智能向上/向下翻转，并自动贴合视口左右安全边界
 * - 支持键盘上下选择、Enter 确认、Esc 关闭、点击外部自动收起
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
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((o) => o.value === value);

  // 从 minMenuWidth 或 menuWidthClass 推导菜单最小宽度
  const resolvedMinWidth = (() => {
    if (typeof minMenuWidth === 'number') return minMenuWidth;
    if (menuWidthClass) {
      const m = menuWidthClass.match(/min-w-\[(\d+)px\]/);
      if (m?.[1]) return Number.parseInt(m[1], 10);
    }
    return 176;
  })();

  /** 根据触发按钮在视口中的实时坐标计算浮层 fixed 位置（智能向上/向下 + 防左右溢出） */
  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const margin = 12;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    const width = Math.max(rect.width, resolvedMinWidth);
    const maxWidth = Math.max(200, viewportW - margin * 2);
    const effectiveWidth = Math.min(width, maxWidth);

    let left = align === 'right' ? rect.right - effectiveWidth : rect.left;
    if (left + effectiveWidth > viewportW - margin) {
      left = Math.max(margin, viewportW - margin - effectiveWidth);
    }
    if (left < margin) {
      left = margin;
    }

    const spaceBelow = viewportH - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const estimatedHeight = Math.min(244, Math.max(52, options.length * 34 + 12));
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    if (openUpward) {
      setMenuPos({
        bottom: viewportH - rect.top + gap,
        left,
        minWidth: effectiveWidth,
        maxWidth,
        maxHeight: Math.min(248, Math.max(120, spaceAbove)),
      });
    } else {
      setMenuPos({
        top: rect.bottom + gap,
        left,
        minWidth: effectiveWidth,
        maxWidth,
        maxHeight: Math.min(248, Math.max(120, spaceBelow)),
      });
    }
  }, [align, options.length, resolvedMinWidth]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuPos(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((prev) => (prev + 1 >= options.length ? 0 : prev + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((prev) => (prev - 1 < 0 ? options.length - 1 : prev - 1));
      } else if (e.key === 'Enter' && highlightIdx >= 0) {
        e.preventDefault();
        const opt = options[highlightIdx];
        if (opt && !opt.disabled) {
          onChange(opt.value);
          setOpen(false);
        }
      }
    };
    const onScrollOrResize = (e: Event) => {
      // 忽略菜单自身内部滚动，避免滚动选项时误关闭或抖动
      if (e.type === 'scroll' && menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, highlightIdx, options, onChange, updatePosition]);

  const toggleOpen = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        const idx = options.findIndex((o) => o.value === value);
        setHighlightIdx(idx >= 0 ? idx : 0);
      }
      return next;
    });
  };

  const isGhost = variant === 'ghost';

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={toggleOpen}
        className={`w-full inline-flex items-center justify-between gap-2 text-left transition-all select-none ${
          isGhost
            ? 'rounded-md px-2 py-1 text-[12.5px]'
            : 'rounded-lg px-2.5 py-1.5 text-[12.5px]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
        style={{
          backgroundColor: isGhost
            ? open
              ? 'var(--bg-hover)'
              : 'transparent'
            : 'var(--bg-input)',
          border: isGhost
            ? '1px solid transparent'
            : `1px solid ${open ? 'var(--text-secondary)' : 'var(--border-default)'}`,
          boxShadow: !isGhost && open ? '0 0 0 3px var(--ring-focus)' : 'none',
          color: selectedOption ? 'var(--text-primary)' : 'var(--text-muted)',
        }}
        onMouseEnter={(e) => {
          if (disabled) return;
          if (isGhost && !open) {
            e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
          } else if (!isGhost && !open) {
            e.currentTarget.style.borderColor = 'var(--border-strong)';
          }
        }}
        onMouseLeave={(e) => {
          if (disabled) return;
          if (isGhost && !open) {
            e.currentTarget.style.backgroundColor = 'transparent';
          } else if (!isGhost && !open) {
            e.currentTarget.style.borderColor = 'var(--border-default)';
          }
        }}
      >
        <span className="flex items-center gap-1.5 min-w-0 flex-1">
          {selectedOption?.icon && <span className="shrink-0 flex items-center">{selectedOption.icon}</span>}
          <span className="truncate font-normal">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          size={13}
          className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            data-cuedo-portal-menu="true"
            onMouseDown={(e) => e.stopPropagation()}
            className="fixed z-[90] overflow-y-auto rounded-xl p-1 animate-popover-in"
            style={{
              top: menuPos.top,
              bottom: menuPos.bottom,
              left: menuPos.left,
              minWidth: menuPos.minWidth,
              maxWidth: menuPos.maxWidth,
              maxHeight: menuPos.maxHeight,
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            {options.length === 0 ? (
              <div className="px-2.5 py-2 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
                暂无可选项
              </div>
            ) : (
              options.map((opt, idx) => {
                const active = opt.value === value;
                const highlighted = idx === highlightIdx;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    disabled={opt.disabled}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => {
                      if (opt.disabled) return;
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{
                      backgroundColor: highlighted ? 'var(--bg-hover)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0 flex-1">
                      {opt.icon && <span className="shrink-0 flex items-center">{opt.icon}</span>}
                      <span className="truncate">{opt.label}</span>
                      {opt.sublabel && (
                        <span
                          className="font-seq text-[11px] truncate"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {opt.sublabel}
                        </span>
                      )}
                    </span>
                    {active && (
                      <Check
                        size={13}
                        strokeWidth={2.2}
                        className="shrink-0"
                        style={{ color: 'var(--text-primary)' }}
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
