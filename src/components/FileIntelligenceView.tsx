import React, { useMemo, useState } from 'react';
import {
  Brain,
  Sparkles,
  FileText,
  Tag,
  Users,
  Building2,
  Calendar,
  DollarSign,
  MapPin,
  Clock,
  FolderInput,
  Loader2,
  Lock,
  Globe,
  Link2,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
} from 'lucide-react';
import type { FileIntelligenceRecord, FolderRecord, VaultFileRecord } from '../lib/types';
import { runFileIntelligenceAnalysis } from '../lib/intelligenceService';
import { moveFile } from '../lib/vaultService';
import { formatBytes, formatRelativeDate } from '../lib/validation';

interface FileIntelligenceViewProps {
  files: VaultFileRecord[];
  folders: FolderRecord[];
  intelligenceRecords: FileIntelligenceRecord[];
  aiConsent: boolean;
  initialFileId?: string | null;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onRecordUpdated: (record: FileIntelligenceRecord) => void;
  onNavigateSettings: () => void;
  onRefreshWorkspace: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const FileIntelligenceView: React.FC<FileIntelligenceViewProps> = ({
  files,
  folders,
  intelligenceRecords,
  aiConsent,
  initialFileId,
  onSelectFileDetail,
  onRecordUpdated,
  onNavigateSettings,
  onRefreshWorkspace,
  onToast,
}) => {
  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const [selectedFileId, setSelectedFileId] = useState<string>(
    initialFileId && activeFiles.some((f) => f.id === initialFileId)
      ? initialFileId
      : activeFiles[0]?.id || '',
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [movingFolder, setMovingFolder] = useState(false);

  const intelByFile = useMemo(() => {
    const map = new Map<string, FileIntelligenceRecord>();
    intelligenceRecords.forEach((r) => map.set(r.fileId, r));
    return map;
  }, [intelligenceRecords]);

  const filteredFiles = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return activeFiles;
    return activeFiles.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.aiCategory.toLowerCase().includes(q) ||
        (intelByFile.get(f.id)?.documentType || '').toLowerCase().includes(q),
    );
  }, [activeFiles, searchTerm, intelByFile]);

  const selectedFile = activeFiles.find((f) => f.id === selectedFileId) || activeFiles[0] || null;
  const selectedIntel = selectedFile ? intelByFile.get(selectedFile.id) || null : null;

  // Smart recommendations based on shared topics, tags, people, or organizations
  const relatedFiles = useMemo(() => {
    if (!selectedFile || !selectedIntel) return [];
    const baseTokens = new Set(
      [
        ...selectedIntel.topics,
        ...selectedIntel.tags,
        ...selectedIntel.people,
        ...selectedIntel.organizations,
      ].map((t) => t.toLowerCase()),
    );
    if (baseTokens.size === 0) return [];
    return activeFiles
      .filter((f) => f.id !== selectedFile.id)
      .map((f) => {
        const other = intelByFile.get(f.id);
        const otherTokens = other
          ? [...other.topics, ...other.tags, ...other.people, ...other.organizations]
          : [...f.aiKeywords];
        const shared = Array.from(
          new Set(otherTokens.filter((t) => baseTokens.has(t.toLowerCase()))),
        );
        return { file: f, shared, score: shared.length };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }, [selectedFile, selectedIntel, activeFiles, intelByFile]);

  const handleAnalyze = async () => {
    if (!selectedFile) return;
    if (!aiConsent) {
      setError('Enable AI Document Analysis consent in Settings before running File Intelligence.');
      return;
    }
    if (selectedFile.isEncrypted && !passphrase.trim()) {
      setError('This file is AES-256-GCM encrypted. Enter its decryption passphrase to analyze.');
      return;
    }
    setAnalyzing(true);
    setError('');
    try {
      const rec = await runFileIntelligenceAnalysis(
        selectedFile,
        selectedFile.isEncrypted ? passphrase.trim() : undefined,
      );
      onRecordUpdated(rec);
      onRefreshWorkspace();
      setPassphrase('');
      onToast(`Intelligence report generated for "${selectedFile.name}".`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Analysis failed.';
      setError(msg);
      onToast(msg, 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleApplySuggestedFolder = async () => {
    if (!selectedFile || !selectedIntel?.suggestedFolder) return;
    const match = folders.find(
      (fld) => !fld.isTrashed && fld.name.toLowerCase() === selectedIntel.suggestedFolder.toLowerCase(),
    );
    if (!match) {
      onToast(`Create a folder named "${selectedIntel.suggestedFolder}" first to auto-move.`, 'info');
      return;
    }
    setMovingFolder(true);
    try {
      await moveFile(selectedFile.id, match.id, selectedFile.name);
      onRefreshWorkspace();
      onToast(`Moved "${selectedFile.name}" into "${match.name}".`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not move file.', 'error');
    } finally {
      setMovingFolder(false);
    }
  };

  const analyzedCount = activeFiles.filter((f) => intelByFile.has(f.id)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Brain className="h-6 w-6 text-sky-400" />
            AI File Intelligence
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Automatic classification, entity extraction, key points, metadata generation, and smart file recommendations.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 dark:border-slate-800 dark:bg-[#0B122E]">
            <span className="text-slate-500 dark:text-slate-400">Analyzed:</span>{' '}
            <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
              {analyzedCount}/{activeFiles.length}
            </span>
          </div>
        </div>
      </div>

      {!aiConsent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>AI Document Analysis consent is turned off. Enable it in Settings to extract intelligence reports.</span>
          </div>
          <button
            onClick={onNavigateSettings}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
          >
            Open Settings
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: File picker */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E] lg:col-span-4">
          <div className="mb-3">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter vault files..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
            />
          </div>
          <div className="max-h-[540px] space-y-1.5 overflow-y-auto pr-1">
            {filteredFiles.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">No active files match.</p>
            ) : (
              filteredFiles.map((file) => {
                const intel = intelByFile.get(file.id);
                const active = selectedFile?.id === file.id;
                return (
                  <button
                    key={file.id}
                    onClick={() => {
                      setSelectedFileId(file.id);
                      setError('');
                    }}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-sky-500/60 bg-sky-50 dark:border-sky-500/50 dark:bg-sky-500/10'
                        : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FileText className="h-4 w-4 shrink-0 text-sky-500" />
                        <span className="truncate text-sm font-medium text-slate-900 dark:text-white">
                          {file.name}
                        </span>
                      </div>
                      {intel ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                      ) : file.isEncrypted ? (
                        <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">{intel ? intel.documentType : file.category}</span>
                      <span className="tabular-nums">{formatBytes(file.sizeBytes)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Report panel */}
        <div className="space-y-5 lg:col-span-8">
          {!selectedFile ? (
            <div className="flex h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-center dark:border-slate-700 dark:bg-[#0B122E]">
              <Brain className="h-10 w-10 text-slate-400" />
              <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                Upload a file to generate an AI intelligence report.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-lg font-bold text-slate-900 dark:text-white">
                      {selectedFile.name}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                      <span className="tabular-nums">{formatBytes(selectedFile.sizeBytes)}</span>
                      <span>{selectedFile.mimeType}</span>
                      {selectedFile.isEncrypted && (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                          <Lock className="h-3 w-3" /> AES-256-GCM
                        </span>
                      )}
                      {selectedIntel?.updatedAt && (
                        <span>Analyzed {formatRelativeDate(selectedIntel.updatedAt)}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => onSelectFileDetail(selectedFile)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Open File <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={handleAnalyze}
                      disabled={analyzing || !aiConsent}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      {selectedIntel ? 'Re-Analyze File' : 'Generate Intelligence Report'}
                    </button>
                  </div>
                </div>

                {selectedFile.isEncrypted && (
                  <div className="mt-4">
                    <input
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="Enter AES-256-GCM passphrase to unlock for analysis"
                      className="w-full rounded-xl border border-amber-300/70 bg-amber-50/50 px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-amber-500 focus:outline-none dark:border-amber-500/40 dark:bg-[#070D24] dark:text-white sm:max-w-md"
                    />
                  </div>
                )}

                {error && (
                  <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                    {error}
                  </div>
                )}
              </div>

              {selectedIntel ? (
                <div className="space-y-5">
                  {/* Metadata summary strip */}
                  <div className="grid gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0B122E]">
                      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Document Type</div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{selectedIntel.documentType}</div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0B122E]">
                      <div className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                        <Globe className="h-3 w-3" /> Language
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{selectedIntel.language}</div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0B122E]">
                      <div className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                        <Clock className="h-3 w-3" /> Reading Time
                      </div>
                      <div className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                        {selectedIntel.readingTimeMinutes || 1} min
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0B122E]">
                      <div className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                        <FolderInput className="h-3 w-3" /> Suggested Folder
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-sky-600 dark:text-sky-400">
                          {selectedIntel.suggestedFolder || 'Documents'}
                        </span>
                        <button
                          onClick={handleApplySuggestedFolder}
                          disabled={movingFolder}
                          className="shrink-0 text-[11px] font-semibold text-blue-600 hover:underline dark:text-sky-400"
                        >
                          Move
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Summary & Key points */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Executive Summary</h3>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {selectedIntel.summary || 'No summary extracted.'}
                    </p>

                    {selectedIntel.keyPoints.length > 0 && (
                      <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Key Points</h4>
                        <ul className="mt-2.5 space-y-2">
                          {selectedIntel.keyPoints.map((pt, i) => (
                            <li key={i} className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Topics, Tags & Entities */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
                      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                        <Tag className="h-4 w-4 text-sky-500" /> Topics & Auto-Tags
                      </h3>
                      <div className="mt-3 space-y-3">
                        <div>
                          <div className="text-[11px] uppercase tracking-wide text-slate-500">Topics</div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {selectedIntel.topics.length ? selectedIntel.topics.map((t) => (
                              <span key={t} className="rounded-lg bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300">
                                {t}
                              </span>
                            )) : <span className="text-xs text-slate-400">None detected</span>}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase tracking-wide text-slate-500">Tags</div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {selectedIntel.tags.length ? selectedIntel.tags.map((t) => (
                              <span key={t} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                #{t}
                              </span>
                            )) : <span className="text-xs text-slate-400">None detected</span>}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Extracted Entities</h3>
                      <div className="mt-3 space-y-2.5 text-xs">
                        <EntityRow icon={Users} label="People" items={selectedIntel.people} />
                        <EntityRow icon={Building2} label="Organizations" items={selectedIntel.organizations} />
                        <EntityRow icon={Calendar} label="Dates" items={selectedIntel.dates} />
                        <EntityRow icon={DollarSign} label="Amounts" items={selectedIntel.amounts} />
                        <EntityRow icon={MapPin} label="Locations" items={selectedIntel.locations} />
                      </div>
                    </div>
                  </div>

                  {/* Related file recommendations */}
                  {relatedFiles.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
                      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                        <Link2 className="h-4 w-4 text-sky-500" /> Intelligent File Recommendations
                      </h3>
                      <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                        {relatedFiles.map(({ file, shared }) => (
                          <div key={file.id} className="flex items-center justify-between gap-3 py-2.5">
                            <div className="min-w-0">
                              <button
                                onClick={() => setSelectedFileId(file.id)}
                                className="truncate text-sm font-medium text-slate-900 hover:text-sky-500 dark:text-white"
                              >
                                {file.name}
                              </button>
                              <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                                Shared: {shared.slice(0, 4).join(', ')}
                              </div>
                            </div>
                            <button
                              onClick={() => onSelectFileDetail(file)}
                              className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              View
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 text-center dark:border-slate-700 dark:bg-[#0B122E]">
                  <Sparkles className="h-9 w-9 text-sky-500" />
                  <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                    No intelligence report yet
                  </h3>
                  <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                    Run AI File Intelligence to classify this document, extract named entities, summarize key points, and discover related files across your vault.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const EntityRow: React.FC<{ icon: React.FC<{ className?: string }>; label: string; items: string[] }> = ({
  icon: Icon,
  label,
  items,
}) => (
  <div className="flex items-start gap-2.5">
    <span className="flex w-28 shrink-0 items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
      <Icon className="h-3.5 w-3.5 text-sky-500" /> {label}
    </span>
    <span className="text-slate-800 dark:text-slate-200">
      {items.length > 0 ? items.join(', ') : <span className="text-slate-400">—</span>}
    </span>
  </div>
);
