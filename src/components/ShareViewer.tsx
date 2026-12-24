import { useEffect, useState } from 'react';
import { Lock, Download, ShieldAlert, ShieldCheck, Loader2, ArrowLeft } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { FileTypeIcon } from './FileTypeIcon';
import { consumeOneTimeShare, getShareByToken, loadSharedFileBytes, logShareAccess } from '../lib/vaultService';
import { constantTimeEqual, hashPassword } from '../lib/crypto';
import { formatBytes, isScriptableFile, sanitizeFilename } from '../lib/validation';
import type { FileShareRecord } from '../lib/types';

interface ShareViewerProps {
  token: string;
  viewerEmail?: string | null;
  onExit: () => void;
}

export function ShareViewer({ token, viewerEmail, onExit }: ShareViewerProps) {
  const [loading, setLoading] = useState(true);
  const [share, setShare] = useState<FileShareRecord | null>(null);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [decryptKey, setDecryptKey] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [integrityOk, setIntegrityOk] = useState<boolean | null>(null);
  const [busyContent, setBusyContent] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);

  useEffect(() => {
    void loadShareMeta();
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [token]);

  async function loadShareMeta() {
    setLoading(true);
    setError('');
    const result = await getShareByToken(token);
    if (!result) {
      setError('This share link is invalid, expired, or has been revoked by its owner.');
      setLoading(false);
      return;
    }
    const { share: record } = result;
    if (record.revoked) {
      setError('This share link has been revoked.');
      setLoading(false);
      return;
    }
    if (record.expiresAt && record.expiresAt.toDate().getTime() <= Date.now()) {
      setError('This share link has expired.');
      setLoading(false);
      return;
    }
    setShare(record);
    if (!record.isPasswordProtected) {
      setUnlocked(true);
      void logShareAccess(record.id, 'view', viewerEmail || 'Link Recipient');
      if (!record.isEncrypted) {
        await loadContent(record);
      }
      if (record.isOneTime) {
        void consumeOneTimeShare(record);
      }
    }
    setLoading(false);
  }

  async function handleUnlockPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!share) return;
    if (lockoutUntil > Date.now()) {
      const waitSec = Math.ceil((lockoutUntil - Date.now()) / 1000);
      setError(`Too many incorrect attempts. Please wait ${waitSec}s before trying again.`);
      return;
    }
    setError('');
    const hashed = await hashPassword(password.trim(), share.passwordSalt);
    if (!constantTimeEqual(hashed.hash, share.passwordHash)) {
      const nextAttempts = failedAttempts + 1;
      setFailedAttempts(nextAttempts);
      setPassword('');
      if (nextAttempts >= 5) {
        setLockoutUntil(Date.now() + 60_000);
        setFailedAttempts(0);
        setError('Too many incorrect attempts. Unlock is paused for 60 seconds.');
      } else {
        setError(`Incorrect share password. (${5 - nextAttempts} attempt(s) remaining)`);
      }
      return;
    }
    setFailedAttempts(0);
    setLockoutUntil(0);
    setPassword('');
    setUnlocked(true);
    void logShareAccess(share.id, 'view', viewerEmail || 'Link Recipient');
    if (!share.isEncrypted) {
      await loadContent(share);
    }
    if (share.isOneTime) {
      void consumeOneTimeShare(share);
    }
  }

  async function loadContent(record: FileShareRecord, key?: string) {
    setBusyContent(true);
    setError('');
    try {
      const { bytes, integrityVerified } = await loadSharedFileBytes(record, key);
      setIntegrityOk(integrityVerified);
      const scriptable = isScriptableFile(record.filename, record.mimeType);
      if (
        scriptable ||
        record.mimeType.startsWith('text/') ||
        record.mimeType === 'application/json' ||
        record.category === 'code'
      ) {
        setPreviewText(new TextDecoder().decode(bytes).slice(0, 60000));
      } else {
        const blob = new Blob([new Uint8Array(bytes)], { type: record.mimeType || 'application/octet-stream' });
        setPreviewUrl(URL.createObjectURL(blob));
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'INVALID_PASSPHRASE') {
        setError('Incorrect AES-256-GCM decryption passphrase.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load shared file.');
      }
    } finally {
      setBusyContent(false);
    }
  }

  async function handleDownload() {
    if (!share || !share.allowDownload) return;
    try {
      const { bytes } = await loadSharedFileBytes(
        share,
        share.isEncrypted ? decryptKey : undefined,
      );
      const safeDownloadType = isScriptableFile(share.filename, share.mimeType)
        ? 'application/octet-stream'
        : share.mimeType || 'application/octet-stream';
      const blob = new Blob([new Uint8Array(bytes)], { type: safeDownloadType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = sanitizeFilename(share.filename);
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      void logShareAccess(share.id, 'download', viewerEmail || 'Link Recipient');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  }

  return (
    <div className="min-h-screen bg-[#02052E] text-white flex flex-col">
      <header className="border-b border-white/10 px-6 h-16 flex items-center justify-between">
        <BrandLogo tone="light" />
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-white/20 text-xs font-medium hover:bg-white/10 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to CLOUDVAULT SM
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        {loading ? (
          <div className="text-center text-slate-300">
            <Loader2 className="w-7 h-7 animate-spin mx-auto mb-3 text-sky-400" />
            <p className="text-sm">Validating secure share link...</p>
          </div>
        ) : !share ? (
          <div className="max-w-md w-full rounded-2xl border border-rose-400/30 bg-[#080F44] p-8 text-center space-y-3">
            <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
            <h1 className="font-display text-xl font-bold">Share Unavailable</h1>
            <p className="text-sm text-slate-300">{error}</p>
          </div>
        ) : !unlocked ? (
          <form
            onSubmit={handleUnlockPassword}
            className="max-w-md w-full rounded-2xl border border-white/15 bg-[#080F44] p-8 space-y-4"
          >
            <div className="flex items-center gap-3">
              <Lock className="w-6 h-6 text-sky-300" />
              <div>
                <h1 className="font-display text-lg font-bold">Password Protected Share</h1>
                <p className="text-xs text-slate-300 truncate">{share.filename}</p>
              </div>
            </div>
            <input
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter share password"
              disabled={lockoutUntil > Date.now()}
              className="w-full rounded-lg border border-white/20 bg-[#030733] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-400 disabled:opacity-60"
            />
            {error && <p className="text-xs text-rose-300">{error}</p>}
            <button
              type="submit"
              disabled={lockoutUntil > Date.now() || !password.trim()}
              className="w-full py-2.5 rounded-lg bg-gradient-to-r from-[#2D7BFF] to-[#3B82F6] text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
            >
              Unlock Shared File
            </button>
          </form>
        ) : (
          <div className="max-w-3xl w-full rounded-2xl border border-white/15 bg-[#080F44] overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <FileTypeIcon category={share.category} className="w-6 h-6" />
                <div className="min-w-0">
                  <h1 className="font-display font-bold text-base truncate">{share.filename}</h1>
                  <p className="text-xs text-slate-300 tabular-nums">
                    {formatBytes(share.sizeBytes)} · Shared by {share.ownerEmail} ·{' '}
                    {share.allowDownload ? 'Download enabled' : 'Read-only preview'}
                  </p>
                </div>
              </div>
              {share.allowDownload && (previewUrl || previewText) && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download
                </button>
              )}
            </div>

            <div className="p-6 space-y-4">
              {share.isOneTime && (
                <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
                  One-time link — now consumed. This link can no longer be reopened after you close this page.
                </div>
              )}
              {share.isEncrypted && !previewUrl && !previewText && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadContent(share, decryptKey);
                  }}
                  className="rounded-xl border border-sky-400/30 bg-sky-950/30 p-5 space-y-3"
                >
                  <p className="text-sm font-semibold text-sky-200 flex items-center gap-2">
                    <Lock className="w-4 h-4" />
                    Enter file encryption passphrase to decrypt in your browser
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      autoComplete="off"
                      value={decryptKey}
                      onChange={(e) => setDecryptKey(e.target.value)}
                      placeholder="AES-256-GCM passphrase"
                      className="flex-1 rounded-lg border border-white/20 bg-[#030733] px-3 py-2 text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={busyContent || !decryptKey.trim()}
                      className="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold cursor-pointer"
                    >
                      Decrypt
                    </button>
                  </div>
                </form>
              )}

              {error && <p className="text-xs text-rose-300">{error}</p>}

              {busyContent && (
                <div className="py-12 text-center text-slate-300">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                  <p className="text-sm">Loading &amp; verifying integrity...</p>
                </div>
              )}

              {integrityOk !== null && (
                <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  {integrityOk ? 'SHA-256 checksum verified' : 'Warning: checksum mismatch'}
                </p>
              )}

              {previewText && (
                <pre className="rounded-xl bg-[#03072A] border border-white/10 p-4 text-xs font-mono whitespace-pre-wrap break-words max-h-[60vh] overflow-auto">
                  {previewText}
                </pre>
              )}
              {previewUrl && share.category === 'image' && (
                <img src={previewUrl} alt={share.filename} className="max-h-[60vh] mx-auto rounded-xl object-contain" />
              )}
              {previewUrl && share.mimeType === 'application/pdf' && (
                <iframe title={share.filename} src={previewUrl} className="w-full h-[60vh] rounded-xl border border-white/10" />
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
