import { Check } from 'lucide-react';

interface CustomCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  shape?: 'rounded' | 'circle';
  className?: string;
}

/**
 * 全站统一极简勾选控件（彻底替代浏览器原生 <input type="checkbox">）
 * - 支持圆角方形（设置/筛选开关）与圆形（Things 3 风格任务勾选）
 */
export function CustomCheckbox({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  shape = 'rounded',
  className = '',
}: CustomCheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={`group inline-flex items-start gap-2 text-left select-none ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${className}`}
    >
      <span
        className={`mt-[1px] w-[15px] h-[15px] shrink-0 inline-flex items-center justify-center transition-all duration-150 ${
          shape === 'circle' ? 'rounded-full' : 'rounded-[4.5px]'
        }`}
        style={{
          backgroundColor: checked ? 'var(--accent-bg)' : 'var(--bg-input)',
          border: checked ? '1px solid var(--accent-bg)' : '1px solid var(--border-strong)',
          color: 'var(--accent-fg)',
        }}
      >
        {checked && <Check size={10} strokeWidth={3} />}
      </span>
      {(label || description) && (
        <span className="min-w-0 leading-snug">
          {label && (
            <span className="block text-[12.5px]" style={{ color: 'var(--text-primary)' }}>
              {label}
            </span>
          )}
          {description && (
            <span className="block text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {description}
            </span>
          )}
        </span>
      )}
    </button>
  );
}
