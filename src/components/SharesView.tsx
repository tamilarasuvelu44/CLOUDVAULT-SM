import { useState } from 'react';
import { Share2, Lock, Ban, Eye, Clock, X } from 'lucide-react';
import type { FileShareRecord, ShareAccessLogRecord } from '../lib/types';
import { formatBytes, formatRelativeDate } from '../lib/validation';
import { listShareAccessLogs, revokeShare } from '../lib/vaultService';
import { FileTypeIcon } from './FileTypeIcon';

interface SharesViewProps {
  mode: 'shared-by-me' | 'shared-with-me';
  shares: FileShareRecord[];
  onNotify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
  onRefresh: () => void;
}

export function SharesView({ mode, shares, onNotify, onRefresh }: SharesViewProps) {
  const [busyId, setBusyId] = useState('');
  const [activeLogShare, setActiveLogShare] = useState<FileShareRecord | null>(null);
  const [logs, setLogs] = useState<ShareAccessLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  async function handleRevoke(share: FileShareRecord) {
    setBusyId(share.id);
    try {
      await revokeShare(share.id, share.filename);
      onNotify('success', 'Access Revoked', `Share link for "${share.filename}" is now disabled.`);
      onRefresh();
    } catch (err) {
      onNotify('error', 'Revoke Failed', err instanceof Error ? err.message : '');
    } finally {
      setBusyId('');
    }
  }

  async function handleOpenLogs(share: FileShareRecord) {
    setActiveLogShare(share);
    setLoadingLogs(true);
    try {
      const result = await listShareAccessLogs(share.id);
      setLogs(result);
    } catch (err) {
      onNotify('error', 'Could not load logs', err instanceof Error ? err.message : '');
    } finally {
      setLoadingLogs(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {mode === 'shared-by-me' ? 'Shared By Me' : 'Shared With Me'}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          {mode === 'shared-by-me'
            ? 'Manage expiring, password-protected links and inspect view/download history.'
            : 'Files shared directly with your verified account email.'}
        </p>
      </div>

      {shares.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/50 dark:bg-[#0B122E]/60 py-16 px-6 text-center space-y-2">
          <Share2 className="w-8 h-8 mx-auto text-slate-400" />
          <p className="font-display font-semibold text-base text-slate-800 dark:text-slate-100">
            {mode === 'shared-by-me' ? 'No active share links yet' : 'Nothing shared with you yet'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {mode === 'shared-by-me'
              ? 'Click the Share button on any file in My Files to create an expiring link.'
              : 'When another CLOUDVAULT SM user shares a file with your email, it will appear here.'}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] divide-y divide-slate-100 dark:divide-slate-800">
          {shares.map((share) => {
            const isExpired =
              share.expiresAt && share.expiresAt.toDate().getTime() <= Date.now();
            return (
              <div
                key={share.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
                    <FileTypeIcon category={share.category} className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                      <span className="truncate">{share.filename}</span>
                      {share.isPasswordProtected && <Lock className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
                      {share.isOneTime && (
                        <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          One-time
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {formatBytes(share.sizeBytes)} ·{' '}
                      {share.allowDownload ? 'Download enabled' : 'Read-only'} ·{' '}
                      {typeof share.viewCount === 'number' ? `${share.viewCount} view(s) · ` : ''}
                      {mode === 'shared-by-me'
                        ? share.sharedWithEmail
                          ? `To ${share.sharedWithEmail}`
                          : 'Secret link'
                        : `From ${share.ownerEmail}`}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 inline-flex items-center gap-1.5 tabular-nums">
                      <Clock className="w-3 h-3" />
                      {share.revoked
                        ? 'Revoked'
                        : isExpired
                          ? 'Expired'
                          : share.expiresAt
                            ? `Expires ${share.expiresAt.toDate().toLocaleDateString()}`
                            : 'No expiry'}
                    </p>
                  </div>
                </div>

                {mode === 'shared-by-me' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleOpenLogs(share)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Access Log
                    </button>
                    {!share.revoked && (
                      <button
                        type="button"
                        disabled={busyId === share.id}
                        onClick={() => void handleRevoke(share)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Revoke
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Access Logs Modal */}
      {activeLogShare && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setActiveLogShare(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] overflow-hidden shadow-xl"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="min-w-0">
                <h2 className="font-display font-bold text-sm">Share Access History</h2>
                <p className="text-xs text-slate-500 truncate">{activeLogShare.filename}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveLogShare(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 max-h-80 overflow-y-auto">
              {loadingLogs ? (
                <p className="text-xs text-slate-500">Loading access logs...</p>
              ) : logs.length === 0 ? (
                <p className="text-xs text-slate-500">No views or downloads recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {logs.map((log) => (
                    <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                      <span className="font-medium capitalize">
                        {log.action} · {log.viewerLabel}
                      </span>
                      <span className="text-slate-400 tabular-nums shrink-0">
                        {formatRelativeDate(log.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
