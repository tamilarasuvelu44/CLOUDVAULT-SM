import React, { useMemo, useState } from 'react';
import {
  Layers,
  Sparkles,
  FileText,
  Loader2,
  Trash2,
  AlertCircle,
  CheckSquare,
  Square,
  BookOpen,
  Clock,
  ArrowUpRight,
} from 'lucide-react';
import type { CrossFileMode, DocumentComparisonRecord, VaultFileRecord } from '../lib/types';
import { authedFetch } from '../lib/apiClient';
import { deleteComparison, saveComparison } from '../lib/intelligenceService';
import { formatRelativeDate } from '../lib/validation';

interface CrossFileViewProps {
  files: VaultFileRecord[];
  comparisons: DocumentComparisonRecord[];
  aiConsent: boolean;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onComparisonCreated: (record: DocumentComparisonRecord) => void;
  onComparisonDeleted: (id: string) => void;
  onNavigateSettings: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const MODES: Array<{ value: CrossFileMode; label: string; description: string }> = [
  { value: 'qa', label: 'Ask Across Files', description: 'Grounded Q&A with citations' },
  { value: 'compare', label: 'Compare Docs', description: 'Side-by-side differences' },
  { value: 'summary', label: 'Combined Summary', description: 'Synthesize into one brief' },
  { value: 'conflicts', label: 'Find Conflicts', description: 'Contradictions & mismatches' },
  { value: 'shared', label: 'Shared Facts', description: 'Common info across files' },
  { value: 'missing', label: 'Missing Gaps', description: 'What is absent or unclear' },
  { value: 'research', label: 'Research Report', description: 'Structured multi-doc report' },
];

const EXAMPLE_PROMPTS = [
  'Compare my selected documents and highlight key differences.',
  'Find all conflicting dates, numbers, or requirements.',
  'Summarize all selected files into one executive brief.',
  'What important information is missing across these files?',
];

export const CrossFileView: React.FC<CrossFileViewProps> = ({
  files,
  comparisons,
  aiConsent,
  onSelectFileDetail,
  onComparisonCreated,
  onComparisonDeleted,
  onNavigateSettings,
  onToast,
}) => {
  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    activeFiles.slice(0, Math.min(3, activeFiles.length)).map((f) => f.id),
  );
  const [mode, setMode] = useState<CrossFileMode>('compare');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeResult, setActiveResult] = useState<DocumentComparisonRecord | null>(comparisons[0] || null);

  const toggleFile = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 10 ? [...prev, id] : prev,
    );
  };

  const handleRun = async () => {
    if (!aiConsent) {
      setError('Enable AI Document Analysis consent in Settings first.');
      return;
    }
    const chosen = activeFiles.filter((f) => selectedIds.includes(f.id));
    if (chosen.length === 0) {
      setError('Select at least one file to analyze.');
      return;
    }
    if (!prompt.trim() && mode === 'qa') {
      setError('Enter a question to ask across your selected files.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const effectivePrompt =
        prompt.trim() ||
        `${MODES.find((m) => m.value === mode)?.label || 'Analyze'} the selected ${chosen.length} documents.`;

      const res = await authedFetch('/api/ai/cross-file', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          prompt: effectivePrompt,
          documents: chosen.map((f) => ({
            id: f.id,
            filename: f.name,
            category: f.aiCategory || f.category,
            summary: f.aiSummary || '',
            excerpt: (f.extractedTextPreview || '').slice(0, 6000),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cross-file analysis failed.');

      const saved = await saveComparison({
        mode,
        prompt: effectivePrompt,
        fileIds: chosen.map((f) => f.id),
        fileNames: chosen.map((f) => f.name),
        answer: data.answer || '',
        highlights: Array.isArray(data.highlights) ? data.highlights : [],
        citations: Array.isArray(data.citations) ? data.citations : [],
      });
      onComparisonCreated(saved);
      setActiveResult(saved);
      onToast('Cross-file intelligence report saved.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cross-file request failed.';
      setError(msg);
      onToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteComparison(id);
      onComparisonDeleted(id);
      if (activeResult?.id === id) setActiveResult(null);
      onToast('Report removed.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <Layers className="h-6 w-6 text-sky-400" />
          Cross-File Intelligence
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Compare documents, detect conflicts, synthesize reports, and ask grounded questions with source citations across up to 10 files.
        </p>
      </div>

      {!aiConsent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Enable AI consent in Settings to run Cross-File Intelligence.</span>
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
        {/* Left: File selection + history */}
        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Select Files</h2>
              <span className="text-xs font-medium tabular-nums text-sky-600 dark:text-sky-400">
                {selectedIds.length}/10 selected
              </span>
            </div>
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {activeFiles.map((file) => {
                const checked = selectedIds.includes(file.id);
                return (
                  <button
                    key={file.id}
                    onClick={() => toggleFile(file.id)}
                    className={`flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-left text-sm transition ${
                      checked
                        ? 'border-sky-500/50 bg-sky-50 dark:border-sky-500/40 dark:bg-sky-500/10'
                        : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="h-4 w-4 shrink-0 text-sky-500" />
                    ) : (
                      <Square className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-slate-900 dark:text-white">{file.name}</div>
                      <div className="truncate text-[11px] text-slate-500">
                        {file.extractedTextPreview || file.aiSummary ? 'Text indexed' : 'Metadata only (run AI Intelligence first)'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
            <h2 className="mb-2.5 text-sm font-semibold text-slate-900 dark:text-white">Saved Reports</h2>
            {comparisons.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">No cross-file reports saved yet.</p>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {comparisons.map((cmp) => (
                  <div
                    key={cmp.id}
                    className={`rounded-xl border p-3 transition ${
                      activeResult?.id === cmp.id
                        ? 'border-sky-500/50 bg-sky-50/70 dark:bg-sky-500/10'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        onClick={() => setActiveResult(cmp)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-600 dark:text-sky-400">
                          {MODES.find((m) => m.value === cmp.mode)?.label || cmp.mode}
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-slate-900 dark:text-white">
                          {cmp.prompt}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-500">
                          <Clock className="h-3 w-3" /> {formatRelativeDate(cmp.createdAt)} · {cmp.fileIds.length} files
                        </div>
                      </button>
                      <button
                        onClick={() => handleDelete(cmp.id)}
                        aria-label="Delete report"
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Mode + Prompt + Grounded Answer */}
        <div className="space-y-5 lg:col-span-8">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
            <div className="flex flex-wrap gap-2">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  onClick={() => setMode(m.value)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    mode === m.value
                      ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                  title={m.description}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="mt-4">
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder='Ask anything across selected files (e.g., "Compare these project reports and find conflicting deadlines")'
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
              />
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {EXAMPLE_PROMPTS.map((ex) => (
                <button
                  key={ex}
                  onClick={() => setPrompt(ex)}
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  {ex}
                </button>
              ))}
            </div>

            {error && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                {error}
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Strictly grounded in selected file summaries & extracted text.
              </span>
              <button
                onClick={handleRun}
                disabled={loading || selectedIds.length === 0 || !aiConsent}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                Run Cross-File Analysis
              </button>
            </div>
          </div>

          {activeResult ? (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wide text-sky-600 dark:text-sky-400">
                    {MODES.find((m) => m.value === activeResult.mode)?.label || activeResult.mode}
                  </span>
                  <h3 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                    {activeResult.prompt}
                  </h3>
                </div>
                <span className="text-xs text-slate-500">{activeResult.fileNames.length} source files</span>
              </div>

              <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {activeResult.answer}
              </div>

              {activeResult.highlights.length > 0 && (
                <div className="rounded-xl bg-slate-50 p-4 dark:bg-[#070D24]">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Key Findings</h4>
                  <ul className="mt-2 space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                    {activeResult.highlights.map((h, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {activeResult.citations.length > 0 && (
                <div>
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <BookOpen className="h-3.5 w-3.5" /> Source Citations
                  </h4>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {activeResult.citations.map((c, idx) => {
                      const sourceFile = activeFiles.find((f) => f.id === c.fileId);
                      return (
                        <div
                          key={`${c.fileId}-${idx}`}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#070D24]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                              <FileText className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                              <span className="truncate">{c.filename}</span>
                            </span>
                            {sourceFile && (
                              <button
                                onClick={() => onSelectFileDetail(sourceFile)}
                                className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-sky-600 hover:underline dark:text-sky-400"
                              >
                                Open <ArrowUpRight className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          {c.excerpt && (
                            <p className="mt-1.5 line-clamp-3 text-xs italic text-slate-600 dark:text-slate-400">
                              "{c.excerpt}"
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-center dark:border-slate-700 dark:bg-[#0B122E]">
              <Layers className="h-9 w-9 text-slate-400" />
              <p className="mt-3 text-sm text-slate-500">
                Select files on the left and run an analysis to see grounded multi-document insights.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
