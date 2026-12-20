import { useEffect, useState, type FormEvent } from 'react';
import { Download, Eye, Lock, ShieldCheck, ArrowLeft, AlertCircle } from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import type { PublicShareInfo } from '../types/vault.ts';
import { encryptionLabel, formatBytes, formatShortDate, triggerBlobDownload } from '../lib/format.ts';
import { decryptBytesClientSide } from '../lib/client-crypto.ts';

interface PublicShareViewProps {
  token: string;
  onBackHome: () => void;
}

export function PublicShareView({ token, onBackHome }: PublicShareViewProps) {
  const [info, setInfo] = useState<PublicShareInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/public/share/${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Share link could not be validated.');
        }
        if (active) setInfo(data.share);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load shared file.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const fetchSharedContent = async (wantDownload: boolean) => {
    if (!info) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/share/${encodeURIComponent(token)}/content`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, download: wantDownload }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Unable to open shared file.' }));
        throw new Error(data.error || 'Unable to open shared file.');
      }

      let rawBuf = await res.arrayBuffer();
      if (info.encryptionMode === 'client-aes-256-gcm') {
        if (!decryptPassphrase) {
          throw new Error('Enter the encryption passphrase to unlock this end-to-end encrypted file.');
        }
        if (!info.encryptionIv || !info.encryptionSalt) {
          throw new Error('Missing encryption metadata for this file.');
        }
        rawBuf = await decryptBytesClientSide(
          rawBuf,
          decryptPassphrase,
          info.encryptionIv,
          info.encryptionSalt,
        );
      }

      const blob = new Blob([rawBuf], { type: info.mimeType || 'application/octet-stream' });

      if (wantDownload) {
        triggerBlobDownload(blob, info.fileName);
        return;
      }

      if (
        ['txt', 'md', 'csv', 'json'].includes(info.extension) ||
        info.mimeType.startsWith('text/')
      ) {
        const txt = await blob.text();
        setPreviewText(txt.slice(0, 50000));
        setPreviewUrl(null);
      } else {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(URL.createObjectURL(blob));
        setPreviewText(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to retrieve file.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void fetchSharedContent(false);
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B0F17] text-[#0F172A] dark:text-[#F1F5F9] flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 py-4 bg-white dark:bg-[#111827] border-b border-[#E5E8EE] dark:border-[#1F2937]">
        <BrandLogo />
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E2E6EC] dark:border-[#1F2937] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Open CLOUDVAULT SM</span>
        </button>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-12">
        {loading ? (
          <div className="h-64 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] animate-pulse" />
        ) : !info ? (
          <div className="rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] p-8 text-center space-y-4">
            <AlertCircle className="w-8 h-8 text-[#DC2626] mx-auto" aria-hidden="true" />
            <h1 className="font-display text-xl font-semibold">Link unavailable</h1>
            <p className="text-sm text-[#64748B] dark:text-[#94A3B8] max-w-md mx-auto">
              {error || 'This shared link is invalid, expired, or has been revoked by its owner.'}
            </p>
          </div>
        ) : (
          <div className="rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] overflow-hidden">
            <div className="p-6 sm:p-8 border-b border-[#E5E8EE] dark:border-[#1F2937] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Shared by {info.ownerName} · {info.permission === 'download' ? 'View & download' : 'Read-only preview'}
                </p>
                <h1 className="font-display text-xl font-semibold truncate">{info.fileName}</h1>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
                  <span>{info.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(info.sizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{encryptionLabel(info.encryptionMode)}</span>
                  {info.expiresAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Expires {formatShortDate(info.expiresAt)}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void fetchSharedContent(false)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] text-sm font-medium hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors whitespace-nowrap"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  <span>Preview</span>
                </button>
                {info.permission === 'download' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void fetchSharedContent(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-sm font-medium disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Download</span>
                  </button>
                )}
              </div>
            </div>

            {(info.requiresPassword || info.encryptionMode === 'client-aes-256-gcm') && (
              <form
                onSubmit={handleSubmit}
                className="p-6 sm:p-8 bg-[#F8FAFC] dark:bg-[#0D131F] border-b border-[#E5E8EE] dark:border-[#1F2937] grid sm:grid-cols-2 gap-4"
              >
                {info.requiresPassword && (
                  <div className="space-y-1.5">
                    <label htmlFor="share-pw" className="flex items-center gap-1.5 text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Share link password</span>
                    </label>
                    <input
                      id="share-pw"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter access password"
                      className="w-full px-3.5 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm"
                    />
                  </div>
                )}
                {info.encryptionMode === 'client-aes-256-gcm' && (
                  <div className="space-y-1.5">
                    <label htmlFor="e2e-pw" className="flex items-center gap-1.5 text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Encryption passphrase</span>
                    </label>
                    <input
                      id="e2e-pw"
                      type="password"
                      value={decryptPassphrase}
                      onChange={(e) => setDecryptPassphrase(e.target.value)}
                      placeholder="Enter sender's decryption passphrase"
                      className="w-full px-3.5 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm"
                    />
                  </div>
                )}
              </form>
            )}

            {error && (
              <div role="alert" className="mx-6 sm:mx-8 mt-6 px-4 py-3 rounded-lg bg-[#FEE2E2] dark:bg-[#451A1A] text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                {error}
              </div>
            )}

            <div className="p-6 sm:p-8 min-h-[260px] flex flex-col justify-center">
              {previewText !== null ? (
                <pre className="w-full max-h-[520px] overflow-auto rounded-lg bg-[#F8FAFC] dark:bg-[#0B0F17] border border-[#E5E8EE] dark:border-[#1F2937] p-4 text-xs font-mono leading-relaxed whitespace-pre-wrap break-words">
                  {previewText}
                </pre>
              ) : previewUrl ? (
                info.mimeType.startsWith('image/') ? (
                  <img
                    src={previewUrl}
                    alt={info.fileName}
                    referrerPolicy="no-referrer"
                    className="max-h-[560px] mx-auto rounded-lg object-contain"
                  />
                ) : info.mimeType === 'application/pdf' ? (
                  <iframe src={previewUrl} title={info.fileName} className="w-full h-[560px] rounded-lg border border-[#E5E8EE] dark:border-[#1F2937]" />
                ) : info.mimeType.startsWith('video/') ? (
                  <video src={previewUrl} controls className="w-full max-h-[520px] rounded-lg" />
                ) : info.mimeType.startsWith('audio/') ? (
                  <audio src={previewUrl} controls className="w-full" />
                ) : (
                  <p className="text-sm text-center text-[#64748B]">
                    Preview ready — click Download to save this file locally.
                  </p>
                )
              ) : (
                <div className="text-center space-y-2 text-sm text-[#64748B] dark:text-[#94A3B8]">
                  <p>Click <strong>Preview</strong> to inspect this file securely in your browser.</p>
                  <p className="text-xs font-mono">SHA-256: {info.sha256Checksum.slice(0, 24)}…</p>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
