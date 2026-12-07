import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  text: string;
}

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

function ToastItem({ toast, onDismiss }: { toast: ToastMessage; onDismiss: (id: string) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(toast.id), toast.tone === 'error' ? 5000 : 3200);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.tone, onDismiss]);

  const iconColor =
    toast.tone === 'success'
      ? 'var(--done-color)'
      : toast.tone === 'error'
        ? 'var(--danger-color)'
        : 'var(--doing-color)';

  return (
    <div
      className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-[12.5px] font-normal animate-fade-up max-w-sm backdrop-blur-md"
      style={{
        backgroundColor: 'var(--bg-glass)',
        border: '1px solid var(--border-default)',
        boxShadow: 'var(--shadow-md)',
        color: 'var(--text-primary)',
      }}
    >
      {toast.tone === 'success' ? (
        <CheckCircle2 size={14} className="shrink-0" style={{ color: iconColor }} />
      ) : toast.tone === 'error' ? (
        <AlertCircle size={14} className="shrink-0" style={{ color: iconColor }} />
      ) : (
        <Info size={14} className="shrink-0" style={{ color: iconColor }} />
      )}
      <span className="flex-1 leading-snug">{toast.text}</span>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        className="cuedo-icon-btn w-5 h-5 shrink-0"
        aria-label="关闭提示"
      >
        <X size={12} />
      </button>
    </div>
  );
}

/** 右上角轻量提示堆叠容器 */
export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed top-[60px] right-4 z-[70] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto">
          <ToastItem toast={t} onDismiss={onDismiss} />
        </div>
      ))}
    </div>
  );
}
