import { useRef, useState } from 'react';
import { UploadCloud, X, Lock, CheckCircle2, AlertCircle, File as FileIcon } from 'lucide-react';
import { MAX_FILE_SIZE_BYTES } from '../lib/crypto';
import { formatBytes } from '../lib/validation';
import { uploadVaultFile } from '../lib/vaultService';
import { runMatchingAutomationsOnUpload } from '../lib/intelligenceService';
import type { FolderRecord } from '../lib/types';

interface UploadModalProps {
  open: boolean;
  folders: FolderRecord[];
  defaultFolderId: string;
  usedStorageBytes: number;
  storageQuotaBytes: number;
  aiConsent?: boolean;
  onClose: () => void;
  onComplete: (uploadedCount: number) => void;
}

interface QueueItem {
  id: string;
  file: File;
  progress: number;
  status: 'pending' | 'uploading' | 'done' | 'error';
  label: string;
}

export function UploadModal({
  open,
  folders,
  defaultFolderId,
  usedStorageBytes,
  storageQuotaBytes,
  aiConsent = false,
  onClose,
  onComplete,
}: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const uploadLockRef = useRef(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [folderId, setFolderId] = useState(defaultFolderId || 'root');
  const [enableEncryption, setEnableEncryption] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [networkError, setNetworkError] = useState('');

  if (!open) return null;

  function addFiles(files: FileList | File[]) {
    const arr = Array.from(files);
    const next: QueueItem[] = arr.map((file, idx) => ({
      id: `${Date.now()}_${idx}_${file.name}`,
      file,
      progress: 0,
      status: file.size > MAX_FILE_SIZE_BYTES ? 'error' : 'pending',
      label: file.size > MAX_FILE_SIZE_BYTES ? 'Exceeds 8 MB limit' : 'Ready to upload',
    }));
    setQueue((prev) => [...prev, ...next]);
  }

  function removeItem(id: string) {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  }

  async function startUpload() {
    if (uploadLockRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setNetworkError('You are offline. Reconnect to the internet before uploading files.');
      return;
    }
    if (enableEncryption && passphrase.trim().length < 6) {
      return;
    }
    const eligible = queue.filter((q) => q.status === 'pending');
    if (eligible.length === 0) return;

    setNetworkError('');
    uploadLockRef.current = true;
    setUploading(true);
    let currentUsed = usedStorageBytes;
    let successCount = 0;

    try {
      for (const item of eligible) {
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', label: 'Starting...' } : q)),
        );
        try {
          const uploadedRecord = await uploadVaultFile({
            file: item.file,
            folderId: folderId || 'root',
            encryptPassphrase: enableEncryption ? passphrase.trim() : undefined,
            usedStorageBytes: currentUsed,
            storageQuotaBytes,
            onProgress: (progress, label) => {
              setQueue((prev) =>
                prev.map((q) => (q.id === item.id ? { ...q, progress, label } : q)),
              );
            },
          });
          currentUsed += item.file.size;
          successCount += 1;
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, progress: 100, status: 'done', label: 'Saved to vault' } : q)),
          );
          if (!enableEncryption && uploadedRecord) {
            void runMatchingAutomationsOnUpload(uploadedRecord, aiConsent);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Upload failed';
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, status: 'error', label: msg } : q)),
          );
        }
      }
    } finally {
      uploadLockRef.current = false;
      setUploading(false);
    }

    if (successCount > 0) {
      onComplete(successCount);
    }
  }

  function handleResetAndClose() {
    if (uploading) return;
    setNetworkError('');
    setQueue([]);
    setPassphrase('');
    setEnableEncryption(false);
    onClose();
  }

  const pendingCount = queue.filter((q) => q.status === 'pending').length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      onClick={handleResetAndClose}
    >
      <div
        className="cv-animate-in w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 id="upload-modal-title" className="font-display font-bold text-lg">
              Upload Files
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {formatBytes(Math.max(0, storageQuotaBytes - usedStorageBytes))} available · Max 8 MB per file
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            disabled={uploading}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            aria-label="Close upload dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[72vh] overflow-y-auto">
          {/* Drag and drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`rounded-xl border-2 border-dashed p-7 text-center transition-colors cursor-pointer ${
              dragging
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40'
                : 'border-slate-300 dark:border-slate-700 hover:border-blue-400 bg-slate-50/70 dark:bg-[#070D24]'
            }`}
          >
            <UploadCloud className="w-9 h-9 mx-auto text-blue-600 dark:text-sky-400" />
            <p className="mt-2.5 text-sm font-semibold">
              Drag and drop files here, or click to browse
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              PDF, DOCX, TXT, XLSX, PPTX, CSV, JSON, images, audio, video, ZIP, and code files
            </p>
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {/* Destination folder */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="upload-folder" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Destination folder
              </label>
              <select
                id="upload-folder"
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                disabled={uploading}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="root">My Files (Root)</option>
                {folders
                  .filter((f) => !f.isTrashed)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex flex-col justify-end">
              <label className="inline-flex items-center gap-2.5 text-sm font-medium cursor-pointer py-2">
                <input
                  type="checkbox"
                  checked={enableEncryption}
                  onChange={(e) => setEnableEncryption(e.target.checked)}
                  disabled={uploading}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <Lock className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <span>Encrypt with AES-256-GCM</span>
              </label>
            </div>
          </div>

          {enableEncryption && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 p-4 space-y-2">
              <label htmlFor="upload-passphrase" className="block text-xs font-semibold text-sky-900 dark:text-sky-200">
                Client-side encryption passphrase (minimum 6 characters)
              </label>
              <input
                id="upload-passphrase"
                type="password"
                autoComplete="new-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Enter a passphrase you will remember..."
                disabled={uploading}
                className="w-full rounded-lg border border-sky-300 dark:border-sky-800 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <p className="text-xs text-sky-800/80 dark:text-sky-300/80">
                Your file is encrypted in your browser before upload. CLOUDVAULT SM never stores this passphrase.
              </p>
            </div>
          )}

          {/* Queue */}
          {queue.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Selected files ({queue.length})
              </p>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                {queue.map((item) => (
                  <div key={item.id} className="p-3 flex items-center gap-3">
                    {item.status === 'done' ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                    ) : item.status === 'error' ? (
                      <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />
                    ) : (
                      <FileIcon className="w-5 h-5 text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium truncate">{item.file.name}</p>
                        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {formatBytes(item.file.size)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${
                              item.status === 'error'
                                ? 'bg-rose-500'
                                : item.status === 'done'
                                  ? 'bg-emerald-500'
                                  : 'bg-blue-600'
                            }`}
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 max-w-[160px] truncate">
                          {item.label}
                        </span>
                      </div>
                    </div>
                    {!uploading && item.status !== 'done' && (
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={`Remove ${item.file.name}`}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          {networkError && (
            <div
              role="alert"
              className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-700 dark:text-amber-300 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{networkError}</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={handleResetAndClose}
            disabled={uploading}
            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
          >
            Close
          </button>
          <button
            type="button"
            onClick={startUpload}
            disabled={
              uploading ||
              pendingCount === 0 ||
              (enableEncryption && passphrase.trim().length < 6)
            }
            className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {uploading ? 'Uploading...' : `Upload ${pendingCount > 0 ? `(${pendingCount})` : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}
