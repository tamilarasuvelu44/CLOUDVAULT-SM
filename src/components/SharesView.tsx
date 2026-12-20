import { useCallback, useEffect, useState } from 'react';
import { Share2, Download, Trash2, Lock, FileText, Users } from 'lucide-react';
import type { ShareItem } from '../types/vault.ts';
import { authFetch } from '../lib/firebase.ts';
import { formatBytes, formatShortDate, triggerBlobDownload } from '../lib/format.ts';

interface SharesViewProps {
  mode: 'with-me' | 'by-me';
  refreshTick: number;
  onSelectFile: (fileId: number) => void;
  onSharesChanged: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string) => void;
}

export function SharesView({
  mode,
  refreshTick,
  onSelectFile,
  onSharesChanged,
  onNotify,
}: SharesViewProps) {
  const [shares, setShares] = useState<ShareItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadShares = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint = mode === 'with-me' ? '/api/shares/with-me' : '/api/shares/by-me';
      const res = await authFetch(endpoint);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load shares.');
      setShares(data.shares || []);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load shared files.');
    } finally {
      setLoading(false);
    }
  }, [mode, onNotify]);

  useEffect(() => {
    void loadShares();
  }, [loadShares, refreshTick]);

  const handleRevoke = async (shareId: number) => {
    try {
      const res = await authFetch(`/api/shares/${shareId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to revoke share');
      void loadShares();
      onSharesChanged();
      onNotify('info', 'Share link revoked.');
    } catch {
      onNotify('error', 'Unable to revoke share link.');
    }
  };

  const handleRecipientDownload = async (share: ShareItem) => {
    try {
      const res = await authFetch(`/api/shares/${share.id}/recipient-content?download=1`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({ error: 'Download denied.' }));
        throw new Error(d.error || 'Download denied.');
      }
      const blob = await res.blob();
      triggerBlobDownload(blob, share.fileName);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to download shared file.');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          {mode === 'with-me' ? 'Shared with me' : 'Shared by me'}
        </h1>
        <p className="text-sm text-[#64748B] dark:text-[#94A3B8] mt-0.5">
          {mode === 'with-me'
            ? 'Files other CLOUDVAULT SM members have securely shared with your email.'
            : 'Manage active share links, permissions, expirations, and access revocation.'}
        </p>
      </div>

      <div className="rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded bg-[#F1F5F9] dark:bg-[#1E293B]" />
            ))}
          </div>
        ) : shares.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-2.5">
            {mode === 'with-me' ? (
              <Users className="w-8 h-8 text-[#94A3B8] mx-auto" aria-hidden="true" />
            ) : (
              <Share2 className="w-8 h-8 text-[#94A3B8] mx-auto" aria-hidden="true" />
            )}
            <p className="text-sm font-medium">
              {mode === 'with-me' ? 'Nothing shared with you yet' : 'No share links created yet'}
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] max-w-sm mx-auto">
              {mode === 'with-me'
                ? 'When someone shares a file with your account email, it will appear here.'
                : 'Open any file in My Files and switch to the Share tab to create an expiring, password-protected link.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E5E8EE] dark:border-[#1F2937] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 px-5 font-medium">File</th>
                  <th className="py-3 px-4 font-medium">{mode === 'with-me' ? 'Shared by' : 'Recipient / Label'}</th>
                  <th className="py-3 px-4 font-medium">Access</th>
                  <th className="py-3 px-4 font-medium text-right">Hits</th>
                  <th className="py-3 px-4 font-medium text-right">Expires</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937]">
                {shares.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#161F30]">
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => (mode === 'by-me' ? onSelectFile(s.fileId) : undefined)}
                        className="flex items-center gap-2.5 text-left min-w-0 max-w-xs"
                      >
                        <FileText className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="font-medium truncate">{s.fileName}</p>
                          <p className="text-[11px] font-mono tabular-nums text-[#64748B]">
                            {s.fileCategory} · {formatBytes(s.fileSizeBytes)}
                          </p>
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
                      {mode === 'with-me' ? s.ownerName || s.ownerEmail : s.sharedWithEmail || s.shareLabel || 'Link share'}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {s.hasPassword && <Lock className="w-3 h-3 text-[#64748B]" aria-hidden="true" />}
                        <span>{s.permission === 'download' ? 'View & download' : 'Read-only'}</span>
                        {s.isRevoked && <span className="text-[#DC2626]">· Revoked</span>}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-right text-[#64748B]">
                      {s.accessCount}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-right text-[#64748B] whitespace-nowrap">
                      {s.expiresAt ? formatShortDate(s.expiresAt) : 'Never'}
                    </td>
                    <td className="py-3 px-5 text-right">
                      {mode === 'with-me' ? (
                        s.permission === 'download' ? (
                          <button
                            type="button"
                            onClick={() => void handleRecipientDownload(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#D8DDE6] dark:border-[#2A3444] text-xs font-medium hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Download</span>
                          </button>
                        ) : (
                          <span className="text-xs text-[#64748B]">Read-only</span>
                        )
                      ) : !s.isRevoked ? (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(s.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#DC2626] border border-[#FECACA] dark:border-[#7F1D1D] hover:bg-[#FEE2E2] dark:hover:bg-[#451A1A]"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Revoke</span>
                        </button>
                      ) : (
                        <span className="text-xs text-[#94A3B8]">Revoked</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
