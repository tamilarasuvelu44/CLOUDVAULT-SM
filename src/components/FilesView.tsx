import { useMemo, useState } from 'react';
import {
  FolderPlus,
  Folder,
  UploadCloud,
  Grid2x2,
  List,
  Star,
  Trash2,
  RotateCcw,
  Share2,
  Copy,
  Edit3,
  FolderInput,
  Lock,
  ChevronRight,
  Search,
  ChevronLeft,
} from 'lucide-react';
import type { FileCategory, FolderRecord, VaultFileRecord } from '../lib/types';
import { formatBytes, formatRelativeDate } from '../lib/validation';
import {
  copyFile,
  createFolder,
  deleteFilePermanently,
  deleteFolderPermanently,
  moveFile,
  renameFile,
  renameFolder,
  setFileTrashed,
  setFolderTrashed,
  toggleStarFile,
} from '../lib/vaultService';
import { FileTypeIcon } from './FileTypeIcon';

type FilesMode = 'my-files' | 'recent' | 'starred' | 'trash';

interface FilesViewProps {
  mode: FilesMode;
  files: VaultFileRecord[];
  folders: FolderRecord[];
  currentFolderId: string;
  searchFilter: string;
  onChangeFolder: (folderId: string) => void;
  onOpenUpload: () => void;
  onSelectFile: (file: VaultFileRecord) => void;
  onOpenShare: (file: VaultFileRecord) => void;
  onNotify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
  onRefresh: () => void;
}

const PAGE_SIZE = 12;

