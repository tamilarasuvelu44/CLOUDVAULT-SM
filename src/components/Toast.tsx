import { useEffect } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  kind: 'success' | 'error' | 'info';
  title: string;
}

interface ToastViewportProps {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}

export function ToastViewport({ toasts, onDismiss }: ToastViewportProps) {
  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) =>
      window.setTimeout(() => onDismiss(t.id), t.kind === 'error' ? 6000 : 4000),
    );
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [toasts, onDismiss]);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-lg bg-white dark:bg-[#111827] border border-[#E2E6EC] dark:border-[#1F2937] shadow-lg text-sm text-[#0F172A] dark:text-[#F1F5F9]"
        >
          {t.kind === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" aria-hidden="true" />
          )}
          {t.kind === 'error' && (
            <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" aria-hidden="true" />
          )}
          {t.kind === 'info' && (
            <Info className="w-4 h-4 text-[#2B50EC] dark:text-[#5B7CFA] shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span className="flex-1 leading-snug">{t.title}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
            className="text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
