import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  /** 下拉面板宽度 class */
  menuWidthClass?: string;
  className?: string;
  ariaLabel?: string;
}

/**
 * 全站统一极简自定义下拉菜单（彻底替代浏览器原生 <select>）
 * - 支持键盘上下选择、Enter 确认、Esc 关闭、点击外部自动收起
 * - 支持前导图标/状态点与次级注释，对齐 Linear / Raycast 质感
 */
export function CustomSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = '请选择…',
  disabled = false,
  variant = 'default',
  align = 'left',
  menuWidthClass = 'min-w-[180px]',
  className = '',
  ariaLabel,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((prev) => {
          const next = prev + 1;
          return next >= options.length ? 0 : next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((prev) => {
          const next = prev - 1;
          return next < 0 ? options.length - 1 : next;
        });
      } else if (e.key === 'Enter' && highlightIdx >= 0) {
        e.preventDefault();
        const opt = options[highlightIdx];
        if (opt && !opt.disabled) {
          onChange(opt.value);
          setOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, highlightIdx, options, onChange]);

  const toggleOpen = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        const idx = options.findIndex((o) => o.value === value);
        setHighlightIdx(idx >= 0 ? idx : 0);
        // 检测视口下方剩余高度，空间不足时自动向上弹出防止裁剪
        const rect = rootRef.current?.getBoundingClientRect();
        if (rect) {
          const spaceBelow = window.innerHeight - rect.bottom;
          const spaceAbove = rect.top;
          setOpenUpward(spaceBelow < 220 && spaceAbove > spaceBelow);
        }
      }
      return next;
    });
  };

  const isGhost = variant === 'ghost';

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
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

      {open && (
        <div
          className={`absolute ${openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} z-50 ${align === 'right' ? 'right-0' : 'left-0'} ${menuWidthClass} w-full max-h-60 overflow-y-auto rounded-xl p-1 animate-popover-in`}
          style={{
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
                    <Check size={13} strokeWidth={2.2} className="shrink-0" style={{ color: 'var(--text-primary)' }} />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
