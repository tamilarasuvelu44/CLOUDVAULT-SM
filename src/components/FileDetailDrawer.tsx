import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  X,
  Download,
  Share2,
  Sparkles,
  History,
  Eye,
  Lock,
  Copy,
  RotateCcw,
  Trash2,
  Upload,
  Check,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type {
  FileItem,
  FileVersionItem,
  ShareAccessLogItem,
  ShareItem,
} from '../types/vault.ts';
import { authFetch } from '../lib/firebase.ts';
import {
  encryptionLabel,
  formatBytes,
  formatRelativeTime,
  formatShortDate,
  triggerBlobDownload,
} from '../lib/format.ts';
import { decryptBytesClientSide } from '../lib/client-crypto.ts';

interface FileDetailDrawerProps {
  fileId: number | null;
  aiConsentGranted: boolean;
  onClose: () => void;
  onFileUpdated: () => void;
  onGrantAiConsent: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', title: string) => void;
}

type DrawerTab = 'preview' | 'ai' | 'versions' | 'share';

export function FileDetailDrawer({
  fileId,
  aiConsentGranted,
  onClose,
  onFileUpdated,
  onGrantAiConsent,
  onNotify,
}: FileDetailDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('preview');
  const [file, setFile] = useState<FileItem | null>(null);
  const [versions, setVersions] = useState<FileVersionItem[]>([]);
  const [shares, setShares] = useState<ShareItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Preview state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [decryptPass, setDecryptPass] = useState('');
  const [previewError, setPreviewError] = useState<string | null>(null);

  // AI state
  const [analyzing, setAnalyzing] = useState(false);
  const [question, setQuestion] = useState('');
  const [qaList, setQaList] = useState<Array<{ q: string; a: string }>>([]);
  const [asking, setAsking] = useState(false);

  // Version state
  const verInputRef = useRef<HTMLInputElement | null>(null);
  const [verNote, setVerNote] = useState('');
  const [verUploading, setVerUploading] = useState(false);

  // Share state
  const [shareEmail, setShareEmail] = useState('');
  const [sharePerm, setSharePerm] = useState<'view' | 'download'>('view');
  const [sharePassword, setSharePassword] = useState('');
  const [shareExpiry, setShareExpiry] = useState<string>('7');
  const [creatingShare, setCreatingShare] = useState(false);
  const [latestLink, setLatestLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [logsShareId, setLogsShareId] = useState<number | null>(null);
  const [accessLogs, setAccessLogs] = useState<ShareAccessLogItem[]>([]);

  const loadDetails = async (id: number) => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/files/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load file details');
      setFile(data.file);
      setVersions(data.versions || []);
      setShares(data.shares || []);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load file details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!fileId) return;
    setTab('preview');
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPreviewText(null);
    setPreviewError(null);
    setDecryptPass('');
    setQaList([]);
    setLatestLink(null);
    setLogsShareId(null);
    void loadDetails(fileId);
  }, [fileId]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const fetchContent = async (download: boolean) => {
    if (!file) return;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await authFetch(`/api/files/${file.id}/content${download ? '?download=1' : ''}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({ error: 'Unable to fetch file.' }));
        throw new Error(d.error || 'Unable to fetch file.');
      }
      let buf = await res.arrayBuffer();
      if (file.encryptionMode === 'client-aes-256-gcm') {
        if (!decryptPass) {
          throw new Error('Enter your AES-256-GCM passphrase to unlock this file.');
        }
        if (!file.encryptionIv || !file.encryptionSalt) {
          throw new Error('Encryption metadata missing.');
        }
        buf = await decryptBytesClientSide(buf, decryptPass, file.encryptionIv, file.encryptionSalt);
      }

      const blob = new Blob([buf], { type: file.mimeType || 'application/octet-stream' });
      if (download) {
        triggerBlobDownload(blob, file.originalName);
        onNotify('success', `Downloaded ${file.originalName}`);
        return;
      }

      if (['txt', 'md', 'csv', 'json'].includes(file.extension) || file.mimeType.startsWith('text/')) {
        const text = await blob.text();
        setPreviewText(text.slice(0, 60000));
        setPreviewUrl(null);
      } else {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(URL.createObjectURL(blob));
        setPreviewText(null);
      }
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to open file.');
    } finally {
      setPreviewLoading(false);
    }
  };

  useEffect(() => {
    if (file && tab === 'preview' && !previewUrl && previewText === null && file.encryptionMode !== 'client-aes-256-gcm') {
      const autoPreview =
        file.mimeType.startsWith('image/') ||
        file.mimeType === 'application/pdf' ||
        ['txt', 'md', 'csv', 'json'].includes(file.extension) ||
        file.mimeType.startsWith('audio/') ||
        file.mimeType.startsWith('video/');
      if (autoPreview) {
        void fetchContent(false);
      }
    }
  }, [file?.id, tab]);

  const handleAnalyze = async () => {
    if (!file) return;
    setAnalyzing(true);
    try {
      const res = await authFetch(`/api/ai/analyze/${file.id}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI analysis failed');
      setFile(data.file);
      onNotify('success', 'Document summary and keywords updated.');
      onFileUpdated();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to analyze document.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAsk = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || !question.trim()) return;
    setAsking(true);
    const q = question.trim();
    try {
      const res = await authFetch(`/api/ai/ask-file/${file.id}`, {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to answer question');
      setQaList((prev) => [...prev, { q, a: data.answer }]);
      setQuestion('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Question failed.');
    } finally {
      setAsking(false);
    }
  };

  const handleUploadVersion = async (selected: File | null) => {
    if (!file || !selected) return;
    setVerUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', selected);
      if (verNote.trim()) formData.append('note', verNote.trim());
      const res = await authFetch(`/api/files/${file.id}/versions`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Version upload failed');
      setVerNote('');
      await loadDetails(file.id);
      onFileUpdated();
      onNotify('success', `Uploaded version v${data.version.versionNumber}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to upload version.');
    } finally {
      setVerUploading(false);
    }
  };

  const handleRestoreVersion = async (ver: FileVersionItem) => {
    if (!file) return;
    try {
      const res = await authFetch(`/api/files/${file.id}/versions/${ver.id}/restore`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to restore version');
      await loadDetails(file.id);
      onFileUpdated();
      onNotify('success', `Restored version v${ver.versionNumber}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to restore version.');
    }
  };

  const handleDownloadVersion = async (ver: FileVersionItem) => {
    if (!file) return;
    try {
      const res = await authFetch(`/api/files/${file.id}/versions/${ver.id}/download`);
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      triggerBlobDownload(blob, `v${ver.versionNumber}_${ver.originalName}`);
    } catch {
      onNotify('error', 'Unable to download this version.');
    }
  };

  const handleCreateShare = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setCreatingShare(true);
    setLatestLink(null);
    try {
      const res = await authFetch(`/api/files/${file.id}/shares`, {
        method: 'POST',
        body: JSON.stringify({
          sharedWithEmail: shareEmail.trim() || undefined,
          permission: sharePerm,
          password: sharePassword || undefined,
          expiresInDays: shareExpiry === 'never' ? null : Number(shareExpiry),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create share link');
      const url = `${window.location.origin}/?share=${encodeURIComponent(data.token)}`;
      setLatestLink(url);
      setShareEmail('');
      setSharePassword('');
      await loadDetails(file.id);
      onFileUpdated();
      onNotify('success', 'Secure share link generated.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to create share link.');
    } finally {
      setCreatingShare(false);
    }
  };

  const handleRevokeShare = async (shareId: number) => {
    if (!file) return;
    try {
      const res = await authFetch(`/api/shares/${shareId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to revoke share');
      await loadDetails(file.id);
      onFileUpdated();
      onNotify('info', 'Share access revoked.');
    } catch {
      onNotify('error', 'Unable to revoke share.');
    }
  };

  const handleViewLogs = async (shareId: number) => {
    setLogsShareId(shareId);
    try {
      const res = await authFetch(`/api/shares/${shareId}/logs`);
      const data = await res.json();
      if (!res.ok) throw new Error('Failed');
      setAccessLogs(data.logs || []);
    } catch {
      setAccessLogs([]);
    }
  };

  if (!fileId) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-[#0B0F17]/40 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl h-full bg-white dark:bg-[#111827] border-l border-[#E5E8EE] dark:border-[#1F2937] flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-[#E5E8EE] dark:border-[#1F2937] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold truncate text-[#0F172A] dark:text-[#F1F5F9]">
              {file ? file.originalName : 'Loading file…'}
            </h2>
            {file && (
              <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
                <span>{file.category}</span>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(file.sizeBytes)}</span>
                <span aria-hidden="true">·</span>
                <span>v{file.currentVersion}</span>
                <span aria-hidden="true">·</span>
                <span>{encryptionLabel(file.encryptionMode)}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {file && (
              <button
                type="button"
                onClick={() => void fetchContent(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close file details"
              className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Segmented tabs */}
        <div className="px-6 py-2.5 border-b border-[#E5E8EE] dark:border-[#1F2937] flex items-center gap-1 overflow-x-auto bg-[#F8FAFC] dark:bg-[#0D131F]">
          {[
            { id: 'preview' as const, label: 'Preview', icon: Eye },
            { id: 'ai' as const, label: 'AI Summary', icon: Sparkles },
            { id: 'versions' as const, label: `Versions (${versions.length})`, icon: History },
            { id: 'share' as const, label: `Share (${shares.filter((s) => !s.isRevoked).length})`, icon: Share2 },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm border border-[#E5E8EE] dark:border-[#334155]'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Drawer body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading || !file ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-40 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B]" />
              <div className="h-4 w-2/3 rounded bg-[#F1F5F9] dark:bg-[#1E293B]" />
              <div className="h-4 w-1/2 rounded bg-[#F1F5F9] dark:bg-[#1E293B]" />
            </div>
          ) : tab === 'preview' ? (
            <div className="space-y-5">
              {file.encryptionMode === 'client-aes-256-gcm' && (
                <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131F] border border-[#E5E8EE] dark:border-[#1F2937] space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                    <Lock className="w-3.5 h-3.5 text-[#2B50EC] dark:text-[#5B7CFA]" aria-hidden="true" />
                    <span>End-to-end encrypted with your passphrase</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={decryptPass}
                      onChange={(e) => setDecryptPass(e.target.value)}
                      placeholder="Enter passphrase to unlock preview or download"
                      className="flex-1 px-3 py-1.5 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => void fetchContent(false)}
                      disabled={previewLoading}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-medium whitespace-nowrap"
                    >
                      Unlock
                    </button>
                  </div>
                </div>
              )}

              {previewError && (
                <div role="alert" className="px-3.5 py-2.5 rounded-lg bg-[#FEE2E2] dark:bg-[#451A1A] text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                  {previewError}
                </div>
              )}

              {previewLoading ? (
                <div className="h-64 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] animate-pulse" />
              ) : previewText !== null ? (
                <pre className="w-full max-h-[400px] overflow-auto rounded-lg bg-[#F8FAFC] dark:bg-[#0B0F17] border border-[#E5E8EE] dark:border-[#1F2937] p-4 text-xs font-mono leading-relaxed whitespace-pre-wrap break-words">
                  {previewText}
                </pre>
              ) : previewUrl ? (
                file.mimeType.startsWith('image/') ? (
                  <img
                    src={previewUrl}
                    alt={file.originalName}
                    referrerPolicy="no-referrer"
                    className="max-h-[420px] w-auto mx-auto rounded-lg border border-[#E5E8EE] dark:border-[#1F2937]"
                  />
                ) : file.mimeType === 'application/pdf' ? (
                  <iframe
                    src={previewUrl}
                    title={file.originalName}
                    className="w-full h-[460px] rounded-lg border border-[#E5E8EE] dark:border-[#1F2937]"
                  />
                ) : file.mimeType.startsWith('video/') ? (
                  <video src={previewUrl} controls className="w-full max-h-[420px] rounded-lg" />
                ) : file.mimeType.startsWith('audio/') ? (
                  <audio src={previewUrl} controls className="w-full" />
                ) : null
              ) : (
                <div className="py-10 text-center rounded-lg border border-dashed border-[#CBD5E1] dark:border-[#334155] space-y-2">
                  <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">
                    Inline preview isn&apos;t available for this file format.
                  </p>
                  <button
                    type="button"
                    onClick={() => void fetchContent(true)}
                    className="text-xs font-medium text-[#2B50EC] dark:text-[#5B7CFA] hover:underline"
                  >
                    Download file to view locally
                  </button>
                </div>
              )}

              <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 pt-4 border-t border-[#E5E8EE] dark:border-[#1F2937] text-xs">
                <div>
                  <dt className="text-[#64748B] dark:text-[#94A3B8]">Folder</dt>
                  <dd className="font-medium mt-0.5">{file.folderName || 'My Files (Root)'}</dd>
                </div>
                <div>
                  <dt className="text-[#64748B] dark:text-[#94A3B8]">Uploaded</dt>
                  <dd className="font-mono tabular-nums mt-0.5">{formatShortDate(file.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-[#64748B] dark:text-[#94A3B8]">MIME type</dt>
                  <dd className="font-mono mt-0.5 truncate">{file.mimeType}</dd>
                </div>
                <div>
                  <dt className="text-[#64748B] dark:text-[#94A3B8]">Downloads</dt>
                  <dd className="font-mono tabular-nums mt-0.5">{file.downloadCount}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[#64748B] dark:text-[#94A3B8] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>SHA-256 integrity checksum</span>
                  </dt>
                  <dd className="font-mono text-[11px] mt-0.5 break-all text-[#334155] dark:text-[#CBD5E1]">
                    {file.sha256Checksum}
                  </dd>
                </div>
              </dl>
            </div>
          ) : tab === 'ai' ? (
            <div className="space-y-6">
              {!aiConsentGranted ? (
                <div className="p-5 rounded-xl bg-[#F8FAFC] dark:bg-[#0D131F] border border-[#E5E8EE] dark:border-[#1F2937] space-y-3">
                  <h3 className="font-display text-sm font-semibold">AI processing consent required</h3>
                  <p className="text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                    CLOUDVAULT SM sends selected document text or media to our server-side AI model only after your explicit consent. Client-side encrypted files are never sent.
                  </p>
                  <button
                    type="button"
                    onClick={() => void onGrantAiConsent()}
                    className="px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium"
                  >
                    Enable AI document intelligence
                  </button>
                </div>
              ) : file.encryptionMode === 'client-aes-256-gcm' ? (
                <div className="p-5 rounded-xl bg-[#F8FAFC] dark:bg-[#0D131F] border border-[#E5E8EE] dark:border-[#1F2937] text-xs text-[#64748B] dark:text-[#94A3B8]">
                  This file is encrypted end-to-end with your passphrase. To protect privacy, server AI cannot inspect its contents.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="font-display text-sm font-semibold">Document intelligence</h3>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                        {file.aiProcessedAt
                          ? `Last indexed ${formatRelativeTime(file.aiProcessedAt)}`
                          : 'Extract summary, category, keywords, and key facts.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={analyzing}
                      onClick={() => void handleAnalyze()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{analyzing ? 'Analyzing…' : file.aiProcessedAt ? 'Re-analyze' : 'Analyze file'}</span>
                    </button>
                  </div>

                  {file.aiSummary && (
                    <div className="space-y-4 pt-4 border-t border-[#E5E8EE] dark:border-[#1F2937]">
                      <div>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-1">
                          Summary {file.aiCategory ? `· ${file.aiCategory}` : ''}
                        </p>
                        <p className="text-sm leading-relaxed text-[#0F172A] dark:text-[#F1F5F9]">
                          {file.aiSummary}
                        </p>
                      </div>

                      {file.aiKeywords.length > 0 && (
                        <div>
                          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-1">Indexed keywords</p>
                          <p className="text-xs text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                            {file.aiKeywords.join(' · ')}
                          </p>
                        </div>
                      )}

                      {file.aiKeyFacts.length > 0 && (
                        <div>
                          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-1.5">Extracted details</p>
                          <ul className="space-y-1.5 text-xs text-[#334155] dark:text-[#CBD5E1] list-disc pl-4">
                            {file.aiKeyFacts.map((fact, idx) => (
                              <li key={idx}>{fact}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-4 border-t border-[#E5E8EE] dark:border-[#1F2937] space-y-3">
                    <h4 className="font-display text-sm font-semibold">Ask this document</h4>
                    <form onSubmit={handleAsk} className="flex gap-2">
                      <input
                        type="text"
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        placeholder="Ask about dates, totals, clauses, or concepts…"
                        className="flex-1 px-3 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#0D131F] text-sm"
                      />
                      <button
                        type="submit"
                        disabled={asking || !question.trim()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-medium disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{asking ? 'Asking…' : 'Ask'}</span>
                      </button>
                    </form>
                    {qaList.length > 0 && (
                      <div className="space-y-3">
                        {qaList.map((item, idx) => (
                          <div
                            key={idx}
                            className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131F] border border-[#E5E8EE] dark:border-[#1F2937] space-y-1.5 text-xs"
                          >
                            <p className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{item.q}</p>
                            <p className="leading-relaxed text-[#334155] dark:text-[#CBD5E1] whitespace-pre-wrap">
                              {item.a}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : tab === 'versions' ? (
            <div className="space-y-5">
              <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131F] border border-[#E5E8EE] dark:border-[#1F2937] space-y-3">
                <h3 className="font-display text-sm font-semibold">Upload a new version</h3>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={verNote}
                    onChange={(e) => setVerNote(e.target.value)}
                    placeholder="Version note (e.g., Updated Q4 figures)"
                    className="flex-1 px-3 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm"
                  />
                  <input
                    ref={verInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadVersion(e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={verUploading}
                    onClick={() => verInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{verUploading ? 'Uploading…' : 'Choose file'}</span>
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937] border border-[#E5E8EE] dark:border-[#1F2937] rounded-lg">
                {versions.map((ver) => {
                  const isCurrent = ver.versionNumber === file.currentVersion;
                  return (
                    <div key={ver.id} className="px-4 py-3.5 flex items-start justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                            v{ver.versionNumber}
                          </span>
                          {isCurrent && (
                            <span className="text-[#16A34A] dark:text-[#4ADE80] font-medium">· Current</span>
                          )}
                          <span className="text-[#64748B] font-mono tabular-nums">
                            · {formatBytes(ver.sizeBytes)}
                          </span>
                        </div>
                        <p className="text-xs text-[#334155] dark:text-[#CBD5E1]">{ver.note || ver.originalName}</p>
                        <p className="text-[11px] font-mono text-[#64748B]">
                          {formatShortDate(ver.createdAt)} · SHA-256 {ver.sha256Checksum.slice(0, 14)}…
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isCurrent && (
                          <button
                            type="button"
                            onClick={() => void handleRestoreVersion(ver)}
                            title="Restore this version"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#D8DDE6] dark:border-[#2A3444] text-xs font-medium hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            <span>Restore</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDownloadVersion(ver)}
                          title="Download this version"
                          className="p-1.5 rounded-md border border-[#D8DDE6] dark:border-[#2A3444] text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateShare}
                className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131F] border border-[#E5E8EE] dark:border-[#1F2937] space-y-3.5"
              >
                <h3 className="font-display text-sm font-semibold">Create secure share</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="share-email" className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Recipient email (optional)
                    </label>
                    <input
                      id="share-email"
                      type="email"
                      value={shareEmail}
                      onChange={(e) => setShareEmail(e.target.value)}
                      placeholder="colleague@company.com"
                      className="w-full px-3 py-1.5 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="share-perm" className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Permission
                    </label>
                    <select
                      id="share-perm"
                      value={sharePerm}
                      onChange={(e) => setSharePerm(e.target.value as 'view' | 'download')}
                      className="w-full px-3 py-1.5 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm"
                    >
                      <option value="view">Read-only view</option>
                      <option value="download">View and download</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="share-exp" className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Expiration
                    </label>
                    <select
                      id="share-exp"
                      value={shareExpiry}
                      onChange={(e) => setShareExpiry(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm"
                    >
                      <option value="1">1 day</option>
                      <option value="7">7 days</option>
                      <option value="30">30 days</option>
                      <option value="never">No expiration</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="share-pw-create" className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Password protection (optional)
                    </label>
                    <input
                      id="share-pw-create"
                      type="password"
                      value={sharePassword}
                      onChange={(e) => setSharePassword(e.target.value)}
                      placeholder="4+ characters"
                      className="w-full px-3 py-1.5 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={creatingShare}
                  className="px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium disabled:opacity-50"
                >
                  {creatingShare ? 'Creating link…' : 'Generate share link'}
                </button>
              </form>

              {latestLink && (
                <div className="p-3.5 rounded-lg bg-[#EEF2FF] dark:bg-[#17203A] border border-[#C7D2FE] dark:border-[#2E3F73] space-y-2">
                  <p className="text-xs font-medium text-[#1E3A8A] dark:text-[#BFDBFE]">
                    Copy this link now — only a SHA-256 hash is stored on the server.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={latestLink}
                      className="flex-1 px-2.5 py-1.5 rounded bg-white dark:bg-[#0B0F17] text-xs font-mono border border-[#CBD5E1] dark:border-[#334155]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(latestLink);
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-medium"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <h3 className="font-display text-sm font-semibold">Share history</h3>
                {shares.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    No active or past shares for this file yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937] border border-[#E5E8EE] dark:border-[#1F2937] rounded-lg">
                    {shares.map((s) => (
                      <div key={s.id} className="px-4 py-3 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="text-xs space-y-0.5 min-w-0">
                            <p className="font-medium truncate">
                              {s.sharedWithEmail || s.shareLabel || 'Share link'}
                            </p>
                            <p className="text-[#64748B] dark:text-[#94A3B8]">
                              {s.permission === 'download' ? 'View & download' : 'Read-only'}
                              {s.hasPassword ? ' · Password protected' : ''}
                              {s.isRevoked ? ' · Revoked' : ''}
                              {` · ${s.accessCount} access${s.accessCount === 1 ? '' : 'es'}`}
                              {s.expiresAt ? ` · Expires ${formatShortDate(s.expiresAt)}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleViewLogs(s.id)}
                              className="px-2 py-1 text-[11px] rounded border border-[#D8DDE6] dark:border-[#2A3444] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                            >
                              Logs
                            </button>
                            {!s.isRevoked && (
                              <button
                                type="button"
                                onClick={() => void handleRevokeShare(s.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded text-[#DC2626] border border-[#FECACA] dark:border-[#7F1D1D] hover:bg-[#FEE2E2] dark:hover:bg-[#451A1A]"
                              >
                                <Trash2 className="w-3 h-3" aria-hidden="true" />
                                <span>Revoke</span>
                              </button>
                            )}
                          </div>
                        </div>
                        {logsShareId === s.id && (
                          <div className="p-2.5 rounded bg-[#F8FAFC] dark:bg-[#0D131F] text-[11px] space-y-1">
                            {accessLogs.length === 0 ? (
                              <p className="text-[#64748B]">No access events recorded yet.</p>
                            ) : (
                              accessLogs.map((log) => (
                                <div key={log.id} className="flex items-center justify-between gap-2">
                                  <span className="truncate">
                                    {log.viewerEmail} · {log.action}
                                  </span>
                                  <span className="font-mono text-[#64748B] shrink-0">
                                    {formatRelativeTime(log.accessedAt)}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
