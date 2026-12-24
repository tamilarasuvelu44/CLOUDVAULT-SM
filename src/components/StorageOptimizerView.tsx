import React, { useMemo, useState } from 'react';
import {
  HardDrive,
  CopyCheck,
  FileWarning,
  Clock,
  FolderInput,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type { FileIntelligenceRecord, FolderRecord, VaultFileRecord } from '../lib/types';
import { moveFile, setFileTrashed } from '../lib/vaultService';
import { formatBytes, formatRelativeDate } from '../lib/validation';

interface StorageOptimizerViewProps {
  files: VaultFileRecord[];
  folders: FolderRecord[];
  intelligenceRecords: FileIntelligenceRecord[];
  storageQuotaBytes: number;
  usedStorageBytes: number;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onRefreshWorkspace: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const StorageOptimizerView: React.FC<StorageOptimizerViewProps> = ({
  files,
  folders,
  intelligenceRecords,
  storageQuotaBytes,
  usedStorageBytes,
  onSelectFileDetail,
  onRefreshWorkspace,
  onToast,
}) => {
  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const [confirmTrash, setConfirmTrash] = useState<VaultFileRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Exact cryptographic SHA-256 duplicate groups
  const duplicateGroups = useMemo(() => {
    const map = new Map<string, VaultFileRecord[]>();
    activeFiles.forEach((f) => {
      if (!f.checksumSha256) return;
      const arr = map.get(f.checksumSha256) || [];
      arr.push(f);
      map.set(f.checksumSha256, arr);
    });
    return Array.from(map.entries())
      .filter(([, group]) => group.length > 1)
      .map(([hash, group]) => ({
        hash,
        files: group,
        reclaimBytes: group.slice(1).reduce((s, f) => s + f.sizeBytes, 0),
      }))
      .sort((a, b) => b.reclaimBytes - a.reclaimBytes);
  }, [activeFiles]);

  // Similar filename clusters (ignoring copy/version/punctuation suffixes)
  const similarGroups = useMemo(() => {
    const map = new Map<string, VaultFileRecord[]>();
    const normalize = (name: string) =>
      name
        .toLowerCase()
        .replace(/\.[^.]+$/, '')
        .replace(/\(copy\)|\(recovered\)|\bv\d+\b|[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    activeFiles.forEach((f) => {
      const key = normalize(f.name);
      if (key.length < 3) return;
      const arr = map.get(key) || [];
      arr.push(f);
      map.set(key, arr);
    });
    return Array.from(map.entries())
      .filter(([, group]) => {
        if (group.length < 2) return false;
        // Skip sets that are already exact hash duplicates
        const hashes = new Set(group.map((g) => g.checksumSha256));
        return hashes.size > 1;
      })
      .map(([stem, group]) => ({ stem, files: group }));
  }, [activeFiles]);

  // Large files (>= 1 MB)
  const largeFiles = useMemo(
    () => activeFiles.filter((f) => f.sizeBytes >= 1024 * 1024).sort((a, b) => b.sizeBytes - a.sizeBytes),
    [activeFiles],
  );

  // Stale / unused files (> 30 days since last access)
  const staleFiles = useMemo(() => {
    const cutoff = Date.now() - 30 * 86400 * 1000;
    return activeFiles.filter((f) => {
      const ts = f.lastAccessedAt?.toDate ? f.lastAccessedAt.toDate().getTime() : f.updatedAt?.toDate ? f.updatedAt.toDate().getTime() : Date.now();
      return ts < cutoff;
    });
  }, [activeFiles]);

  // Intelligent folder organization suggestions from AI File Intelligence
  const orgSuggestions = useMemo(() => {
    const intelMap = new Map(intelligenceRecords.map((r) => [r.fileId, r]));
    return activeFiles
      .map((f) => {
        const intel = intelMap.get(f.id);
        if (!intel?.suggestedFolder) return null;
        const targetFolder = folders.find(
          (fld) => !fld.isTrashed && fld.name.toLowerCase() === intel.suggestedFolder.toLowerCase(),
        );
        if (!targetFolder || targetFolder.id === f.folderId) return null;
        return { file: f, targetFolder, suggestedName: intel.suggestedFolder };
      })
      .filter(Boolean) as Array<{ file: VaultFileRecord; targetFolder: FolderRecord; suggestedName: string }>;
  }, [activeFiles, folders, intelligenceRecords]);

  const totalDuplicateSavings = duplicateGroups.reduce((s, g) => s + g.reclaimBytes, 0);
  const usedPct = storageQuotaBytes > 0 ? Math.min(100, (usedStorageBytes / storageQuotaBytes) * 100) : 0;

  const handleConfirmMoveToTrash = async () => {
    if (!confirmTrash) return;
    setBusyId(confirmTrash.id);
    try {
      await setFileTrashed(confirmTrash, true);
      setConfirmTrash(null);
      onRefreshWorkspace();
      onToast(`Moved "${confirmTrash.name}" to Trash. You can restore it anytime.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleOrganizeMove = async (file: VaultFileRecord, targetFolder: FolderRecord) => {
    setBusyId(file.id);
    try {
      await moveFile(file.id, targetFolder.id, file.name);
      onRefreshWorkspace();
      onToast(`Moved "${file.name}" to "${targetFolder.name}".`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Move failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <HardDrive className="h-6 w-6 text-sky-400" />
          Intelligent Storage Optimizer
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Cryptographic SHA-256 duplicate detection, similar-file clustering, large/unused file analysis, and safe cleanup workflows. Files are never deleted automatically.
        </p>
      </div>

      {/* Quota & Savings Overview */}
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E] sm:col-span-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-500">Vault Storage Used</span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
              {formatBytes(usedStorageBytes)} / {formatBytes(storageQuotaBytes)}
            </span>
          </div>
          <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400" style={{ width: `${Math.max(1, usedPct)}%` }} />
          </div>
          <div className="mt-1.5 text-[11px] tabular-nums text-slate-500">
            {usedPct.toFixed(2)}% utilized · {formatBytes(Math.max(0, storageQuotaBytes - usedStorageBytes))} free
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <div className="text-xs font-medium text-slate-500">Potential Savings</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatBytes(totalDuplicateSavings)}
          </div>
          <div className="text-[11px] text-slate-500">{duplicateGroups.length} duplicate group(s)</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <div className="text-xs font-medium text-slate-500">Large / Stale Files</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {largeFiles.length} / {staleFiles.length}
          </div>
          <div className="text-[11px] text-slate-500">&ge; 1 MB · &gt; 30d idle</div>
        </div>
      </div>

      {/* Exact SHA-256 Duplicates */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <CopyCheck className="h-4 w-4 text-sky-500" /> Exact Cryptographic Duplicates (SHA-256)
        </h2>
        {duplicateGroups.length === 0 ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> Zero exact duplicate files detected across your active vault.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {duplicateGroups.map((group) => (
              <div key={group.hash} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-[11px] text-slate-500">SHA-256: {group.hash.slice(0, 24)}…</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    Save {formatBytes(group.reclaimBytes)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {group.files.map((file, idx) => (
                    <div key={file.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                      <button
                        onClick={() => onSelectFileDetail(file)}
                        className="min-w-0 flex-1 truncate text-left text-sm font-medium text-slate-900 hover:text-sky-500 dark:text-white"
                      >
                        {file.name}
                        {idx === 0 && (
                          <span className="ml-2 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                            Original
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-3 text-xs">
                        <span className="tabular-nums text-slate-500">{formatBytes(file.sizeBytes)}</span>
                        {idx > 0 && (
                          <button
                            onClick={() => setConfirmTrash(file)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-300/70 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-400 dark:hover:bg-rose-500/10"
                          >
                            <Trash2 className="h-3 w-3" /> Move to Trash
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Similar Filenames + Large Files */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <FileWarning className="h-4 w-4 text-amber-500" /> Large Files (&ge; 1 MB)
          </h2>
          {largeFiles.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">No files over 1 MB currently stored.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {largeFiles.slice(0, 10).map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <button
                    onClick={() => onSelectFileDetail(f)}
                    className="min-w-0 flex-1 truncate text-left font-medium text-slate-900 hover:text-sky-500 dark:text-white"
                  >
                    {f.name}
                  </button>
                  <span className="shrink-0 tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                    {formatBytes(f.sizeBytes)}
                  </span>
                  <button
                    onClick={() => setConfirmTrash(f)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                    aria-label="Move to Trash"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Clock className="h-4 w-4 text-slate-500" /> Unused / Similar Files
          </h2>
          {staleFiles.length === 0 && similarGroups.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">All files are recently active and cleanly named.</p>
          ) : (
            <div className="mt-3 space-y-3">
              {similarGroups.slice(0, 4).map((g) => (
                <div key={g.stem} className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-[#070D24]">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    Similar name cluster: "{g.stem}" ({g.files.length} files)
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {g.files.map((f) => (
                      <button
                        key={f.id}
                        onClick={() => onSelectFileDetail(f)}
                        className="rounded-md bg-white px-2 py-0.5 text-[11px] text-slate-700 shadow-sm hover:text-sky-600 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {f.name}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {staleFiles.slice(0, 5).map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-2 text-xs">
                  <button
                    onClick={() => onSelectFileDetail(f)}
                    className="truncate text-left font-medium text-slate-900 hover:text-sky-500 dark:text-white"
                  >
                    {f.name}
                  </button>
                  <span className="shrink-0 text-slate-500">Last seen {formatRelativeDate(f.lastAccessedAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Intelligent folder organization */}
      {orgSuggestions.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <FolderInput className="h-4 w-4 text-sky-500" /> AI Folder Organization Suggestions
          </h2>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {orgSuggestions.map(({ file, targetFolder }) => (
              <div key={file.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-slate-900 dark:text-white">{file.name}</span>
                  <span className="mx-2 text-slate-400">→</span>
                  <span className="font-semibold text-sky-600 dark:text-sky-400">{targetFolder.name}</span>
                </div>
                <button
                  onClick={() => handleOrganizeMove(file, targetFolder)}
                  disabled={busyId === file.id}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {busyId === file.id ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Apply Move'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal */}
      {confirmTrash && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#0B122E]">
            <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Confirm Move to Trash
              </h3>
            </div>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              Move <strong>{confirmTrash.name}</strong> ({formatBytes(confirmTrash.sizeBytes)}) to Trash? You can still restore it from Trash anytime.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                onClick={() => setConfirmTrash(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmMoveToTrash}
                disabled={busyId === confirmTrash.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {busyId === confirmTrash.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Move to Trash
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
