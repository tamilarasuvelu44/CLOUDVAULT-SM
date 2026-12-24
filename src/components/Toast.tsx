import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  message?: string;
}

interface ToastStackProps {
  items: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ items, onDismiss }: ToastStackProps) {
  if (items.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {items.map((item) => {
        const Icon =
          item.tone === 'success'
            ? CheckCircle2
            : item.tone === 'error'
              ? XCircle
              : item.tone === 'warning'
                ? AlertTriangle
                : Info;
        const toneClasses =
          item.tone === 'success'
            ? 'border-emerald-500/30 bg-white dark:bg-[#0D1633] text-slate-900 dark:text-slate-100'
            : item.tone === 'error'
              ? 'border-rose-500/30 bg-white dark:bg-[#0D1633] text-slate-900 dark:text-slate-100'
              : item.tone === 'warning'
                ? 'border-amber-500/30 bg-white dark:bg-[#0D1633] text-slate-900 dark:text-slate-100'
                : 'border-sky-500/30 bg-white dark:bg-[#0D1633] text-slate-900 dark:text-slate-100';
        const iconColor =
          item.tone === 'success'
            ? 'text-emerald-600 dark:text-emerald-400'
            : item.tone === 'error'
              ? 'text-rose-600 dark:text-rose-400'
              : item.tone === 'warning'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-sky-600 dark:text-sky-400';

        return (
          <div
            key={item.id}
            className={`pointer-events-auto cv-animate-in flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg ${toneClasses}`}
          >
            <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${iconColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-snug">{item.title}</p>
              {item.message && (
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                  {item.message}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(item.id)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
