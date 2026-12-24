import React, { useMemo, useState } from 'react';
import {
  DatabaseBackup,
  ShieldCheck,
  RotateCcw,
  Trash2,
  Plus,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import type { BackupRecord, VaultFileRecord } from '../lib/types';
import {
  createFileBackup,
  deleteBackup,
  restoreBackupAsNewFile,
  verifyBackupIntegrity,
} from '../lib/intelligenceService';
import { formatBytes, formatRelativeDate } from '../lib/validation';

interface RecoveryVaultViewProps {
  files: VaultFileRecord[];
  backups: BackupRecord[];
  initialFileId?: string | null;
  onRefreshWorkspace: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const RecoveryVaultView: React.FC<RecoveryVaultViewProps> = ({
  files,
  backups,
  initialFileId,
  onRefreshWorkspace,
  onToast,
}) => {
  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const [selectedFileId, setSelectedFileId] = useState<string>(
    initialFileId && activeFiles.some((f) => f.id === initialFileId)
      ? initialFileId
      : activeFiles[0]?.id || '',
  );
  const [label, setLabel] = useState('Protected snapshot');
  const [retentionDays, setRetentionDays] = useState(90);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<BackupRecord | null>(null);

  const totalProtectedBytes = backups.reduce((s, b) => s + b.sizeBytes, 0);
  const verifiedCount = backups.filter((b) => b.status === 'verified' || b.status === 'restored').length;

  const handleCreateBackup = async () => {
    const file = activeFiles.find((f) => f.id === selectedFileId);
    if (!file) return;
    setCreating(true);
    try {
      await createFileBackup(file, label, retentionDays);
      onRefreshWorkspace();
      onToast(`Full binary backup snapshot saved for "${file.name}".`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Backup creation failed.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleVerify = async (bkp: BackupRecord) => {
    setBusyId(bkp.id);
    try {
      const ok = await verifyBackupIntegrity(bkp);
      onRefreshWorkspace();
      onToast(
        ok ? `Integrity verified: SHA-256 matches for "${bkp.filename}".` : `Warning: integrity check failed for "${bkp.filename}".`,
        ok ? 'success' : 'error',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Verification error.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (bkp: BackupRecord) => {
    setBusyId(bkp.id);
    try {
      const restored = await restoreBackupAsNewFile(bkp);
      onRefreshWorkspace();
      onToast(`Recovered "${restored.name}" into your vault root.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Restore failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!confirmDelete) return;
    setBusyId(confirmDelete.id);
    try {
      await deleteBackup(confirmDelete);
      setConfirmDelete(null);
      onRefreshWorkspace();
      onToast('Backup snapshot permanently removed.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <DatabaseBackup className="h-6 w-6 text-sky-400" />
          Digital Recovery Vault
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Independent binary chunk backups stored separately from active files. Verify SHA-256 integrity, enforce retention policies, and recover deleted or modified files.
        </p>
      </div>

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <div className="text-xs font-medium text-slate-500">Protected Snapshots</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {backups.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <div className="text-xs font-medium text-slate-500">Verified Integrity</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {verifiedCount}/{backups.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <div className="text-xs font-medium text-slate-500">Backed-Up Data</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-sky-600 dark:text-sky-400">
            {formatBytes(totalProtectedBytes)}
          </div>
        </div>
      </div>

      {/* Create snapshot form */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E] sm:grid-cols-12">
        <select
          value={selectedFileId}
          onChange={(e) => setSelectedFileId(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white sm:col-span-5"
        >
          {activeFiles.map((f) => (
            <option key={f.id} value={f.id}>{f.name} ({formatBytes(f.sizeBytes)})</option>
          ))}
        </select>
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Snapshot label..."
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white sm:col-span-3"
        />
        <select
          value={retentionDays}
          onChange={(e) => setRetentionDays(Number(e.target.value))}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white sm:col-span-2"
        >
          <option value={30}>30 days</option>
          <option value={90}>90 days</option>
          <option value={180}>180 days</option>
          <option value={365}>1 year</option>
        </select>
        <button
          onClick={handleCreateBackup}
          disabled={creating || !selectedFileId}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 sm:col-span-2"
        >
          {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Backup
        </button>
      </div>

      {/* Backup list */}
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B122E]">
        {backups.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center px-6 text-center text-slate-500">
            <DatabaseBackup className="h-10 w-10 text-slate-400" />
            <p className="mt-3 text-sm">No protected backup snapshots yet. Create one above to preserve real binary copies.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {backups.map((bkp) => (
              <div key={bkp.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {bkp.filename}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        bkp.status === 'verified'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : bkp.status === 'warning'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      }`}
                    >
                      {bkp.status === 'verified' ? <CheckCircle2 className="h-3 w-3" /> : null}
                      {bkp.status}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span>{bkp.label}</span>
                    <span className="tabular-nums">{formatBytes(bkp.sizeBytes)}</span>
                    <span>{bkp.chunkCount} chunk(s)</span>
                    <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {bkp.retentionDays}d retention</span>
                    <span>{formatRelativeDate(bkp.createdAt)}</span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-400">
                    SHA-256: {bkp.checksumSha256.slice(0, 28)}…
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleVerify(bkp)}
                    disabled={busyId === bkp.id}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {busyId === bkp.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />}
                    Verify
                  </button>
                  <button
                    onClick={() => handleRestore(bkp)}
                    disabled={busyId === bkp.id}
                    className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Restore
                  </button>
                  <button
                    onClick={() => setConfirmDelete(bkp)}
                    disabled={busyId === bkp.id}
                    className="rounded-xl border border-slate-200 p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:hover:bg-rose-500/10"
                    aria-label="Delete backup"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#0B122E]">
            <div className="flex items-center gap-2 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Delete Backup Snapshot?
              </h3>
            </div>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              Permanently remove the recovery snapshot for <strong>{confirmDelete.filename}</strong> ({confirmDelete.label})? Your original file in the vault will not be affected.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteConfirm}
                disabled={busyId === confirmDelete.id}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                Delete Snapshot
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
