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
      className="flex items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-xs font-medium animate-fade-up max-w-sm"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        border: '1px solid var(--border-default)',
        boxShadow: 'var(--shadow-md)',
        color: 'var(--text-primary)',
      }}
    >
      {toast.tone === 'success' ? (
        <CheckCircle2 size={15} className="shrink-0" style={{ color: iconColor }} />
      ) : toast.tone === 'error' ? (
        <AlertCircle size={15} className="shrink-0" style={{ color: iconColor }} />
      ) : (
        <Info size={15} className="shrink-0" style={{ color: iconColor }} />
      )}
      <span className="flex-1 leading-snug">{toast.text}</span>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        className="opacity-60 hover:opacity-100 cursor-pointer"
        aria-label="关闭提示"
      >
        <X size={13} />
      </button>
    </div>
  );
}

/** 右上角轻量提示堆叠容器 */
export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed top-4 right-4 z-[70] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto">
          <ToastItem toast={t} onDismiss={onDismiss} />
        </div>
      ))}
    </div>
  );
}
