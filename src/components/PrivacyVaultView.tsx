import React, { useMemo, useState } from 'react';
import {
  Lock,
  ShieldCheck,
  UploadCloud,
  Search,
  Share2,
  Trash2,
  ArrowUpRight,
  Archive,
  KeyRound,
} from 'lucide-react';
import type { BackupRecord, VaultFileRecord } from '../lib/types';
import { formatBytes, formatRelativeDate } from '../lib/validation';

interface PrivacyVaultViewProps {
  files: VaultFileRecord[];
  backups: BackupRecord[];
  onOpenUpload: () => void;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onShareFile: (file: VaultFileRecord) => void;
  onTrashFile: (file: VaultFileRecord) => void;
  onCreateBackup: (file: VaultFileRecord) => void;
}

export const PrivacyVaultView: React.FC<PrivacyVaultViewProps> = ({
  files,
  backups,
  onOpenUpload,
  onSelectFileDetail,
  onShareFile,
  onTrashFile,
  onCreateBackup,
}) => {
  const [search, setSearch] = useState('');

  const encryptedFiles = useMemo(
    () =>
      files
        .filter((f) => !f.isTrashed && f.isEncrypted)
        .filter((f) => f.name.toLowerCase().includes(search.trim().toLowerCase())),
    [files, search],
  );

  const backedUpIds = useMemo(() => new Set(backups.map((b) => b.sourceFileId)), [backups]);
  const totalProtectedBytes = useMemo(
    () => encryptedFiles.reduce((acc, f) => acc + f.sizeBytes, 0),
    [encryptedFiles],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Lock className="h-6 w-6 text-emerald-400" />
            Privacy Vault
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Dedicated space for your client-side AES-256-GCM encrypted files. Passphrases never leave your browser.
          </p>
        </div>
        <button
          onClick={onOpenUpload}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
        >
          <UploadCloud className="h-4 w-4" />
          Upload Encrypted File
        </button>
      </div>

      {/* Zero-Knowledge Notice */}
      <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-200">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
        <div>
          <p className="font-semibold">End-to-End Client Encryption Active</p>
          <p className="mt-0.5 text-xs opacity-90">
            Files below are encrypted locally with Web Crypto AES-256-GCM (PBKDF2-SHA256 derived key) before chunk upload. Automated AI analysis is skipped for locked items unless you explicitly supply the passphrase.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Protected Files</p>
          <p className="mt-1 text-2xl font-bold text-emerald-400 tabular-nums">{encryptedFiles.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Encrypted Volume</p>
          <p className="mt-1 text-2xl font-bold text-sky-400 tabular-nums">{formatBytes(totalProtectedBytes)}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Backup Coverage</p>
          <p className="mt-1 text-2xl font-bold text-indigo-400 tabular-nums">
            {encryptedFiles.filter((f) => backedUpIds.has(f.id)).length}/{encryptedFiles.length}
          </p>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter encrypted vault files..."
          className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-[#0B122E] dark:text-white"
        />
      </div>

      {encryptedFiles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-700 dark:bg-[#0B122E]/60">
          <Lock className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
            No encrypted files in your Privacy Vault yet.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Click Upload Encrypted File and toggle Encrypt with AES-256-GCM passphrase in the upload dialog.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {encryptedFiles.map((file) => {
            const hasBackup = backedUpIds.has(file.id);
            return (
              <div
                key={file.id}
                className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{file.name}</span>
                    <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] font-mono text-emerald-400">
                      {file.encryptionMeta?.algorithm || 'AES-256-GCM'}
                    </span>
                    {hasBackup && (
                      <span className="rounded bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-400">
                        Backed Up
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {formatBytes(file.sizeBytes)} • SHA-256 {file.checksumSha256.slice(0, 12)}… • {formatRelativeDate(file.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onSelectFileDetail(file)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:text-slate-200"
                  >
                    Open <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => onCreateBackup(file)}
                    title="Open Recovery Vault backup"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-400 dark:hover:bg-slate-800"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => onShareFile(file)}
                    title="Share encrypted file"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-sky-400 dark:hover:bg-slate-800"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => onTrashFile(file)}
                    title="Move to trash"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-400 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
