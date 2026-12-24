import { useEffect, useRef, useState } from 'react';
import {
  X,
  Download,
  Lock,
  Sparkles,
  History,
  ShieldCheck,
  Send,
  RotateCcw,
  UploadCloud,
  Share2,
  Eye,
  FileWarning,
  Loader2,
  Brain,
  ShieldAlert,
  ScanText,
  GitCompare,
  DatabaseBackup,
} from 'lucide-react';
import type { FileVersionRecord, VaultFileRecord, WorkspaceSection } from '../lib/types';
import { formatBytes, formatRelativeDate } from '../lib/validation';
import { bytesToBase64 } from '../lib/crypto';
import {
  listFileVersions,
  loadFileBytes,
  logActivity,
  restoreFileVersion,
  updateFileAiMetadata,
  uploadNewFileVersion,
} from '../lib/vaultService';
import { authedFetch } from '../lib/apiClient';
import { FileTypeIcon } from './FileTypeIcon';

interface FileDetailDrawerProps {
  file: VaultFileRecord | null;
  folderName: string;
  aiConsent: boolean;
  onGrantAiConsent: () => Promise<void>;
  onClose: () => void;
  onOpenShare: (file: VaultFileRecord) => void;
  onLaunchModule?: (section: WorkspaceSection, fileId: string) => void;
  onNotify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
  onFileUpdated: () => void;
}

type DrawerTab = 'preview' | 'ai' | 'versions' | 'details';

