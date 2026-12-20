import { useRef, useState, type DragEvent } from 'react';
import { UploadCloud, X, Lock, FileText, CheckCircle2, AlertCircle } from 'lucide-react';
import type { FolderItem } from '../types/vault.ts';
import { formatBytes } from '../lib/format.ts';
import { auth } from '../lib/firebase.ts';
import { encryptFileClientSide } from '../lib/client-crypto.ts';

interface UploadModalProps {
  open: boolean;
  folders: FolderItem[];
  defaultFolderId: number | null;
  serverEncryptionEnabled: boolean;
  onClose: () => void;
  onComplete: (uploadedCount: number) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string) => void;
}

interface QueueEntry {
  id: string;
  file: File;
  progress: number;
  status: 'queued' | 'encrypting' | 'uploading' | 'done' | 'error';
  error?: string;
}

export function UploadModal({
  open,
  folders,
  defaultFolderId,
  serverEncryptionEnabled,
  onClose,
  onComplete,
  onNotify,
}: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [folderId, setFolderId] = useState<string>(defaultFolderId ? String(defaultFolderId) : '');
  const [encryptClient, setEncryptClient] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [uploading, setUploading] = useState(false);

  if (!open) return null;

  const appendFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const added: QueueEntry[] = Array.from(list).map((file, idx) => ({
      id: `${Date.now()}_${idx}_${file.name}`,
      file,
      progress: 0,
      status: 'queued',
    }));
    setQueue((prev) => [...prev, ...added]);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    appendFiles(e.dataTransfer.files);
  };

  const removeEntry = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const startUpload = async () => {
    if (queue.length === 0) return;
    if (encryptClient && passphrase.length < 6) {
      onNotify('error', 'Enter a passphrase of at least 6 characters for client-side encryption.');
      return;
    }

    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) {
      onNotify('error', 'Please sign in before uploading files.');
      return;
    }

    setUploading(true);
    let successCount = 0;

    for (const entry of queue) {
      if (entry.status === 'done') continue;
      try {
        const token = await user.getIdToken();
        const formData = new FormData();

        if (encryptClient) {
          setQueue((prev) =>
            prev.map((q) => (q.id === entry.id ? { ...q, status: 'encrypting', progress: 10 } : q)),
          );
          const enc = await encryptFileClientSide(entry.file, passphrase);
          formData.append('file', enc.encryptedBlob, entry.file.name);
          formData.append('clientEncrypted', 'true');
          formData.append('encryptionIv', enc.ivBase64);
          formData.append('encryptionSalt', enc.saltBase64);
          formData.append('originalName', entry.file.name);
          formData.append('originalMimeType', entry.file.type || 'application/octet-stream');
          formData.append('originalSizeBytes', String(entry.file.size));
        } else {
          formData.append('file', entry.file);
          formData.append('originalName', entry.file.name);
        }

        if (folderId) {
          formData.append('folderId', folderId);
        }

        setQueue((prev) =>
          prev.map((q) => (q.id === entry.id ? { ...q, status: 'uploading', progress: 20 } : q)),
        );

        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', '/api/files/upload');
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          xhr.upload.onprogress = (evt) => {
            if (evt.lengthComputable) {
              const pct = Math.min(96, Math.round((evt.loaded / evt.total) * 100));
              setQueue((prev) =>
                prev.map((q) => (q.id === entry.id ? { ...q, progress: pct } : q)),
              );
            }
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve();
            } else {
              try {
                const parsed = JSON.parse(xhr.responseText);
                reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
              } catch {
                reject(new Error(`Upload failed (${xhr.status})`));
              }
            }
          };
          xhr.onerror = () => reject(new Error('Network error while uploading file.'));
          xhr.send(formData);
        });

        setQueue((prev) =>
          prev.map((q) => (q.id === entry.id ? { ...q, status: 'done', progress: 100 } : q)),
        );
        successCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed';
        setQueue((prev) =>
          prev.map((q) => (q.id === entry.id ? { ...q, status: 'error', error: msg } : q)),
        );
      }
    }

    setUploading(false);
    if (successCount > 0) {
      onNotify(
        'success',
        `Uploaded ${successCount} file${successCount === 1 ? '' : 's'} to your vault.`,
      );
      onComplete(successCount);
    }
  };

  const handleClose = () => {
    if (uploading) return;
    setQueue([]);
    setPassphrase('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0F17]/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="w-full max-w-xl rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E8EE] dark:border-[#1F2937]">
          <div>
            <h2 id="upload-modal-title" className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Upload files
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Max 10 MB per file · PDF, DOCX, TXT, CSV, JSON, XLSX, PPTX, Images, Audio, Video, ZIP
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={uploading}
            aria-label="Close upload dialog"
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => inputRef.current?.click()}
            className={`rounded-xl border border-dashed p-8 text-center cursor-pointer transition-colors ${
              dragging
                ? 'border-[#2B50EC] bg-[#2B50EC]/5'
                : 'border-[#CBD5E1] dark:border-[#334155] hover:border-[#2B50EC] bg-[#F8FAFC] dark:bg-[#0D131F]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                appendFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <UploadCloud className="w-8 h-8 text-[#2B50EC] dark:text-[#5B7CFA] mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              Drop files here or click to browse
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              Multiple files supported · SHA-256 verified on upload
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="upload-folder" className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Destination folder
              </label>
              <select
                id="upload-folder"
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#0D131F] text-sm"
              >
                <option value="">My Files (Root)</option>
                {folders.map((f) => (
                  <option key={f.id} value={String(f.id)}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Protection mode
              </span>
              <label className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#0D131F] text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={encryptClient}
                  onChange={(e) => setEncryptClient(e.target.checked)}
                  className="rounded border-[#CBD5E1] text-[#2B50EC] focus:ring-[#2B50EC]"
                />
                <Lock className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                <span className="truncate">Encrypt in browser</span>
              </label>
            </div>
          </div>

          {encryptClient ? (
            <div className="space-y-1.5 p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131F] border border-[#E5E8EE] dark:border-[#1F2937]">
              <label htmlFor="client-pass" className="block text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                AES-256-GCM encryption passphrase
              </label>
              <input
                id="client-pass"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Minimum 6 characters (kept only in your browser)"
                className="w-full px-3 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm"
              />
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Encrypted locally with PBKDF2-SHA256 before leaving your device. Server AI search and preview will not read this file unless you unlock it.
              </p>
            </div>
          ) : (
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {serverEncryptionEnabled
                ? 'Standard uploads are encrypted at rest with AES-256-GCM and verified with SHA-256.'
                : 'Standard uploads are verified with SHA-256 integrity checksums. Enable "Encrypt in browser" for zero-knowledge AES-256-GCM encryption.'}
            </p>
          )}

          {queue.length > 0 && (
            <div className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937] border border-[#E5E8EE] dark:border-[#1F2937] rounded-lg">
              {queue.map((item) => (
                <div key={item.id} className="px-3.5 py-2.5 flex items-center gap-3">
                  <FileText className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium truncate">{item.file.name}</span>
                      <span className="font-mono tabular-nums text-[#64748B] shrink-0">
                        {formatBytes(item.file.size)}
                      </span>
                    </div>
                    {item.status === 'error' ? (
                      <p className="text-[11px] text-[#DC2626] mt-0.5 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{item.error}</span>
                      </p>
                    ) : item.status === 'done' ? (
                      <p className="text-[11px] text-[#16A34A] mt-0.5 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>Uploaded</span>
                      </p>
                    ) : (
                      <div className="h-1.5 w-full rounded-full bg-[#E5E8EE] dark:bg-[#1F2937] mt-1.5 overflow-hidden">
                        <div
                          className="h-full bg-[#2B50EC] transition-[width] duration-150"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                    )}
                  </div>
                  {item.status !== 'uploading' && item.status !== 'encrypting' && (
                    <button
                      type="button"
                      onClick={() => removeEntry(item.id)}
                      aria-label={`Remove ${item.file.name}`}
                      className="text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-[#E5E8EE] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#0D131F]">
          <button
            type="button"
            onClick={handleClose}
            disabled={uploading}
            className="px-4 py-2 rounded-lg text-sm font-medium text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
          >
            {queue.some((q) => q.status === 'done') && !uploading ? 'Close' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={uploading || queue.filter((q) => q.status !== 'done').length === 0}
            onClick={() => void startUpload()}
            className="px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-sm font-medium disabled:opacity-50 transition-colors"
          >
            {uploading ? 'Uploading…' : `Upload ${queue.filter((q) => q.status !== 'done').length || ''} file${queue.filter((q) => q.status !== 'done').length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
