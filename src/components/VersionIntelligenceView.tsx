import React, { useEffect, useMemo, useState } from 'react';
import {
  GitCompare,
  History,
  RotateCcw,
  Sparkles,
  Loader2,
  Clock,
  User,
  FileText,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { reassembleBase64Chunks } from '../lib/crypto';
import { computeLineDiff, type DiffResult } from '../lib/diff';
import { authedFetch } from '../lib/apiClient';
import { listFileVersions, loadFileBytes, restoreFileVersion } from '../lib/vaultService';
import type { FileVersionRecord, VaultFileRecord } from '../lib/types';
import { formatBytes, formatRelativeDate } from '../lib/validation';

interface VersionIntelligenceViewProps {
  files: VaultFileRecord[];
  aiConsent: boolean;
  initialFileId?: string | null;
  onRefreshWorkspace: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const VersionIntelligenceView: React.FC<VersionIntelligenceViewProps> = ({
  files,
  aiConsent,
  initialFileId,
  onRefreshWorkspace,
  onToast,
}) => {
  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const [selectedFileId, setSelectedFileId] = useState<string>(
    initialFileId && activeFiles.some((f) => f.id === initialFileId)
      ? initialFileId
      : activeFiles.find((f) => f.versionNumber > 1)?.id || activeFiles[0]?.id || '',
  );
  const [versions, setVersions] = useState<FileVersionRecord[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [oldVersionId, setOldVersionId] = useState<string>('');
  const [diffResult, setDiffResult] = useState<DiffResult | null>(null);
  const [comparing, setComparing] = useState(false);
  const [aiSummary, setAiSummary] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const selectedFile = activeFiles.find((f) => f.id === selectedFileId) || null;

  useEffect(() => {
    if (!selectedFile) {
      setVersions([]);
      setOldVersionId('');
      setDiffResult(null);
      return;
    }
    let mounted = true;
    setLoadingVersions(true);
    setDiffResult(null);
    setAiSummary('');
    listFileVersions(selectedFile.id)
      .then((list) => {
        if (!mounted) return;
        setVersions(list);
        setOldVersionId(list[0]?.id || '');
      })
      .catch(() => {
        if (mounted) setVersions([]);
      })
      .finally(() => {
        if (mounted) setLoadingVersions(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedFile?.id]);

  const readVersionText = async (file: VaultFileRecord, version: FileVersionRecord): Promise<string> => {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Sign in required.');
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'files', file.id, 'versions', version.id, 'chunks'),
        where('ownerId', '==', uid),
        orderBy('index', 'asc'),
        limit(32),
      ),
    );
    const ordered = snap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index)
      .map((d) => d.data);
    const bytes = reassembleBase64Chunks(ordered);
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  };

  const handleCompare = async () => {
    if (!selectedFile || !oldVersionId) return;
    const oldVer = versions.find((v) => v.id === oldVersionId);
    if (!oldVer) return;
    if (selectedFile.isEncrypted || oldVer.isEncrypted) {
      onToast('Line-level text diff supports unencrypted text/code/markdown versions.', 'info');
      return;
    }
    setComparing(true);
    setAiSummary('');
    try {
      const [oldText, currentData] = await Promise.all([
        readVersionText(selectedFile, oldVer),
        loadFileBytes(selectedFile),
      ]);
      const newText = new TextDecoder('utf-8', { fatal: false }).decode(currentData.bytes);
      const result = computeLineDiff(oldText, newText);
      setDiffResult(result);

      if (aiConsent) {
        setSummarizing(true);
        try {
          const res = await authedFetch('/api/ai/version-diff', {
            method: 'POST',
            body: JSON.stringify({
              filename: selectedFile.name,
              oldLabel: `v${oldVer.versionNumber}`,
              newLabel: `v${selectedFile.versionNumber} (Current)`,
              oldText: oldText.slice(0, 12000),
              newText: newText.slice(0, 12000),
            }),
          });
          const data = await res.json();
          if (res.ok && data.summary) setAiSummary(data.summary);
        } catch {
          // Diff still shown cleanly even if AI summary fails
        } finally {
          setSummarizing(false);
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to compare versions.', 'error');
    } finally {
      setComparing(false);
    }
  };

  const handleRestore = async (ver: FileVersionRecord) => {
    if (!selectedFile) return;
    setRestoringId(ver.id);
    try {
      const nextNum = await restoreFileVersion(selectedFile, ver);
      onRefreshWorkspace();
      onToast(`Restored v${ver.versionNumber} safely as v${nextNum}. Previous version archived.`, 'success');
      const updated = await listFileVersions(selectedFile.id);
      setVersions(updated);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Restore failed.', 'error');
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <GitCompare className="h-6 w-6 text-sky-400" />
          AI Version Intelligence
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Inspect immutable version timelines, compare added/removed/modified lines, summarize changes with AI, and restore previous versions non-destructively.
        </p>
      </div>

      {/* File picker */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
        <select
          value={selectedFileId}
          onChange={(e) => setSelectedFileId(e.target.value)}
          className="min-w-[240px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
        >
          {activeFiles.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} (v{f.versionNumber})
            </option>
          ))}
        </select>

        {versions.length > 0 && (
          <>
            <select
              value={oldVersionId}
              onChange={(e) => setOldVersionId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  Compare v{v.versionNumber} → Current
                </option>
              ))}
            </select>
            <button
              onClick={handleCompare}
              disabled={comparing || !oldVersionId}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {comparing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitCompare className="h-3.5 w-3.5" />}
              Compare & Summarize
            </button>
          </>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Timeline */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E] lg:col-span-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <History className="h-4 w-4 text-sky-500" /> Version Timeline
          </h2>

          {selectedFile && (
            <div className="mb-3 rounded-xl border border-sky-500/40 bg-sky-50 p-3 dark:bg-sky-500/10">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-sky-700 dark:text-sky-300">
                  v{selectedFile.versionNumber} · Current Active
                </span>
                <span className="text-[11px] tabular-nums text-slate-500">{formatBytes(selectedFile.sizeBytes)}</span>
              </div>
              <div className="mt-1 truncate font-mono text-[10px] text-slate-500">
                {selectedFile.checksumSha256.slice(0, 20)}…
              </div>
            </div>
          )}

          {loadingVersions ? (
            <div className="flex items-center justify-center py-10 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : versions.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No archived versions yet. Upload a new version from the file drawer to start version tracking.
            </p>
          ) : (
            <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
              {versions.map((v) => (
                <div
                  key={v.id}
                  className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Version {v.versionNumber}
                    </span>
                    <button
                      onClick={() => handleRestore(v)}
                      disabled={restoringId === v.id}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-sky-500 hover:text-white dark:bg-slate-800 dark:text-slate-200"
                    >
                      {restoringId === v.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                      Restore
                    </button>
                  </div>
                  {v.note && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{v.note}</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                    <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {formatRelativeDate(v.createdAt)}</span>
                    <span className="inline-flex items-center gap-1 truncate"><User className="h-3 w-3" /> {v.uploadedByEmail || 'Owner'}</span>
                    <span className="tabular-nums">{formatBytes(v.sizeBytes)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Diff viewer */}
        <div className="space-y-4 lg:col-span-8">
          {(summarizing || aiSummary) && (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-500/30 dark:bg-sky-500/10">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-700 dark:text-sky-300">
                <Sparkles className="h-3.5 w-3.5" /> AI Version Change Summary
              </div>
              {summarizing ? (
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Summarizing differences...
                </div>
              ) : (
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800 dark:text-slate-200">{aiSummary}</p>
              )}
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B122E]">
            {!diffResult ? (
              <div className="flex h-72 flex-col items-center justify-center px-6 text-center text-slate-500">
                <FileText className="h-10 w-10 text-slate-400" />
                <p className="mt-3 text-sm">
                  Choose an archived version and click <strong>Compare & Summarize</strong> to highlight added, removed, and modified lines.
                </p>
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    +{diffResult.addedCount} added
                  </span>
                  <span className="font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                    −{diffResult.removedCount} removed
                  </span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                    ~{diffResult.modifiedCount} modified
                  </span>
                  <span className="text-slate-500 tabular-nums">
                    {diffResult.unchangedCount} unchanged
                  </span>
                </div>
                <div className="max-h-[460px] overflow-auto font-mono text-xs">
                  {diffResult.lines.map((line, i) => {
                    if (line.type === 'added') {
                      return (
                        <div key={i} className="flex bg-emerald-500/10 text-emerald-800 dark:text-emerald-200">
                          <span className="w-10 shrink-0 select-none border-r border-slate-200 px-2 py-0.5 text-right text-[10px] opacity-60 dark:border-slate-800">+</span>
                          <span className="w-10 shrink-0 select-none px-2 py-0.5 text-right text-[10px] opacity-60">{line.newLineNo}</span>
                          <pre className="flex-1 whitespace-pre-wrap break-all px-3 py-0.5">{line.text || ' '}</pre>
                        </div>
                      );
                    }
                    if (line.type === 'removed') {
                      return (
                        <div key={i} className="flex bg-rose-500/10 text-rose-800 dark:text-rose-200">
                          <span className="w-10 shrink-0 select-none border-r border-slate-200 px-2 py-0.5 text-right text-[10px] opacity-60 dark:border-slate-800">{line.oldLineNo}</span>
                          <span className="w-10 shrink-0 select-none px-2 py-0.5 text-right text-[10px] opacity-60">−</span>
                          <pre className="flex-1 whitespace-pre-wrap break-all px-3 py-0.5">{line.text || ' '}</pre>
                        </div>
                      );
                    }
                    if (line.type === 'modified') {
                      return (
                        <div key={i} className="border-l-2 border-amber-500 bg-amber-500/10">
                          <div className="flex text-rose-700/90 dark:text-rose-300/90">
                            <span className="w-10 shrink-0 px-2 py-0.5 text-right text-[10px] opacity-60">{line.oldLineNo}</span>
                            <span className="w-10 shrink-0 px-2 py-0.5 text-right text-[10px] opacity-60">~</span>
                            <pre className="flex-1 whitespace-pre-wrap break-all px-3 py-0.5 line-through">{line.oldText || ' '}</pre>
                          </div>
                          <div className="flex text-emerald-700 dark:text-emerald-300">
                            <span className="w-10 shrink-0 px-2 py-0.5 text-right text-[10px] opacity-60" />
                            <span className="w-10 shrink-0 px-2 py-0.5 text-right text-[10px] opacity-60">{line.newLineNo}</span>
                            <pre className="flex-1 whitespace-pre-wrap break-all px-3 py-0.5">{line.newText || ' '}</pre>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={i} className="flex text-slate-600 dark:text-slate-400">
                        <span className="w-10 shrink-0 border-r border-slate-200 px-2 py-0.5 text-right text-[10px] opacity-50 dark:border-slate-800">{line.oldLineNo}</span>
                        <span className="w-10 shrink-0 px-2 py-0.5 text-right text-[10px] opacity-50">{line.newLineNo}</span>
                        <pre className="flex-1 whitespace-pre-wrap break-all px-3 py-0.5">{line.text || ' '}</pre>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