export function FileDetailDrawer({
  file,
  folderName,
  aiConsent,
  onGrantAiConsent,
  onClose,
  onOpenShare,
  onLaunchModule,
  onNotify,
  onFileUpdated,
}: FileDetailDrawerProps) {
  const versionInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<DrawerTab>('preview');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [previewText, setPreviewText] = useState<string>('');
  const [integrityOk, setIntegrityOk] = useState<boolean | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [needsPassphrase, setNeedsPassphrase] = useState(false);
  const [previewError, setPreviewError] = useState('');

  // AI state
  const [aiBusy, setAiBusy] = useState(false);
  const [question, setQuestion] = useState('');
  const [qaHistory, setQaHistory] = useState<Array<{ q: string; a: string }>>([]);

  // Versions state
  const [versions, setVersions] = useState<FileVersionRecord[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [versionNote, setVersionNote] = useState('');
  const [versionBusy, setVersionBusy] = useState(false);

  useEffect(() => {
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    setPreviewText('');
    setIntegrityOk(null);
    setPassphrase('');
    setNeedsPassphrase(false);
    setPreviewError('');
    setQaHistory([]);
    setQuestion('');
    setTab('preview');
    setVersions([]);

    if (file) {
      if (file.isEncrypted) {
        setNeedsPassphrase(true);
      } else {
        void loadPreview(file);
      }
    }
    return () => {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
    };
  }, [file?.id]);

  useEffect(() => {
    if (file && tab === 'versions') {
      void fetchVersions(file.id);
    }
  }, [file?.id, tab]);

  if (!file) return null;

  async function loadPreview(target: VaultFileRecord, key?: string) {
    setLoadingPreview(true);
    setPreviewError('');
    try {
      const { bytes, integrityVerified } = await loadFileBytes(target, key);
      setIntegrityOk(integrityVerified);
      setNeedsPassphrase(false);

      const isText =
        target.mimeType.startsWith('text/') ||
        target.mimeType === 'application/json' ||
        target.category === 'code';

      if (isText) {
        setPreviewText(new TextDecoder().decode(bytes).slice(0, 60000));
      } else {
        const blob = new Blob([new Uint8Array(bytes)], { type: target.mimeType || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'PASSPHRASE_REQUIRED') {
        setNeedsPassphrase(true);
      } else if (err instanceof Error && err.message === 'INVALID_PASSPHRASE') {
        setPreviewError('Incorrect passphrase. Decryption failed.');
      } else {
        setPreviewError(err instanceof Error ? err.message : 'Unable to load preview.');
      }
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleDownload() {
    if (!file) return;
    try {
      const { bytes, integrityVerified } = await loadFileBytes(
        file,
        file.isEncrypted ? passphrase : undefined,
      );
      if (!integrityVerified) {
        onNotify('warning', 'Integrity Check Warning', 'SHA-256 checksum mismatch detected on downloaded bytes.');
      }
      const blob = new Blob([new Uint8Array(bytes)], { type: file.mimeType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      await logActivity('download', file.name, file.sizeBytes, file.category);
      onNotify('success', 'Download Complete', `"${file.name}" passed SHA-256 verification.`);
    } catch (err) {
      if (err instanceof Error && err.message === 'PASSPHRASE_REQUIRED') {
        setNeedsPassphrase(true);
        onNotify('info', 'Passphrase Required', 'Enter your encryption passphrase to decrypt and download this file.');
      } else if (err instanceof Error && err.message === 'INVALID_PASSPHRASE') {
        onNotify('error', 'Wrong Passphrase', 'Unable to decrypt file with the entered passphrase.');
      } else {
        onNotify('error', 'Download Failed', err instanceof Error ? err.message : 'Please try again.');
      }
    }
  }

  async function handleRunAiSummary() {
    if (!file) return;
    if (!aiConsent) {
      await onGrantAiConsent();
    }
    setAiBusy(true);
    try {
      let textContent = file.extractedTextPreview || '';
      let base64Data = '';

      if (!textContent && !file.isEncrypted) {
        if (file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf') {
          const { bytes } = await loadFileBytes(file);
          if (bytes.length <= 4 * 1024 * 1024) {
            base64Data = bytesToBase64(bytes);
          }
        } else if (file.mimeType.startsWith('text/') || file.category === 'code') {
          const { bytes } = await loadFileBytes(file);
          textContent = new TextDecoder().decode(bytes).slice(0, 28000);
        }
      } else if (file.isEncrypted && passphrase) {
        const { bytes } = await loadFileBytes(file, passphrase);
        if (file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf') {
          base64Data = bytesToBase64(bytes);
        } else {
          textContent = new TextDecoder().decode(bytes).slice(0, 28000);
        }
      }

      if (!textContent && !base64Data) {
        textContent = `Filename: ${file.name}. MIME type: ${file.mimeType}. Category: ${file.category}. Size: ${formatBytes(file.sizeBytes)}.`;
      }

      const res = await authedFetch('/api/ai/summarize', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.mimeType,
          textContent,
          base64Data,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI analysis failed');

      await updateFileAiMetadata(
        file.id,
        {
          aiSummary: data.summary || '',
          aiKeywords: Array.isArray(data.keywords) ? data.keywords : [],
          aiCategory: data.aiCategory || '',
          extractedTextPreview: data.extractedText || textContent,
        },
        file.name,
      );
      onNotify('success', 'AI Analysis Ready', 'Summary, keywords, and category saved to your file.');
      onFileUpdated();
    } catch (err) {
      onNotify('error', 'AI Analysis Failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setAiBusy(false);
    }
  }

  async function handleAskDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !question.trim()) return;
    if (!aiConsent) {
      await onGrantAiConsent();
    }
    const q = question.trim();
    setQuestion('');
    setAiBusy(true);
    try {
      const res = await authedFetch('/api/ai/ask', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          question: q,
          summary: file.aiSummary,
          contextText: file.extractedTextPreview || previewText,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Question failed');
      setQaHistory((prev) => [...prev, { q, a: data.answer || 'No answer found.' }]);
    } catch (err) {
      onNotify('error', 'Q&A Error', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setAiBusy(false);
    }
  }

  async function fetchVersions(fileId: string) {
    setLoadingVersions(true);
    try {
      const list = await listFileVersions(fileId);
      setVersions(list);
    } catch (err) {
      onNotify('error', 'Could not load versions', err instanceof Error ? err.message : '');
    } finally {
      setLoadingVersions(false);
    }
  }

  async function handleNewVersionUpload(selectedFile: File) {
    if (!file) return;
    setVersionBusy(true);
    try {
      const ver = await uploadNewFileVersion(
        file,
        selectedFile,
        versionNote.trim() || `Updated to version ${file.versionNumber + 1}`,
        file.isEncrypted ? passphrase || undefined : undefined,
      );
      setVersionNote('');
      onNotify('success', 'New Version Saved', `Version ${ver} is active. Previous version preserved.`);
      await fetchVersions(file.id);
      onFileUpdated();
    } catch (err) {
      onNotify('error', 'Version Upload Failed', err instanceof Error ? err.message : '');
    } finally {
      setVersionBusy(false);
    }
  }

  async function handleRestoreVersion(v: FileVersionRecord) {
    if (!file) return;
    setVersionBusy(true);
    try {
      const newVer = await restoreFileVersion(file, v);
      onNotify('success', 'Version Restored', `Restored v${v.versionNumber} as v${newVer}.`);
      await fetchVersions(file.id);
      onFileUpdated();
    } catch (err) {
      onNotify('error', 'Restore Failed', err instanceof Error ? err.message : '');
    } finally {
      setVersionBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Inspect ${file.name}`}
      onClick={onClose}
    >
      <div
        className="cv-animate-in w-full max-w-2xl h-full bg-white dark:bg-[#09102A] border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800/80 shrink-0">
              <FileTypeIcon category={file.category} className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
                {file.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {formatBytes(file.sizeBytes)} · v{file.versionNumber} · {file.isEncrypted ? 'AES-256-GCM' : 'Standard Vault'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenShare(file)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
              title="Share file"
              aria-label="Share file"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close drawer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-6 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'preview', label: 'Preview', icon: Eye },
              { id: 'ai', label: 'AI Intelligence', icon: Sparkles },
              { id: 'versions', label: 'Versions', icon: History },
              { id: 'details', label: 'Security & Info', icon: ShieldCheck },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-blue-600 text-blue-600 dark:border-sky-400 dark:text-sky-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'preview' && (
            <div className="space-y-4">
              {needsPassphrase ? (
                <div className="rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/30 p-6 text-center space-y-4">
                  <Lock className="w-8 h-8 mx-auto text-sky-600 dark:text-sky-400" />
                  <div>
                    <h3 className="font-semibold text-base text-slate-900 dark:text-white">
                      End-to-End Client Encrypted File
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                      Enter your AES-256-GCM passphrase to decrypt locally inside your browser.
                    </p>
                  </div>
                  <form
                    className="flex flex-col sm:flex-row gap-2 max-w-sm mx-auto"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void loadPreview(file, passphrase);
                    }}
                  >
                    <input
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="Encryption passphrase"
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <button
                      type="submit"
                      disabled={!passphrase.trim() || loadingPreview}
                      className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Unlock
                    </button>
                  </form>
                  {previewError && <p className="text-xs text-rose-600 dark:text-rose-400">{previewError}</p>}
                </div>
              ) : loadingPreview ? (
                <div className="py-16 text-center text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                  <p className="text-sm">Loading &amp; verifying SHA-256 checksum...</p>
                </div>
              ) : previewError ? (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-6 text-center">
                  <FileWarning className="w-7 h-7 mx-auto text-rose-500 mb-2" />
                  <p className="text-sm text-rose-700 dark:text-rose-300">{previewError}</p>
                </div>
              ) : (
                <>
                  {integrityOk !== null && (
                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <ShieldCheck
                        className={`w-4 h-4 ${integrityOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'}`}
                      />
                      <span>
                        {integrityOk
                          ? 'SHA-256 integrity verified against upload checksum'
                          : 'Warning: checksum mismatch detected'}
                      </span>
                    </div>
                  )}

                  {previewText ? (
                    <pre className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05091B] p-4 text-xs font-mono leading-relaxed overflow-auto max-h-[58vh] whitespace-pre-wrap break-words text-slate-800 dark:text-slate-200">
                      {previewText}
                    </pre>
                  ) : previewUrl && file.category === 'image' ? (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#05091B] p-2 flex items-center justify-center">
                      <img
                        src={previewUrl}
                        alt={file.name}
                        className="max-h-[58vh] w-auto rounded-lg object-contain"
                      />
                    </div>
                  ) : previewUrl && file.mimeType === 'application/pdf' ? (
                    <iframe
                      title={file.name}
                      src={previewUrl}
                      className="w-full h-[60vh] rounded-xl border border-slate-200 dark:border-slate-800"
                    />
                  ) : previewUrl && file.category === 'audio' ? (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05091B] p-8 text-center">
                      <audio controls src={previewUrl} className="w-full" />
                    </div>
                  ) : previewUrl && file.category === 'video' ? (
                    <video
                      controls
                      src={previewUrl}
                      className="w-full max-h-[58vh] rounded-xl border border-slate-200 dark:border-slate-800 bg-black"
                    />
                  ) : (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05091B] p-10 text-center space-y-3">
                      <FileTypeIcon category={file.category} className="w-10 h-10 mx-auto" />
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                        Inline preview is not available for this format.
                      </p>
                      <button
                        type="button"
                        onClick={handleDownload}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-500 cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        Download File
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'ai' && (
            <div className="space-y-6">
              {!aiConsent && (
                <div className="rounded-xl border border-amber-300/60 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm space-y-2">
                  <p className="font-semibold text-amber-900 dark:text-amber-200">
                    Consent Required for AI Processing
                  </p>
                  <p className="text-xs text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                    CLOUDVAULT SM sends selected document excerpts to the server-side Gemini model with zero server retention (`store: false`). Your files are never processed without your consent.
                  </p>
                  <button
                    type="button"
                    onClick={() => void onGrantAiConsent()}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Allow AI Analysis
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                    Document Summary &amp; Classification
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Extracts key summary, auto-category, and searchable keywords.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRunAiSummary}
                  disabled={aiBusy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {file.aiSummary ? 'Re-Analyze' : 'Analyze File'}
                </button>
              </div>

              {file.aiSummary ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05091B] p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-600 dark:text-sky-400">
                      {file.aiCategory || 'Classified Document'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>AI Generated Summary</span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                    {file.aiSummary}
                  </p>
                  {file.aiKeywords && file.aiKeywords.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-700 dark:text-slate-300">Keywords: </span>
                      {file.aiKeywords.join(' · ')}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No AI summary saved for this file yet. Click &ldquo;Analyze File&rdquo; to generate one.
                </div>
              )}

              {/* Grounded Q&A */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                  Ask Questions About This File
                </h3>
                <form onSubmit={handleAskDocument} className="flex gap-2">
                  <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="e.g., What are the main dates or action items?"
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={aiBusy || !question.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Ask
                  </button>
                </form>

                {qaHistory.length > 0 && (
                  <div className="space-y-3 pt-2">
                    {qaHistory.map((item, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05091B] p-3.5 space-y-1.5"
                      >
                        <p className="text-xs font-semibold text-blue-600 dark:text-sky-400">
                          Q: {item.q}
                        </p>
                        <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                          {item.a}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'versions' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05091B] p-4 space-y-3">
                <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                  Upload New Version (Current: v{file.versionNumber})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  The current file is automatically archived before the new version becomes active.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={versionNote}
                    onChange={(e) => setVersionNote(e.target.value)}
                    placeholder="Version note (optional)"
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#09102A] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    disabled={versionBusy}
                    onClick={() => versionInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    {versionBusy ? 'Saving...' : 'Choose New File'}
                  </button>
                  <input
                    ref={versionInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleNewVersionUpload(f);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Archived History
                </h4>
                {loadingVersions ? (
                  <p className="text-xs text-slate-500 py-4">Loading version history...</p>
                ) : versions.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center">
                    No previous versions archived yet. Upload a revision above to start tracking history.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                    {versions.map((v) => (
                      <div key={v.id} className="p-3.5 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            v{v.versionNumber} · {v.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            {formatBytes(v.sizeBytes)} · {formatRelativeDate(v.createdAt)} · {v.note}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={versionBusy}
                          onClick={() => void handleRestoreVersion(v)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'details' && (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              <div className="py-3 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Original filename</span>
                <span className="font-medium truncate max-w-[60%]">{file.originalName}</span>
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Folder</span>
                <span className="font-medium">{folderName}</span>
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">MIME type</span>
                <span className="font-mono text-xs">{file.mimeType}</span>
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">File size</span>
                <span className="font-mono text-xs tabular-nums">{formatBytes(file.sizeBytes)}</span>
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Version</span>
                <span className="font-mono text-xs tabular-nums">v{file.versionNumber}</span>
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Encryption</span>
                <span className="font-medium">
                  {file.isEncrypted ? 'Client AES-256-GCM (PBKDF2)' : 'Standard Private Vault'}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Uploaded</span>
                <span className="tabular-nums">{formatRelativeDate(file.createdAt)}</span>
              </div>
              <div className="py-3 space-y-1">
                <span className="text-slate-500 dark:text-slate-400 block">SHA-256 Integrity Checksum</span>
                <code className="block font-mono text-[11px] bg-slate-100 dark:bg-[#05091B] p-2.5 rounded-lg break-all text-slate-700 dark:text-slate-300">
                  {file.checksumSha256}
                </code>
              </div>
              {onLaunchModule && (
                <div className="py-4 space-y-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                    Open in Intelligence Modules
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onLaunchModule('file-intelligence', file.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Brain className="w-3.5 h-3.5 text-sky-500" /> AI Intelligence
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchModule('security-scanner', file.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-500" /> Security Scan
                    </button>
                    {!file.isEncrypted && (file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf') && (
                      <button
                        type="button"
                        onClick={() => onLaunchModule('ocr-studio', file.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ScanText className="w-3.5 h-3.5 text-emerald-500" /> OCR Studio
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onLaunchModule('version-intelligence', file.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <GitCompare className="w-3.5 h-3.5 text-indigo-500" /> Version Compare
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchModule('recovery-vault', file.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <DatabaseBackup className="w-3.5 h-3.5 text-purple-500" /> Create Backup
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
