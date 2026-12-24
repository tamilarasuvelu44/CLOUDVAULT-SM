import { useState } from 'react';
import { X, Share2, Copy, Check, Lock, Clock, Mail, ShieldCheck } from 'lucide-react';
import type { VaultFileRecord } from '../lib/types';
import { createSecureShare } from '../lib/vaultService';
import { isValidEmailFormat } from '../lib/validation';

interface ShareModalProps {
  file: VaultFileRecord | null;
  onClose: () => void;
  onShared: () => void;
}

export function ShareModal({ file, onClose, onShared }: ShareModalProps) {
  const [allowDownload, setAllowDownload] = useState(true);
  const [password, setPassword] = useState('');
  const [expiresHours, setExpiresHours] = useState<string>('168'); // 7 days
  const [recipientEmail, setRecipientEmail] = useState('');
  const [isOneTime, setIsOneTime] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [generatedUrl, setGeneratedUrl] = useState('');
  const [copied, setCopied] = useState(false);

  if (!file) return null;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    if (recipientEmail.trim() && !isValidEmailFormat(recipientEmail)) {
      setError('Please enter a valid recipient email address.');
      return;
    }
    setError('');
    setCreating(true);
    try {
      const hours = expiresHours === 'never' ? null : Number(expiresHours);
      const result = await createSecureShare({
        file,
        allowDownload,
        password: password.trim() || undefined,
        expiresInHours: hours,
        sharedWithEmail: recipientEmail.trim() || undefined,
        isOneTime,
      });
      setGeneratedUrl(result.shareUrl);
      onShared();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create share link.');
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy() {
    if (!generatedUrl) return;
    await navigator.clipboard.writeText(generatedUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleClose() {
    setPassword('');
    setRecipientEmail('');
    setIsOneTime(false);
    setGeneratedUrl('');
    setError('');
    setCopied(false);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={handleClose}
    >
      <div
        className="cv-animate-in w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Share2 className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2 id="share-modal-title" className="font-display font-bold text-base">
                Share Securely
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{file.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close share dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {generatedUrl ? (
          <div className="p-6 space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-900 dark:text-emerald-200">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Share link generated. Only its SHA-256 hash is stored in the database, so copy this link now.
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={generatedUrl}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#070D24] px-3 py-2 text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreate} className="p-6 space-y-4">
            <div>
              <label htmlFor="share-recipient" className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                <Mail className="w-3.5 h-3.5" />
                Share with registered user email (optional)
              </label>
              <input
                id="share-recipient"
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="colleague@example.com"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label htmlFor="share-expiry" className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                <Clock className="w-3.5 h-3.5" />
                Link expiration
              </label>
              <select
                id="share-expiry"
                value={expiresHours}
                onChange={(e) => setExpiresHours(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="24">24 hours</option>
                <option value="168">7 days</option>
                <option value="720">30 days</option>
                <option value="never">No expiration (manual revoke)</option>
              </select>
            </div>

            <div>
              <label htmlFor="share-password" className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                <Lock className="w-3.5 h-3.5" />
                Password protection (optional)
              </label>
              <input
                id="share-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Leave blank for link-only access"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <label className="inline-flex items-center gap-2.5 text-sm font-medium cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={allowDownload}
                onChange={(e) => setAllowDownload(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Allow recipient to download (uncheck for read-only)</span>
            </label>

            <label className="inline-flex items-center gap-2.5 text-sm font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={isOneTime}
                onChange={(e) => setIsOneTime(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>One-time access link (auto-revokes after first view)</span>
            </label>

            {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {creating ? 'Creating...' : 'Create Secure Link'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
