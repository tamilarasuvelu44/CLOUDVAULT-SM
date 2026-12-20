import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  FolderPlus,
  Folder,
  FileText,
  Star,
  Trash2,
  RotateCcw,
  Copy,
  Pencil,
  FolderInput,
  Search,
  Upload,
  Lock,
  Sparkles,
  Download,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import type { FileItem, FolderItem } from '../types/vault.ts';
import { authFetch } from '../lib/firebase.ts';
import {
  CATEGORY_OPTIONS,
  encryptionLabel,
  formatBytes,
  formatShortDate,
  triggerBlobDownload,
} from '../lib/format.ts';

interface FilesViewProps {
  mode: 'all' | 'recent' | 'starred' | 'trash';
  folders: FolderItem[];
  activeFolderId: number | null;
  refreshTick: number;
  onChangeFolder: (folderId: number | null) => void;
  onFoldersChanged: () => void;
  onFilesChanged: () => void;
  onOpenUpload: () => void;
  onSelectFile: (fileId: number) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string) => void;
}

export function FilesView({
  mode,
  folders,
  activeFolderId,
  refreshTick,
  onChangeFolder,
  onFoldersChanged,
  onFilesChanged,
  onOpenUpload,
  onSelectFile,
  onNotify,
}: FilesViewProps) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'createdAt' | 'name' | 'size' | 'category'>('createdAt');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');

  // Inline dialogs
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameTarget, setRenameTarget] = useState<FileItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [moveTarget, setMoveTarget] = useState<FileItem | null>(null);
  const [moveFolderId, setMoveFolderId] = useState<string>('');
  const [deleteTarget, setDeleteTarget] = useState<FileItem | null>(null);
  const [folderDeleteTarget, setFolderDeleteTarget] = useState<FolderItem | null>(null);

  const PAGE_SIZE = 20;

  const fetchFiles = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        view: mode,
        category,
        sort,
        order,
        page: String(page),
        limit: String(PAGE_SIZE),
      });
      if (search.trim()) qs.set('search', search.trim());
      if (mode === 'all') {
        qs.set('folderId', activeFolderId === null ? '' : String(activeFolderId));
      }
      const res = await authFetch(`/api/files?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load files.');
      setFiles(data.files || []);
      setTotal(Number(data.total || 0));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load files.');
    } finally {
      setLoading(false);
    }
  }, [mode, category, sort, order, page, search, activeFolderId, onNotify]);

  useEffect(() => {
    setPage(1);
  }, [mode, category, activeFolderId, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchFiles();
    }, search ? 200 : 0);
    return () => window.clearTimeout(timer);
  }, [fetchFiles, refreshTick, search]);

  const handleCreateFolder = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    try {
      const res = await authFetch('/api/folders', {
        method: 'POST',
        body: JSON.stringify({ name: newFolderName.trim(), parentId: activeFolderId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create folder');
      setNewFolderName('');
      setShowNewFolder(false);
      onFoldersChanged();
      onNotify('success', `Folder "${data.folder.name}" created.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to create folder.');
    }
  };

  const handleDeleteFolder = async () => {
    if (!folderDeleteTarget) return;
    try {
      const res = await authFetch(`/api/folders/${folderDeleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete folder');
      if (activeFolderId === folderDeleteTarget.id) onChangeFolder(null);
      setFolderDeleteTarget(null);
      onFoldersChanged();
      onFilesChanged();
      onNotify('info', 'Folder deleted. Its files were moved to root.');
    } catch {
      onNotify('error', 'Unable to delete folder.');
    }
  };

  const handleToggleStar = async (file: FileItem) => {
    try {
      const res = await authFetch(`/api/files/${file.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isStarred: !file.isStarred }),
      });
      if (!res.ok) throw new Error('Failed');
      void fetchFiles();
      onFilesChanged();
    } catch {
      onNotify('error', 'Unable to update star status.');
    }
  };

  const handleTrashToggle = async (file: FileItem, trash: boolean) => {
    try {
      const res = await authFetch(`/api/files/${file.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isTrashed: trash }),
      });
      if (!res.ok) throw new Error('Failed');
      void fetchFiles();
      onFilesChanged();
      onNotify('info', trash ? `Moved "${file.originalName}" to Trash.` : `Restored "${file.originalName}".`);
    } catch {
      onNotify('error', 'Unable to update file status.');
    }
  };

  const handleCopy = async (file: FileItem) => {
    try {
      const res = await authFetch(`/api/files/${file.id}/copy`, { method: 'POST' });
      if (!res.ok) throw new Error('Failed');
      void fetchFiles();
      onFilesChanged();
      onNotify('success', `Copied "${file.originalName}".`);
    } catch {
      onNotify('error', 'Unable to copy file.');
    }
  };

  const handleQuickDownload = async (file: FileItem) => {
    if (file.encryptionMode === 'client-aes-256-gcm') {
      onSelectFile(file.id);
      onNotify('info', 'Enter your encryption passphrase in the file drawer to decrypt and download.');
      return;
    }
    try {
      const res = await authFetch(`/api/files/${file.id}/content?download=1`);
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      triggerBlobDownload(blob, file.originalName);
      onNotify('success', `Downloaded ${file.originalName}`);
    } catch {
      onNotify('error', 'Unable to download file.');
    }
  };

  const handleRenameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    try {
      const res = await authFetch(`/api/files/${renameTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ originalName: renameValue.trim() }),
      });
      if (!res.ok) throw new Error('Rename failed');
      setRenameTarget(null);
      void fetchFiles();
      onFilesChanged();
      onNotify('success', 'File renamed.');
    } catch {
      onNotify('error', 'Unable to rename file.');
    }
  };

  const handleMoveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    try {
      const res = await authFetch(`/api/files/${moveTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ folderId: moveFolderId ? Number(moveFolderId) : null }),
      });
      if (!res.ok) throw new Error('Move failed');
      setMoveTarget(null);
      void fetchFiles();
      onFoldersChanged();
      onFilesChanged();
      onNotify('success', 'File moved.');
    } catch {
      onNotify('error', 'Unable to move file.');
    }
  };

  const handlePermanentDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await authFetch(`/api/files/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setDeleteTarget(null);
      void fetchFiles();
      onFilesChanged();
      onNotify('info', 'File permanently deleted.');
    } catch {
      onNotify('error', 'Unable to delete file.');
    }
  };

  const title =
    mode === 'recent'
      ? 'Recent files'
      : mode === 'starred'
        ? 'Starred files'
        : mode === 'trash'
          ? 'Trash'
          : 'My files';

  const currentFolder = folders.find((f) => f.id === activeFolderId) || null;
  const visibleFolders =
    mode === 'all' ? folders.filter((f) => f.parentId === activeFolderId) : [];
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-5">
      {/* Header & actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
            <button
              type="button"
              onClick={() => onChangeFolder(null)}
              className="hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
            >
              {title}
            </button>
            {mode === 'all' && currentFolder && (
              <>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="text-[#0F172A] dark:text-[#F1F5F9] font-medium">{currentFolder.name}</span>
              </>
            )}
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight mt-0.5">
            {mode === 'all' && currentFolder ? currentFolder.name : title}
          </h1>
        </div>

        {mode !== 'trash' && (
          <div className="flex items-center gap-2.5 shrink-0">
            {mode === 'all' && (
              <button
                type="button"
                onClick={() => setShowNewFolder((s) => !s)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-xs font-medium hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4" aria-hidden="true" />
                <span>New folder</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium whitespace-nowrap"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>Upload</span>
            </button>
          </div>
        )}
      </div>

      {/* Inline New Folder form */}
      {showNewFolder && (
        <form
          onSubmit={handleCreateFolder}
          className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Folder name (e.g., Certificates, Project Assets)"
            className="flex-1 px-3.5 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-[#F8FAFC] dark:bg-[#0D131F] text-sm"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium"
            >
              Create folder
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewFolder(false);
                setNewFolderName('');
              }}
              className="px-3 py-2 rounded-lg text-xs text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Filter & search bar */}
      <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by filename, summary, or keyword…"
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#E2E6EC] dark:border-[#1F2937] bg-white dark:bg-[#111827] text-sm focus:outline-none focus:ring-2 focus:ring-[#2B50EC]/25 focus:border-[#2B50EC]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#E2E6EC] dark:border-[#1F2937] bg-white dark:bg-[#111827] text-xs font-medium"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 'All' ? 'All types' : opt}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort files"
            value={`${sort}:${order}`}
            onChange={(e) => {
              const [s, o] = e.target.value.split(':');
              setSort(s as typeof sort);
              setOrder(o as typeof order);
            }}
            className="px-3 py-2 rounded-lg border border-[#E2E6EC] dark:border-[#1F2937] bg-white dark:bg-[#111827] text-xs font-medium"
          >
            <option value="createdAt:desc">Newest first</option>
            <option value="createdAt:asc">Oldest first</option>
            <option value="name:asc">Name (A–Z)</option>
            <option value="name:desc">Name (Z–A)</option>
            <option value="size:desc">Largest first</option>
            <option value="size:asc">Smallest first</option>
          </select>
        </div>
      </div>

      {/* Folders Grid */}
      {visibleFolders.length > 0 && (
        <section className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {visibleFolders.map((folder) => (
            <div
              key={folder.id}
              className="group flex items-center justify-between gap-2 p-3.5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] hover:border-[#CBD5E1] dark:hover:border-[#334155] transition-colors"
            >
              <button
                type="button"
                onClick={() => onChangeFolder(folder.id)}
                className="flex items-center gap-3 min-w-0 flex-1 text-left"
              >
                <Folder className="w-5 h-5 text-[#2B50EC] dark:text-[#5B7CFA] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate text-[#0F172A] dark:text-[#F1F5F9]">
                    {folder.name}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
                    {folder.fileCount || 0} file{folder.fileCount === 1 ? '' : 's'}
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setFolderDeleteTarget(folder)}
                aria-label={`Delete folder ${folder.name}`}
                className="opacity-70 group-hover:opacity-100 p-1.5 rounded-md text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEE2E2]/60 dark:hover:bg-[#451A1A]"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Files Table */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-11 rounded bg-[#F1F5F9] dark:bg-[#1E293B]" />
            ))}
          </div>
        ) : files.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-3">
            <FileText className="w-8 h-8 text-[#94A3B8] mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              {mode === 'trash'
                ? 'Trash is empty'
                : mode === 'starred'
                  ? 'No starred files yet'
                  : search
                    ? 'No matching files found'
                    : 'No files in this view'}
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] max-w-sm mx-auto">
              {mode === 'trash'
                ? 'Deleted files stay here until you restore or permanently remove them.'
                : mode === 'starred'
                  ? 'Star important files to keep them accessible here.'
                  : 'Upload files to store, encrypt, organize, and analyze them with AI.'}
            </p>
            {mode === 'all' && !search && (
              <button
                type="button"
                onClick={onOpenUpload}
                className="px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium"
              >
                Upload files
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E5E8EE] dark:border-[#1F2937] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                    <th className="py-3 px-5 font-medium">Name</th>
                    <th className="py-3 px-4 font-medium">Type & Protection</th>
                    <th className="py-3 px-4 font-medium text-right">Size</th>
                    <th className="py-3 px-4 font-medium text-right">Modified</th>
                    <th className="py-3 px-5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937]">
                  {files.map((file) => (
                    <tr
                      key={file.id}
                      className="hover:bg-[#F8FAFC] dark:hover:bg-[#161F30] transition-colors"
                    >
                      <td className="py-3 px-5">
                        <button
                          type="button"
                          onClick={() => onSelectFile(file.id)}
                          className="flex items-center gap-2.5 text-left min-w-0 max-w-md group"
                        >
                          <FileText className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="font-medium truncate text-[#0F172A] dark:text-[#F1F5F9] group-hover:text-[#2B50EC] dark:group-hover:text-[#5B7CFA]">
                              {file.originalName}
                            </p>
                            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                              {file.folderName || 'Root'}
                              {file.aiProcessedAt ? ' · AI indexed' : ''}
                              {` · v${file.currentVersion}`}
                            </p>
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {file.encryptionMode === 'client-aes-256-gcm' && (
                            <Lock className="w-3.5 h-3.5 text-[#2B50EC] dark:text-[#5B7CFA]" aria-hidden="true" />
                          )}
                          {file.aiProcessedAt && (
                            <Sparkles className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                          )}
                          <span>{file.aiCategory || file.category}</span>
                          <span className="text-[#94A3B8]">·</span>
                          <span className="text-[#64748B] dark:text-[#94A3B8]">{encryptionLabel(file.encryptionMode)}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-right text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                        {formatBytes(file.sizeBytes)}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-right text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                        {formatShortDate(file.updatedAt)}
                      </td>
                      <td className="py-3 px-5">
                        <div className="flex items-center justify-end gap-1">
                          {mode === 'trash' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleTrashToggle(file, false)}
                                title="Restore file"
                                aria-label={`Restore ${file.originalName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#D8DDE6] dark:border-[#2A3444] text-xs font-medium hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                              >
                                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Restore</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(file)}
                                title="Delete permanently"
                                aria-label={`Permanently delete ${file.originalName}`}
                                className="p-1.5 rounded-md text-[#DC2626] hover:bg-[#FEE2E2] dark:hover:bg-[#451A1A]"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleToggleStar(file)}
                                title={file.isStarred ? 'Unstar' : 'Star'}
                                aria-label={file.isStarred ? `Unstar ${file.originalName}` : `Star ${file.originalName}`}
                                className={`p-1.5 rounded-md hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] ${
                                  file.isStarred ? 'text-[#D97706]' : 'text-[#64748B]'
                                }`}
                              >
                                <Star className={`w-3.5 h-3.5 ${file.isStarred ? 'fill-[#D97706]' : ''}`} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleQuickDownload(file)}
                                title="Download"
                                aria-label={`Download ${file.originalName}`}
                                className="p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                              >
                                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenameTarget(file);
                                  setRenameValue(file.originalName);
                                }}
                                title="Rename"
                                aria-label={`Rename ${file.originalName}`}
                                className="p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMoveTarget(file);
                                  setMoveFolderId(file.folderId ? String(file.folderId) : '');
                                }}
                                title="Move to folder"
                                aria-label={`Move ${file.originalName}`}
                                className="p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                              >
                                <FolderInput className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCopy(file)}
                                title="Duplicate"
                                aria-label={`Copy ${file.originalName}`}
                                className="p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                              >
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleTrashToggle(file, true)}
                                title="Move to Trash"
                                aria-label={`Move ${file.originalName} to trash`}
                                className="p-1.5 rounded-md text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEE2E2]/60 dark:hover:bg-[#451A1A]"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-5 py-3 border-t border-[#E5E8EE] dark:border-[#1F2937] flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
                <span className="font-mono tabular-nums">
                  Page {page} of {totalPages} · {total} files
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D8DDE6] dark:border-[#2A3444] disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D8DDE6] dark:border-[#2A3444] disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0F17]/50" role="dialog" aria-modal="true">
          <form
            onSubmit={handleRenameSubmit}
            className="w-full max-w-md p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4 shadow-xl"
          >
            <h3 className="font-display text-base font-semibold">Rename file</h3>
            <input
              type="text"
              autoFocus
              required
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-[#F8FAFC] dark:bg-[#0D131F] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRenameTarget(null)} className="px-3.5 py-2 text-xs text-[#64748B]">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#2B50EC] text-white text-xs font-medium">
                Save name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move Modal */}
      {moveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0F17]/50" role="dialog" aria-modal="true">
          <form
            onSubmit={handleMoveSubmit}
            className="w-full max-w-md p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4 shadow-xl"
          >
            <h3 className="font-display text-base font-semibold">Move &ldquo;{moveTarget.originalName}&rdquo;</h3>
            <select
              value={moveFolderId}
              onChange={(e) => setMoveFolderId(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-[#F8FAFC] dark:bg-[#0D131F] text-sm"
            >
              <option value="">My Files (Root)</option>
              {folders.map((f) => (
                <option key={f.id} value={String(f.id)}>
                  {f.name}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMoveTarget(null)} className="px-3.5 py-2 text-xs text-[#64748B]">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#2B50EC] text-white text-xs font-medium">
                Move file
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Permanent Delete File Confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0F17]/50" role="dialog" aria-modal="true">
          <div className="w-full max-w-md p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4 shadow-xl">
            <h3 className="font-display text-base font-semibold">Permanently delete file?</h3>
            <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
              This will remove <strong>{deleteTarget.originalName}</strong> and all of its stored versions. This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-3.5 py-2 text-xs text-[#64748B]">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handlePermanentDelete()}
                className="px-4 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-medium"
              >
                Delete permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Folder Confirm */}
      {folderDeleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0F17]/50" role="dialog" aria-modal="true">
          <div className="w-full max-w-md p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4 shadow-xl">
            <h3 className="font-display text-base font-semibold">Delete folder &ldquo;{folderDeleteTarget.name}&rdquo;?</h3>
            <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
              Files inside this folder will be kept safely and moved to My Files (Root).
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFolderDeleteTarget(null)} className="px-3.5 py-2 text-xs text-[#64748B]">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteFolder()}
                className="px-4 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-medium"
              >
                Delete folder
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
