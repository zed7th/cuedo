import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { Button } from './button.tsx';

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
      className="flex items-center gap-2.5 rounded-xl px-4 py-3 text-[13px] font-normal animate-fade-up max-w-sm backdrop-blur-md bg-[var(--bg-glass)] border border-[var(--border-default)] shadow-[var(--shadow-md)] text-[var(--text-primary)]"
    >
      {toast.tone === 'success' ? (
        <CheckCircle2 size={14} className="shrink-0" style={{ color: iconColor }} />
      ) : toast.tone === 'error' ? (
        <AlertCircle size={14} className="shrink-0" style={{ color: iconColor }} />
      ) : (
        <Info size={14} className="shrink-0" style={{ color: iconColor }} />
      )}
      <span className="flex-1 leading-snug">{toast.text}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={() => onDismiss(toast.id)}
        className="size-5 shrink-0"
        aria-label="关闭提示"
      >
        <X size={12} />
      </Button>
    </div>
  );
}

/** 右上角轻量提示堆叠容器（自动避开 52px 顶栏操作区） */
export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed top-16 right-3 sm:right-6 max-w-[calc(100vw-24px)] z-[70] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto">
          <ToastItem toast={t} onDismiss={onDismiss} />
        </div>
      ))}
    </div>
  );
}
