import React, { useMemo, useRef, useState } from 'react';
import {
  ScanText,
  Upload,
  Loader2,
  Download,
  Copy,
  Save,
  Trash2,
  Table2,
  FileText,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import type { OcrResultRecord, VaultFileRecord } from '../lib/types';
import { authedFetch } from '../lib/apiClient';
import { bytesToBase64 } from '../lib/crypto';
import { deleteOcrResult, saveOcrResult, updateOcrResultText } from '../lib/intelligenceService';
import { loadFileBytes } from '../lib/vaultService';
import { formatRelativeDate } from '../lib/validation';

interface OcrStudioViewProps {
  files: VaultFileRecord[];
  ocrResults: OcrResultRecord[];
  aiConsent: boolean;
  initialFileId?: string | null;
  onRefreshWorkspace: () => void;
  onNavigateSettings: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const LANGUAGES = ['Auto-detect', 'English', 'Tamil', 'Hindi', 'Spanish', 'French', 'German', 'Arabic', 'Chinese', 'Japanese'];

export const OcrStudioView: React.FC<OcrStudioViewProps> = ({
  files,
  ocrResults,
  aiConsent,
  initialFileId,
  onRefreshWorkspace,
  onNavigateSettings,
  onToast,
}) => {
  const ocrCandidates = useMemo(
    () =>
      files.filter(
        (f) => !f.isTrashed && !f.isEncrypted && (f.mimeType.startsWith('image/') || f.mimeType === 'application/pdf'),
      ),
    [files],
  );
  const [selectedFileId, setSelectedFileId] = useState<string>(
    initialFileId && ocrCandidates.some((f) => f.id === initialFileId)
      ? initialFileId
      : ocrCandidates[0]?.id || '',
  );
  const [languageHint, setLanguageHint] = useState('Auto-detect');
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [activeId, setActiveId] = useState<string>(ocrResults[0]?.id || '');
  const [editText, setEditText] = useState(ocrResults[0]?.extractedText || '');
  const [editTables, setEditTables] = useState(ocrResults[0]?.tablesMarkdown || '');
  const [editSummary, setEditSummary] = useState(ocrResults[0]?.summary || '');
  const [contentTab, setContentTab] = useState<'text' | 'tables' | 'summary'>('text');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeResult = ocrResults.find((r) => r.id === activeId) || null;

  const selectResult = (rec: OcrResultRecord) => {
    setActiveId(rec.id);
    setEditText(rec.extractedText);
    setEditTables(rec.tablesMarkdown);
    setEditSummary(rec.summary);
    setError('');
  };

  const runOcr = async (params: { fileId: string; filename: string; mimeType: string; base64Data: string }) => {
    if (!aiConsent) {
      setError('Enable AI Document Analysis consent in Settings to use OCR Studio.');
      return;
    }
    setExtracting(true);
    setError('');
    try {
      const res = await authedFetch('/api/ai/ocr', {
        method: 'POST',
        body: JSON.stringify({
          filename: params.filename,
          mimeType: params.mimeType,
          base64Data: params.base64Data,
          languageHint,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'OCR extraction failed.');

      const saved = await saveOcrResult({
        fileId: params.fileId,
        filename: params.filename,
        language: data.language || languageHint,
        confidence: data.confidence || 'medium',
        extractedText: data.extractedText || '',
        tablesMarkdown: data.tablesMarkdown || '',
        summary: data.summary || '',
        status: 'completed',
      });
      selectResult(saved);
      onRefreshWorkspace();
      onToast(`OCR completed for "${params.filename}".`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OCR processing failed.';
      setError(msg);
      onToast(msg, 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleExtractVaultFile = async () => {
    const file = ocrCandidates.find((f) => f.id === selectedFileId);
    if (!file) return;
    setError('');
    try {
      const { bytes } = await loadFileBytes(file);
      if (bytes.length > 6 * 1024 * 1024) {
        throw new Error('File is too large for OCR (max 6 MB).');
      }
      await runOcr({
        fileId: file.id,
        filename: file.name,
        mimeType: file.mimeType,
        base64Data: bytesToBase64(bytes),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load vault file.';
      setError(msg);
      onToast(msg, 'error');
    }
  };

  const handleUploadLocal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const local = e.target.files?.[0];
    if (!local) return;
    if (local.size > 6 * 1024 * 1024) {
      setError('Local image/PDF must be under 6 MB.');
      return;
    }
    const bytes = new Uint8Array(await local.arrayBuffer());
    await runOcr({
      fileId: 'local_upload',
      filename: local.name,
      mimeType: local.type || 'image/png',
      base64Data: bytesToBase64(bytes),
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSaveEdits = async () => {
    if (!activeResult) return;
    setSaving(true);
    try {
      await updateOcrResultText(activeResult.id, editText, editTables, editSummary);
      onRefreshWorkspace();
      onToast('Extracted text saved to vault history.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = (format: 'txt' | 'md' | 'json') => {
    if (!activeResult) return;
    let body = editText;
    let mime = 'text/plain;charset=utf-8';
    if (format === 'md') {
      body = `# OCR Extract: ${activeResult.filename}\n\n## Summary\n${editSummary}\n\n## Extracted Text\n${editText}\n\n${editTables ? `## Extracted Tables\n${editTables}\n` : ''}`;
      mime = 'text/markdown;charset=utf-8';
    } else if (format === 'json') {
      body = JSON.stringify(
        {
          filename: activeResult.filename,
          language: activeResult.language,
          confidence: activeResult.confidence,
          summary: editSummary,
          extractedText: editText,
          tablesMarkdown: editTables,
        },
        null,
        2,
      );
      mime = 'application/json;charset=utf-8';
    }
    const blob = new Blob([body], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeResult.filename.replace(/\.[^.]+$/, '')}-ocr.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteOcrResult(id);
      if (activeId === id) {
        setActiveId('');
        setEditText('');
        setEditTables('');
        setEditSummary('');
      }
      onRefreshWorkspace();
      onToast('OCR record deleted.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <ScanText className="h-6 w-6 text-sky-400" />
          OCR Studio
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Extract text, tables, and AI summaries from images, screenshots, and scanned PDFs in multiple languages.
        </p>
      </div>

      {!aiConsent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Enable AI Document Analysis consent in Settings to run OCR extraction.</span>
          </div>
          <button
            onClick={onNavigateSettings}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
          >
            Open Settings
          </button>
        </div>
      )}

      {/* Extraction Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
        <select
          value={selectedFileId}
          onChange={(e) => setSelectedFileId(e.target.value)}
          className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
        >
          {ocrCandidates.length === 0 ? (
            <option value="">No unencrypted images or PDFs in vault</option>
          ) : (
            ocrCandidates.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))
          )}
        </select>

        <select
          value={languageHint}
          onChange={(e) => setLanguageHint(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
        >
          {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>

        <button
          onClick={handleExtractVaultFile}
          disabled={extracting || !selectedFileId || !aiConsent}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
        >
          {extracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          Extract from Vault
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={handleUploadLocal}
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={extracting || !aiConsent}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Upload className="h-3.5 w-3.5" /> Local Image/PDF
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* History */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E] lg:col-span-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
            Extractions ({ocrResults.length})
          </h2>
          {ocrResults.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">No OCR extractions yet.</p>
          ) : (
            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {ocrResults.map((rec) => (
                <div
                  key={rec.id}
                  className={`rounded-xl border p-3 transition ${
                    activeId === rec.id
                      ? 'border-sky-500/60 bg-sky-50/70 dark:bg-sky-500/10'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button onClick={() => selectResult(rec)} className="min-w-0 flex-1 text-left">
                      <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {rec.filename}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-500">
                        <span>{rec.language}</span>
                        <span>·</span>
                        <span className="capitalize">{rec.confidence} conf.</span>
                        <span>·</span>
                        <span>{formatRelativeDate(rec.createdAt)}</span>
                      </div>
                    </button>
                    <button
                      onClick={() => handleDelete(rec.id)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                      aria-label="Delete OCR result"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Editor */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] lg:col-span-8">
          {!activeResult ? (
            <div className="flex h-72 flex-col items-center justify-center text-center text-slate-500">
              <ScanText className="h-10 w-10 text-slate-400" />
              <p className="mt-3 text-sm">Select an image or scanned PDF above to extract editable text and tables.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{activeResult.filename}</h3>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                    <span>Language: {activeResult.language}</span>
                    <span>·</span>
                    <span className={`font-semibold capitalize ${
                      activeResult.confidence === 'high'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : activeResult.confidence === 'medium'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }`}>
                      {activeResult.confidence} confidence
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(editText);
                      onToast('Copied extracted text.', 'info');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </button>
                  <button
                    onClick={() => handleExport('txt')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" /> .txt
                  </button>
                  <button
                    onClick={() => handleExport('md')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    .md
                  </button>
                  <button
                    onClick={() => handleExport('json')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    .json
                  </button>
                  <button
                    onClick={handleSaveEdits}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save
                  </button>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => setContentTab('text')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    contentTab === 'text'
                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" /> Extracted Text
                </button>
                <button
                  onClick={() => setContentTab('tables')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    contentTab === 'tables'
                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" /> Tables (Markdown)
                </button>
                <button
                  onClick={() => setContentTab('summary')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    contentTab === 'summary'
                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" /> AI Summary
                </button>
              </div>

              {contentTab === 'text' && (
                <textarea
                  rows={14}
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-slate-100"
                />
              )}
              {contentTab === 'tables' && (
                <textarea
                  rows={12}
                  value={editTables}
                  onChange={(e) => setEditTables(e.target.value)}
                  placeholder="No structured tables detected in this document."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-slate-100"
                />
              )}
              {contentTab === 'summary' && (
                <textarea
                  rows={8}
                  value={editSummary}
                  onChange={(e) => setEditSummary(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-slate-100"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
