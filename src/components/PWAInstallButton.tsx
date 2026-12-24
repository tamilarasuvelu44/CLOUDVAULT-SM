import { useState } from 'react';
import { Download, CheckCircle2, X, Share, PlusSquare, Monitor } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'landing' | 'topbar' | 'settings' | 'mobile-menu';
}

export function PWAInstallButton({ variant = 'topbar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'settings') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4" />
          Installed on this device
        </span>
      );
    }
    return null;
  }

  async function handleClick() {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  }

  const buttonClass =
    variant === 'landing'
      ? 'inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/25 hover:border-sky-300/70 hover:bg-white/10 text-white text-sm font-medium transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400'
      : variant === 'mobile-menu'
        ? 'inline-flex items-center gap-2 py-2 px-3 rounded-lg border border-sky-400/40 bg-sky-500/10 text-sky-200 text-sm font-medium cursor-pointer w-fit'
        : variant === 'settings'
          ? 'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap'
          : 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap';

  const label = variant === 'landing' ? 'Install' : 'Install App';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={buttonClass}
        aria-label="Install CLOUDVAULT SM app"
        title="Install CLOUDVAULT SM on your device"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={variant === 'topbar' ? 'hidden sm:inline' : ''}>{label}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] text-slate-900 dark:text-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="install-guide-title" className="font-display text-lg font-bold">
                  Install CLOUDVAULT SM
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Run CLOUDVAULT SM in its own window with fast launch and offline shell access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 inline-flex items-center justify-center w-6 h-6 rounded-md bg-blue-50 dark:bg-sky-500/15 text-blue-600 dark:text-sky-400 shrink-0">
                    <Share className="w-3.5 h-3.5" />
                  </span>
                  <span>
                    Tap the <strong>Share</strong> button in your Safari toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 inline-flex items-center justify-center w-6 h-6 rounded-md bg-blue-50 dark:bg-sky-500/15 text-blue-600 dark:text-sky-400 shrink-0">
                    <PlusSquare className="w-3.5 h-3.5" />
                  </span>
                  <span>
                    Scroll down and select <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                  </span>
                </li>
              </ol>
            ) : isAndroid ? (
              <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-200 list-decimal list-inside">
                <li>Open your browser menu (the three dots in the top corner).</li>
                <li>
                  Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </li>
                <li>Confirm to place CLOUDVAULT SM on your home screen.</li>
              </ol>
            ) : (
              <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 inline-flex items-center justify-center w-6 h-6 rounded-md bg-blue-50 dark:bg-sky-500/15 text-blue-600 dark:text-sky-400 shrink-0">
                    <Monitor className="w-3.5 h-3.5" />
                  </span>
                  <span>
                    In <strong>Chrome</strong> or <strong>Edge</strong>, open the app directly in its own browser tab (if viewing inside an embedded frame), then click the <strong>Install</strong> icon in the address bar or choose <strong>Menu → Cast, save, and share → Install CLOUDVAULT SM</strong>.
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 pl-9">
                  In <strong>Safari on Mac</strong>, choose <strong>File → Add to Dock</strong>.
                </p>
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
