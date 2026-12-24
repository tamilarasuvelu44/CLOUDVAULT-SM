import {
  HardDrive,
  FileStack,
  Lock,
  UploadCloud,
  Sparkles,
  ArrowUpRight,
  Clock,
  Star,
  Share2,
} from 'lucide-react';
import type {
  ActivityRecord,
  FileCategory,
  FileShareRecord,
  UserProfile,
  VaultFileRecord,
  WorkspaceSection,
} from '../lib/types';
import { formatBytes, formatRelativeDate } from '../lib/validation';
import { FileTypeIcon } from './FileTypeIcon';

interface OverviewViewProps {
  profile: UserProfile;
  files: VaultFileRecord[];
  shares: FileShareRecord[];
  activities: ActivityRecord[];
  onOpenUpload: () => void;
  onSelectFile: (file: VaultFileRecord) => void;
  onNavigate: (section: WorkspaceSection) => void;
}

const CATEGORY_COLORS: Record<FileCategory, string> = {
  document: '#2563EB',
  image: '#10B981',
  spreadsheet: '#14B8A6',
  presentation: '#F59E0B',
  audio: '#6366F1',
  video: '#F43F5E',
  archive: '#EA580C',
  code: '#0284C7',
  other: '#64748B',
};

export function OverviewView({
  profile,
  files,
  shares,
  activities,
  onOpenUpload,
  onSelectFile,
  onNavigate,
}: OverviewViewProps) {
  const activeFiles = files.filter((f) => !f.isTrashed);
  const usedBytes = Math.max(
    profile.usedStorageBytes || 0,
    files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0),
  );
  const quotaBytes = profile.storageQuotaBytes || 5 * 1024 * 1024 * 1024;
  const freeBytes = Math.max(0, quotaBytes - usedBytes);
  const usagePct = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));
  const encryptedCount = activeFiles.filter((f) => f.isEncrypted).length;
  const activeShareCount = shares.filter((s) => !s.revoked).length;

  const recentFiles = [...activeFiles]
    .sort((a, b) => {
      const ta = a.updatedAt?.toDate?.()?.getTime() ?? a.createdAt?.toDate?.()?.getTime() ?? 0;
      const tb = b.updatedAt?.toDate?.()?.getTime() ?? b.createdAt?.toDate?.()?.getTime() ?? 0;
      return tb - ta;
    })
    .slice(0, 6);

  const categoryTotals = activeFiles.reduce<Record<FileCategory, { count: number; bytes: number }>>(
    (acc, file) => {
      const cat = file.category || 'other';
      acc[cat] = {
        count: (acc[cat]?.count || 0) + 1,
        bytes: (acc[cat]?.bytes || 0) + (file.sizeBytes || 0),
      };
      return acc;
    },
    {} as Record<FileCategory, { count: number; bytes: number }>,
  );

  const sortedCategories = (Object.entries(categoryTotals) as [FileCategory, { count: number; bytes: number }][])
    .sort((a, b) => b[1].bytes - a[1].bytes)
    .slice(0, 6);

  // SVG Donut ring geometry
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (circumference * usagePct) / 100;

  return (
    <div className="space-y-6">
      {/* Greeting & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Welcome back, {profile.displayName.split(' ')[0]}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Store smarter, search faster, and share securely from your private vault.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('ai-search')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1633] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
            AI Search
          </button>
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            Upload Files
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
            <span>Used Storage</span>
            <HardDrive className="w-4 h-4 text-blue-600 dark:text-sky-400" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatBytes(usedBytes)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {usagePct}% of {formatBytes(quotaBytes)} total
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
            <span>Available Space</span>
            <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatBytes(freeBytes)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Max 8 MB per cloud file
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
            <span>Total Files</span>
            <FileStack className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {activeFiles.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {activeFiles.filter((f) => f.isStarred).length} starred · {activeShareCount} active links
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
            <span>Encrypted Files</span>
            <Lock className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {encryptedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Client-side AES-256-GCM
          </p>
        </div>
      </div>

      {/* Main Split: Storage Breakdown & Quick Upload */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Storage Visualization */}
        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Storage Breakdown
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live usage calculated directly from your stored vault files
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Full analytics
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-6 items-center">
            <div className="relative w-32 h-32 mx-auto">
              <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90" aria-label={`Storage usage ${usagePct}%`}>
                <circle
                  cx="55"
                  cy="55"
                  r={radius}
                  fill="none"
                  strokeWidth="10"
                  className="stroke-slate-100 dark:stroke-slate-800"
                />
                <circle
                  cx="55"
                  cy="55"
                  r={radius}
                  fill="none"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className={usagePct >= 80 ? 'stroke-amber-500' : 'stroke-blue-600 dark:stroke-sky-400'}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-display text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {usagePct}%
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Used</span>
              </div>
            </div>

            <div className="space-y-3">
              {sortedCategories.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No files uploaded yet. Upload your first document, image, or code file to see real category distribution.
                </p>
              ) : (
                sortedCategories.map(([cat, stats]) => {
                  const pct = usedBytes > 0 ? Math.max(4, Math.round((stats.bytes / usedBytes) * 100)) : 0;
                  return (
                    <div key={cat} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium capitalize text-slate-700 dark:text-slate-200">
                          {cat} · {stats.count} {stats.count === 1 ? 'file' : 'files'}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatBytes(stats.bytes)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: CATEGORY_COLORS[cat] }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Quick Upload Card */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Quick Upload
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Add files with SHA-256 verification and optional browser-side AES-256-GCM encryption.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenUpload}
            className="mt-5 w-full rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-sky-400 bg-slate-50 dark:bg-[#070D24] py-8 px-4 flex flex-col items-center justify-center text-center transition-colors cursor-pointer"
          >
            <UploadCloud className="w-8 h-8 text-blue-600 dark:text-sky-400" />
            <span className="mt-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
              Select or drop files
            </span>
            <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              PDF, docs, images, media, archives, code
            </span>
          </button>

          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Share2 className="w-3.5 h-3.5" />
              {activeShareCount} active shares
            </span>
            <button
              type="button"
              onClick={() => onNavigate('shared-by-me')}
              className="font-semibold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Manage
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Split: Recent Files & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Recent Files
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('my-files')}
              className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>

          {recentFiles.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Your vault is empty. Upload a file to start organizing and searching with AI.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {recentFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onSelectFile(file)}
                  className="w-full px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
                      <FileTypeIcon category={file.category} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                        <span className="truncate">{file.name}</span>
                        {file.isEncrypted && <Lock className="w-3 h-3 text-sky-500 shrink-0" />}
                        {file.isStarred && <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatBytes(file.sizeBytes)} · v{file.versionNumber} · {formatRelativeDate(file.updatedAt || file.createdAt)}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-slate-400 capitalize hidden sm:inline shrink-0">
                    {file.aiCategory || file.category}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Recent Activity
            </h2>
          </div>
          {activities.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Actions like uploads, downloads, shares, and AI summaries will appear here.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[360px] overflow-y-auto">
              {activities.slice(0, 10).map((act) => (
                <div key={act.id} className="px-6 py-3">
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    <span className="capitalize text-blue-600 dark:text-sky-400">
                      {act.action.replace('_', ' ')}
                    </span>{' '}
                    · {act.targetName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {formatRelativeDate(act.createdAt)}
                    {act.sizeBytes > 0 ? ` · ${formatBytes(act.sizeBytes)}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