export function FilesView({
  mode,
  files,
  folders,
  currentFolderId,
  searchFilter,
  onChangeFolder,
  onOpenUpload,
  onSelectFile,
  onOpenShare,
  onNotify,
  onRefresh,
}: FilesViewProps) {
  const [viewLayout, setViewLayout] = useState<'list' | 'grid'>('list');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'size'>('updated');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [localFilter, setLocalFilter] = useState('');
  const [page, setPage] = useState(1);

  // Folder create & rename modals
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFile, setRenamingFile] = useState<VaultFileRecord | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<FolderRecord | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [movingFile, setMovingFile] = useState<VaultFileRecord | null>(null);
  const [moveTarget, setMoveTarget] = useState('root');
  const [busyId, setBusyId] = useState('');

  const effectiveQuery = (localFilter || searchFilter).trim().toLowerCase();

  const activeFolders = useMemo(() => {
    if (mode === 'trash') return folders.filter((f) => f.isTrashed);
    if (mode !== 'my-files') return [];
    return folders.filter((f) => !f.isTrashed && f.parentId === currentFolderId);
  }, [folders, mode, currentFolderId]);

  // Breadcrumbs for my-files
  const breadcrumbs = useMemo(() => {
    if (mode !== 'my-files' || currentFolderId === 'root') return [];
    const trail: FolderRecord[] = [];
    let cursor: string | undefined = currentFolderId;
    const map = new Map(folders.map((f) => [f.id, f]));
    let guard = 0;
    while (cursor && cursor !== 'root' && guard < 10) {
      const f = map.get(cursor);
      if (!f) break;
      trail.unshift(f);
      cursor = f.parentId;
      guard++;
    }
    return trail;
  }, [folders, mode, currentFolderId]);

  const filteredFiles = useMemo(() => {
    let list = files.filter((f) => {
      if (mode === 'trash') return f.isTrashed;
      if (f.isTrashed) return false;
      if (mode === 'starred') return f.isStarred;
      if (mode === 'my-files') return f.folderId === currentFolderId;
      return true; // recent
    });

    if (categoryFilter !== 'all') {
      list = list.filter((f) => f.category === (categoryFilter as FileCategory));
    }

    if (effectiveQuery) {
      list = list.filter(
        (f) =>
          f.name.toLowerCase().includes(effectiveQuery) ||
          f.aiCategory.toLowerCase().includes(effectiveQuery) ||
          f.aiKeywords.some((k) => k.toLowerCase().includes(effectiveQuery)),
      );
    }

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
      const ta = a.updatedAt?.toDate?.()?.getTime() ?? a.createdAt?.toDate?.()?.getTime() ?? 0;
      const tb = b.updatedAt?.toDate?.()?.getTime() ?? b.createdAt?.toDate?.()?.getTime() ?? 0;
      return tb - ta;
    });
  }, [files, mode, currentFolderId, categoryFilter, effectiveQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredFiles.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredFiles.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const heading =
    mode === 'my-files'
      ? 'My Files'
      : mode === 'recent'
        ? 'Recent Files'
        : mode === 'starred'
          ? 'Starred Files'
          : 'Trash';

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    try {
      await createFolder(newFolderName.trim(), currentFolderId);
      setNewFolderName('');
      setNewFolderOpen(false);
      onNotify('success', 'Folder Created', 'Your folder is ready to organize files.');
      onRefresh();
    } catch (err) {
      onNotify('error', 'Folder Error', err instanceof Error ? err.message : '');
    }
  }

  async function handleRenameSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!renameValue.trim()) return;
    try {
      if (renamingFile) {
        await renameFile(renamingFile.id, renameValue.trim());
        onNotify('success', 'File Renamed', `Renamed to "${renameValue.trim()}".`);
        setRenamingFile(null);
      } else if (renamingFolder) {
        await renameFolder(renamingFolder.id, renameValue.trim());
        onNotify('success', 'Folder Renamed', `Renamed to "${renameValue.trim()}".`);
        setRenamingFolder(null);
      }
      onRefresh();
    } catch (err) {
      onNotify('error', 'Rename Failed', err instanceof Error ? err.message : '');
    }
  }

  async function handleMoveSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!movingFile) return;
    try {
      await moveFile(movingFile.id, moveTarget, movingFile.name);
      onNotify('success', 'File Moved', `"${movingFile.name}" was moved.`);
      setMovingFile(null);
      onRefresh();
    } catch (err) {
      onNotify('error', 'Move Failed', err instanceof Error ? err.message : '');
    }
  }

  async function handleStar(file: VaultFileRecord) {
    setBusyId(file.id);
    try {
      await toggleStarFile(file.id, !file.isStarred);
      onRefresh();
    } catch (err) {
      onNotify('error', 'Action Failed', err instanceof Error ? err.message : '');
    } finally {
      setBusyId('');
    }
  }

  async function handleCopy(file: VaultFileRecord) {
    setBusyId(file.id);
    try {
      await copyFile(file);
      onNotify('success', 'File Duplicated', `Created a copy of "${file.name}".`);
      onRefresh();
    } catch (err) {
      onNotify('error', 'Copy Failed', err instanceof Error ? err.message : '');
    } finally {
      setBusyId('');
    }
  }

  async function handleTrashToggle(file: VaultFileRecord, trash: boolean) {
    setBusyId(file.id);
    try {
      await setFileTrashed(file, trash);
      onNotify('success', trash ? 'Moved to Trash' : 'File Restored', file.name);
      onRefresh();
    } catch (err) {
      onNotify('error', 'Action Failed', err instanceof Error ? err.message : '');
    } finally {
      setBusyId('');
    }
  }

  async function handlePermanentDelete(file: VaultFileRecord) {
    setBusyId(file.id);
    try {
      await deleteFilePermanently(file);
      onNotify('success', 'Deleted Permanently', `"${file.name}" and its chunks were removed.`);
      onRefresh();
    } catch (err) {
      onNotify('error', 'Delete Failed', err instanceof Error ? err.message : '');
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & Breadcrumbs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 flex-wrap text-sm">
            {mode === 'my-files' ? (
              <>
                <button
                  type="button"
                  onClick={() => onChangeFolder('root')}
                  className={`font-display text-2xl font-bold tracking-tight cursor-pointer ${
                    breadcrumbs.length === 0
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  My Files
                </button>
                {breadcrumbs.map((crumb, idx) => (
                  <span key={crumb.id} className="inline-flex items-center gap-1.5">
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                    <button
                      type="button"
                      onClick={() => onChangeFolder(crumb.id)}
                      className={`font-display text-lg font-semibold cursor-pointer ${
                        idx === breadcrumbs.length - 1
                          ? 'text-slate-900 dark:text-white'
                          : 'text-slate-500 dark:text-slate-400 hover:text-white'
                      }`}
                    >
                      {crumb.name}
                    </button>
                  </span>
                ))}
              </>
            ) : (
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                {heading}
              </h1>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {filteredFiles.length} {filteredFiles.length === 1 ? 'file' : 'files'}
            {activeFolders.length > 0 ? ` · ${activeFolders.length} folders` : ''}
          </p>
        </div>

        {mode !== 'trash' && (
          <div className="flex items-center gap-2 shrink-0">
            {mode === 'my-files' && (
              <button
                type="button"
                onClick={() => setNewFolderOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1633] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New Folder
              </button>
            )}
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Upload
            </button>
          </div>
        )}
      </div>

      {/* Filter & Sort Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={localFilter}
              onChange={(e) => {
                setLocalFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Filter files..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B122E] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 w-44 sm:w-56"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by category"
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B122E] text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="all">All types</option>
            <option value="document">Documents</option>
            <option value="image">Images</option>
            <option value="spreadsheet">Spreadsheets</option>
            <option value="presentation">Presentations</option>
            <option value="code">Code &amp; JSON</option>
            <option value="audio">Audio</option>
            <option value="video">Video</option>
            <option value="archive">Archives</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'updated' | 'name' | 'size')}
            aria-label="Sort files"
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B122E] text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="updated">Sort: Recent</option>
            <option value="name">Sort: Name</option>
            <option value="size">Sort: Size</option>
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setViewLayout('list')}
            aria-label="List view"
            className={`p-1.5 rounded-md cursor-pointer ${
              viewLayout === 'list'
                ? 'bg-white dark:bg-[#0B122E] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewLayout('grid')}
            aria-label="Grid view"
            className={`p-1.5 rounded-md cursor-pointer ${
              viewLayout === 'grid'
                ? 'bg-white dark:bg-[#0B122E] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Grid2x2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Folders Grid */}
      {activeFolders.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {activeFolders.map((folder) => (
            <div
              key={folder.id}
              className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] px-4 py-3 flex items-center justify-between gap-2 hover:border-blue-400 dark:hover:border-sky-500/60 transition-colors"
            >
              <button
                type="button"
                onClick={() => (mode === 'trash' ? undefined : onChangeFolder(folder.id))}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
              >
                <Folder className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0 fill-blue-600/15 dark:fill-sky-400/20" />
                <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {folder.name}
                </span>
              </button>
              <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100">
                {mode === 'trash' ? (
                  <>
                    <button
                      type="button"
                      title="Restore folder"
                      onClick={() => void setFolderTrashed(folder.id, false).then(onRefresh)}
                      className="p-1 text-slate-500 hover:text-emerald-500 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete folder permanently"
                      onClick={() => void deleteFolderPermanently(folder.id).then(onRefresh)}
                      className="p-1 text-slate-500 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      title="Rename folder"
                      onClick={() => {
                        setRenamingFolder(folder);
                        setRenameValue(folder.name);
                      }}
                      className="p-1 text-slate-500 hover:text-blue-500 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Move folder to Trash"
                      onClick={() => void setFolderTrashed(folder.id, true).then(onRefresh)}
                      className="p-1 text-slate-500 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Files Content */}
      {pageItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/50 dark:bg-[#0B122E]/60 py-16 px-6 text-center space-y-3">
          <UploadCloud className="w-9 h-9 mx-auto text-slate-400" />
          <p className="font-display font-semibold text-base text-slate-800 dark:text-slate-100">
            {mode === 'trash'
              ? 'Trash is empty'
              : mode === 'starred'
                ? 'No starred files yet'
                : 'No files found here'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {mode === 'trash'
              ? 'Deleted files stay here until you restore or permanently remove them.'
              : 'Upload a document, image, spreadsheet, or source file to populate this folder.'}
          </p>
          {mode !== 'trash' && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
            >
              Upload First File
            </button>
          )}
        </div>
      ) : viewLayout === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {pageItems.map((file) => (
            <div
              key={file.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-4 flex flex-col justify-between gap-4 hover:border-blue-400 dark:hover:border-sky-500/60 transition-colors"
            >
              <button
                type="button"
                onClick={() => onSelectFile(file)}
                className="text-left space-y-3 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                    <FileTypeIcon category={file.category} className="w-5 h-5" />
                  </div>
                  {file.isEncrypted && <Lock className="w-4 h-4 text-sky-500 shrink-0" />}
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {file.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {formatBytes(file.sizeBytes)} · v{file.versionNumber} · {formatRelativeDate(file.updatedAt || file.createdAt)}
                  </p>
                </div>
              </button>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1">
                {mode === 'trash' ? (
                  <>
                    <button
                      type="button"
                      disabled={busyId === file.id}
                      onClick={() => void handleTrashToggle(file, false)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Restore
                    </button>
                    <button
                      type="button"
                      disabled={busyId === file.id}
                      onClick={() => void handlePermanentDelete(file)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleStar(file)}
                      aria-label={file.isStarred ? 'Unstar file' : 'Star file'}
                      className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Star className={`w-3.5 h-3.5 ${file.isStarred ? 'fill-amber-400 text-amber-400' : 'text-slate-400'}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenShare(file)}
                      aria-label="Share file"
                      className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingFile(file);
                        setRenameValue(file.name);
                      }}
                      aria-label="Rename file"
                      className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTrashToggle(file, true)}
                      aria-label="Move to Trash"
                      className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] overflow-x-auto">
          <table className="w-full text-left text-sm min-w-[640px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-5 pr-3">Name</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3 text-right">Size</th>
                <th className="py-3 px-3">Updated</th>
                <th className="py-3 pl-3 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {pageItems.map((file) => (
                <tr key={file.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors">
                  <td className="py-3 pl-5 pr-3 max-w-[300px]">
                    <button
                      type="button"
                      onClick={() => onSelectFile(file)}
                      className="flex items-center gap-3 w-full text-left cursor-pointer"
                    >
                      <FileTypeIcon category={file.category} className="w-4 h-4 shrink-0" />
                      <span className="font-medium text-slate-900 dark:text-white truncate">
                        {file.name}
                      </span>
                      {file.isEncrypted && <Lock className="w-3 h-3 text-sky-500 shrink-0" />}
                    </button>
                  </td>
                  <td className="py-3 px-3 text-xs text-slate-500 dark:text-slate-400 capitalize">
                    {file.aiCategory || file.category}
                  </td>
                  <td className="py-3 px-3 text-xs font-mono text-slate-600 dark:text-slate-300 text-right tabular-nums">
                    {formatBytes(file.sizeBytes)}
                  </td>
                  <td className="py-3 px-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {formatRelativeDate(file.updatedAt || file.createdAt)} · v{file.versionNumber}
                  </td>
                  <td className="py-3 pl-3 pr-5">
                    <div className="flex items-center justify-end gap-1">
                      {mode === 'trash' ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId === file.id}
                            onClick={() => void handleTrashToggle(file, false)}
                            title="Restore file"
                            className="p-1.5 rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === file.id}
                            onClick={() => void handlePermanentDelete(file)}
                            title="Delete permanently"
                            className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleStar(file)}
                            title={file.isStarred ? 'Unstar' : 'Star'}
                            className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Star className={`w-4 h-4 ${file.isStarred ? 'fill-amber-400 text-amber-400' : 'text-slate-400'}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenShare(file)}
                            title="Share"
                            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopy(file)}
                            title="Duplicate"
                            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMovingFile(file);
                              setMoveTarget(file.folderId);
                            }}
                            title="Move"
                            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <FolderInput className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingFile(file);
                              setRenameValue(file.name);
                            }}
                            title="Rename"
                            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTrashToggle(file, true)}
                            title="Move to Trash"
                            className="p-1.5 rounded-md text-slate-500 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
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
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* New Folder Dialog */}
      {newFolderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setNewFolderOpen(false)}>
          <form
            onSubmit={handleCreateFolder}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-6 space-y-4 shadow-xl"
          >
            <h2 className="font-display font-bold text-base">Create New Folder</h2>
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g., Certificates, Projects..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewFolderOpen(false)} className="px-4 py-2 text-xs font-medium text-slate-500 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer">
                Create Folder
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Dialog */}
      {(renamingFile || renamingFolder) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => {
            setRenamingFile(null);
            setRenamingFolder(null);
          }}
        >
          <form
            onSubmit={handleRenameSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-6 space-y-4 shadow-xl"
          >
            <h2 className="font-display font-bold text-base">
              Rename {renamingFile ? 'File' : 'Folder'}
            </h2>
            <input
              type="text"
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRenamingFile(null);
                  setRenamingFolder(null);
                }}
                className="px-4 py-2 text-xs font-medium text-slate-500 cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer">
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move File Dialog */}
      {movingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setMovingFile(null)}>
          <form
            onSubmit={handleMoveSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-6 space-y-4 shadow-xl"
          >
            <h2 className="font-display font-bold text-base">Move File</h2>
            <p className="text-xs text-slate-500 truncate">{movingFile.name}</p>
            <select
              value={moveTarget}
              onChange={(e) => setMoveTarget(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm"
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
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMovingFile(null)} className="px-4 py-2 text-xs font-medium text-slate-500 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer">
                Move
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
